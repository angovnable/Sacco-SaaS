-- ============================================================
-- 20260722000014_mpesa_stk_push.sql
-- Phase 6: M-Pesa STK Push + callback reconciliation.
--
-- Architecture (per dev doc §3.1 and the async pattern already
-- established for SMS in migration 13):
--
--   1. initiate_mpesa_stk_push() (this file) validates and creates a
--      pending public.mpesa_stk_requests row — our own staging table
--      for *outbound* push attempts, mirroring mpesa_transactions'
--      role as staging for *inbound* callbacks (migration 7).
--   2. AFTER INSERT trigger trg_stk_requests_dispatch fires
--      fn_dispatch_stk_push(), which uses pg_net (fire-and-forget,
--      same as fn_queue_transaction_sms) to call the
--      mpesa-stk-dispatch Edge Function. That function does the two
--      sequential Daraja HTTP calls (OAuth token, then STK push) that
--      don't fit cleanly in a single Postgres function, and stores
--      the returned CheckoutRequestID back onto the request row.
--   3. Safaricom calls back asynchronously (seconds to ~60s later,
--      after the member enters their PIN or cancels/times out) to the
--      mpesa-stk-callback Edge Function, which:
--        a. Writes the raw result to public.mpesa_transactions
--           (idempotent on mpesa_receipt, same as any other insert
--           into that table).
--        b. Calls reconcile_mpesa_transaction() (this file) to post
--           the ledger entry, which — via the *existing*
--           fn_transactions_apply and fn_queue_transaction_sms
--           triggers from migrations 5 and 13 — updates the account
--           balance and sends the deposit SMS with zero new code.
--
-- Nothing here duplicates the balance/SMS logic; it only gets money
-- into public.transactions with source = 'mpesa', which those
-- existing triggers already handle.
-- ============================================================

-- ---------- mpesa_stk_requests ----------
create table if not exists public.mpesa_stk_requests (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  account_id uuid not null references public.savings_accounts (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  phone_number text not null,
  amount numeric(14, 2) not null check (amount > 0),
  checkout_request_id text unique,
  merchant_request_id text,
  status text not null default 'pending'
    check (status in ('pending', 'dispatch_failed', 'failed', 'completed')),
  result_code int,
  result_desc text,
  mpesa_transaction_id uuid references public.mpesa_transactions (id),
  initiated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_stk_requests_sacco_id on public.mpesa_stk_requests (sacco_id);
create index if not exists idx_stk_requests_account_id on public.mpesa_stk_requests (account_id);
create index if not exists idx_stk_requests_member_id on public.mpesa_stk_requests (member_id);
create index if not exists idx_stk_requests_status on public.mpesa_stk_requests (status);

drop trigger if exists trg_stk_requests_updated_at on public.mpesa_stk_requests;
create trigger trg_stk_requests_updated_at
  before update on public.mpesa_stk_requests
  for each row execute function public.set_updated_at();

comment on table public.mpesa_stk_requests is
  'Staging for outbound STK Push attempts (the mirror image of mpesa_transactions, which stages inbound callbacks). One row per push we initiated; checkout_request_id is how the async callback finds its way back to an account.';
comment on column public.mpesa_stk_requests.status is
  'pending: created, awaiting dispatch or the member''s PIN entry. dispatch_failed: Daraja rejected the initiate call itself (bad credentials, invalid shortcode, etc) — the member never saw a prompt. failed: callback arrived with a non-zero ResultCode (cancelled, timed out, insufficient funds). completed: callback succeeded and was reconciled into the ledger.';

-- ---------- mpesa_transactions: link back to the request that caused it ----------
alter table public.mpesa_transactions
  add column if not exists stk_request_id uuid references public.mpesa_stk_requests (id) on delete set null;

create index if not exists idx_mpesa_transactions_stk_request_id on public.mpesa_transactions (stk_request_id);

comment on column public.mpesa_transactions.stk_request_id is
  'Added in Phase 6. Set by mpesa-stk-callback for pushes we initiated ourselves; null for any future C2B/till-based payment path that was never one of our own STK requests.';

-- ---------- phone normalization ----------
-- Mirrors toE164Kenya() in supabase/functions/send-transaction-sms/index.ts.
-- Kept in sync deliberately rather than having the Edge Function call
-- back into Postgres for this — it's a pure string transform, cheap
-- to duplicate, and initiate_mpesa_stk_push() needs it synchronously
-- before ever reaching an Edge Function.
create or replace function public.normalize_kenyan_phone(p_phone text)
returns text
language plpgsql
immutable
as $$
declare
  v_digits text;
begin
  v_digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');

  if v_digits ~ '^254[0-9]{9}$' then
    return '+' || v_digits;
  elsif v_digits ~ '^0[0-9]{9}$' then
    return '+254' || substring(v_digits from 2);
  elsif v_digits ~ '^[71][0-9]{8}$' then
    return '+254' || v_digits;
  else
    return null;
  end if;
end;
$$;

comment on function public.normalize_kenyan_phone(text) is
  'Kenyan phone -> E.164. Keep in sync with toE164Kenya() in supabase/functions/send-transaction-sms/index.ts if Safaricom number ranges change.';

-- ---------- initiate_mpesa_stk_push ----------
create or replace function public.initiate_mpesa_stk_push(
  p_account_id uuid,
  p_phone_number text,
  p_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sacco_id uuid;
  v_member_id uuid;
  v_account_status text;
  v_normalized_phone text;
  v_request_id uuid;
begin
  select sacco_id, member_id, status
    into v_sacco_id, v_member_id, v_account_status
  from public.savings_accounts
  where id = p_account_id;

  if v_sacco_id is null then
    raise exception 'Savings account not found' using errcode = 'P0002';
  end if;

  -- Either sacco staff acting on a member's behalf (e.g. a teller
  -- collecting a deposit at the counter) or the member paying into
  -- their own account (self-service top-up).
  if not (public.is_sacco_staff(v_sacco_id) or public.is_own_member_record(v_member_id)) then
    raise exception 'Not authorized to initiate a payment for this account' using errcode = '42501';
  end if;

  if v_account_status <> 'active' then
    raise exception 'Cannot accept a payment into a % account', v_account_status
      using errcode = '22023';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero' using errcode = '22023';
  end if;

  if p_amount > 250000 then
    -- Sanity cap, not a hard Daraja rule — adjust to match the
    -- Sacco's actual paybill/shortcode transaction limit.
    raise exception 'Amount exceeds the per-transaction M-Pesa limit' using errcode = '22023';
  end if;

  v_normalized_phone := public.normalize_kenyan_phone(p_phone_number);
  if v_normalized_phone is null then
    raise exception 'Invalid Kenyan phone number: %', p_phone_number using errcode = '22023';
  end if;

  if exists (
    select 1 from public.mpesa_stk_requests
    where account_id = p_account_id
      and status = 'pending'
      and created_at > now() - interval '90 seconds'
  ) then
    raise exception 'An M-Pesa request is already pending for this account. Wait for it to complete or time out before retrying.'
      using errcode = '22023';
  end if;

  insert into public.mpesa_stk_requests (
    sacco_id, account_id, member_id, phone_number, amount, initiated_by
  ) values (
    v_sacco_id, p_account_id, v_member_id, v_normalized_phone, p_amount, auth.uid()
  )
  returning id into v_request_id;

  return jsonb_build_object(
    'id', v_request_id,
    'sacco_id', v_sacco_id,
    'account_id', p_account_id,
    'member_id', v_member_id,
    'phone_number', v_normalized_phone,
    'amount', p_amount,
    'status', 'pending'
  );
end;
$$;

comment on function public.initiate_mpesa_stk_push(uuid, text, numeric) is
  'Validates authorization/account status/amount/phone and creates a pending mpesa_stk_requests row. Never talks to Daraja directly — trg_stk_requests_dispatch hands off to the mpesa-stk-dispatch Edge Function for that, since it needs two sequential HTTP calls (OAuth then STK push) that don''t fit a single SQL function well.';

grant execute on function public.initiate_mpesa_stk_push(uuid, text, numeric) to authenticated;

-- ---------- dispatch trigger: hand off to the Edge Function ----------
-- Same fire-and-forget shape as fn_queue_transaction_sms (migration
-- 13), reusing the same private.app_settings config rows.
create or replace function public.fn_dispatch_stk_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_base_url text;
  v_service_key text;
begin
  v_base_url := private.get_setting('edge_functions_url');
  v_service_key := private.get_setting('service_role_key');

  if v_base_url is null or v_base_url = '' or v_service_key is null or v_service_key = '' then
    -- Not configured yet. Leave the row 'pending' — unlike a missed
    -- SMS, a stuck STK request is meant to be visibly noticeable in
    -- the UI (it never resolves), which is the correct signal that
    -- app_settings needs filling in.
    return new;
  end if;

  begin
    perform net.http_post(
      url := v_base_url || '/functions/v1/mpesa-stk-dispatch',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_service_key
      ),
      body := jsonb_build_object('stk_request_id', new.id)
    );
  exception when others then
    raise warning 'fn_dispatch_stk_push: failed to queue dispatch for stk_request %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists trg_stk_requests_dispatch on public.mpesa_stk_requests;
create trigger trg_stk_requests_dispatch
  after insert on public.mpesa_stk_requests
  for each row execute function public.fn_dispatch_stk_push();

-- ---------- reconcile_mpesa_transaction ----------
-- Called only by the mpesa-stk-callback Edge Function using the
-- service role — never by a client, and never by a database trigger
-- (unlike fn_transactions_apply, this needs to look outside the row
-- that changed, at mpesa_stk_requests, to know which account to
-- credit). Idempotent: safe to call twice for the same
-- mpesa_transactions row, since Daraja can redeliver a callback.
create or replace function public.reconcile_mpesa_transaction(p_mpesa_transaction_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mt_status text;
  v_stk_request_id uuid;
  v_sacco_id uuid;
  v_amount numeric;
  v_mpesa_receipt text;
  v_account_id uuid;
  v_account_sacco_id uuid;
  v_account_status text;
  v_transaction_id uuid;
  v_balance_after numeric;
begin
  select status, stk_request_id, sacco_id, amount, mpesa_receipt
    into v_mt_status, v_stk_request_id, v_sacco_id, v_amount, v_mpesa_receipt
  from public.mpesa_transactions
  where id = p_mpesa_transaction_id
  for update;

  if not found then
    raise exception 'mpesa_transactions row % not found', p_mpesa_transaction_id;
  end if;

  if v_mt_status <> 'received' then
    return jsonb_build_object('already_processed', true, 'status', v_mt_status);
  end if;

  if v_stk_request_id is null then
    update public.mpesa_transactions set status = 'failed' where id = p_mpesa_transaction_id;
    raise exception 'mpesa_transactions % has no linked stk_request; cannot determine which account to credit', p_mpesa_transaction_id;
  end if;

  select account_id into v_account_id
  from public.mpesa_stk_requests
  where id = v_stk_request_id
  for update;

  select sacco_id, status into v_account_sacco_id, v_account_status
  from public.savings_accounts
  where id = v_account_id
  for update;

  if v_account_sacco_id is null then
    update public.mpesa_transactions set status = 'failed' where id = p_mpesa_transaction_id;
    update public.mpesa_stk_requests
      set status = 'failed', result_desc = 'Linked savings account no longer exists'
    where id = v_stk_request_id;
    return jsonb_build_object('ok', false, 'reason', 'account_not_found');
  end if;

  if v_account_status <> 'active' then
    -- The funds already moved from the member's phone to the
    -- paybill — Daraja has no reversal here. Flag for manual
    -- admin follow-up rather than crediting a dormant/closed
    -- account or silently dropping the money.
    update public.mpesa_transactions set status = 'failed' where id = p_mpesa_transaction_id;
    update public.mpesa_stk_requests
      set status = 'failed',
          result_desc = format('Account was %s when payment arrived; needs manual reconciliation', v_account_status)
    where id = v_stk_request_id;
    return jsonb_build_object('ok', false, 'reason', 'account_not_active', 'account_status', v_account_status);
  end if;

  insert into public.transactions (
    sacco_id, account_id, type, amount, reference, source, initiated_by
  ) values (
    v_account_sacco_id, v_account_id, 'deposit', v_amount, v_mpesa_receipt, 'mpesa', null
  )
  returning id, balance_after into v_transaction_id, v_balance_after;
  -- ^ fn_transactions_apply (migration 5) updates the balance and
  --   fn_queue_transaction_sms (migration 13) queues the deposit SMS
  --   automatically from this single insert — nothing further to do.

  update public.mpesa_transactions
    set status = 'matched', matched_transaction_id = v_transaction_id
  where id = p_mpesa_transaction_id;

  update public.mpesa_stk_requests
    set status = 'completed', mpesa_transaction_id = p_mpesa_transaction_id
  where id = v_stk_request_id;

  return jsonb_build_object(
    'ok', true,
    'transaction_id', v_transaction_id,
    'account_id', v_account_id,
    'balance_after', v_balance_after
  );
end;
$$;

comment on function public.reconcile_mpesa_transaction(uuid) is
  'Posts the ledger entry for a successfully-received M-Pesa callback and updates both staging tables. Service-role only — see the revoke/grant below.';

revoke all on function public.reconcile_mpesa_transaction(uuid) from public;
grant execute on function public.reconcile_mpesa_transaction(uuid) to service_role;

-- ---------- RLS: mpesa_stk_requests ----------
alter table public.mpesa_stk_requests enable row level security;

drop policy if exists stk_requests_super_admin_all on public.mpesa_stk_requests;
create policy stk_requests_super_admin_all on public.mpesa_stk_requests
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists stk_requests_staff_select on public.mpesa_stk_requests;
create policy stk_requests_staff_select on public.mpesa_stk_requests
  for select using (public.is_sacco_staff(sacco_id));

drop policy if exists stk_requests_self_select on public.mpesa_stk_requests;
create policy stk_requests_self_select on public.mpesa_stk_requests
  for select using (public.is_own_member_record(member_id));

-- No INSERT/UPDATE/DELETE policies for authenticated/anon: rows are
-- only created via initiate_mpesa_stk_push() (SECURITY DEFINER) and
-- only updated by the mpesa-stk-dispatch / mpesa-stk-callback Edge
-- Functions using the service role, which bypasses RLS entirely —
-- same pattern as mpesa_transactions/sms_logs in migration 9.
