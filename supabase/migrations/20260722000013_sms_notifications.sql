-- ============================================================
-- 20260722000013_sms_notifications.sql
-- Phase 5: SMS integration on manual transactions.
--
-- Architecture (matches the note in migration 7 that mpesa_transactions
-- / sms_logs are written by Edge Functions using the service role):
--   1. AFTER INSERT trigger on public.transactions (deposit/withdrawal
--      only) fires public.fn_queue_transaction_sms().
--   2. That trigger uses pg_net (async, non-blocking HTTP) to call the
--      send-transaction-sms Edge Function — see
--      supabase/functions/send-transaction-sms/index.ts.
--   3. The Edge Function re-reads the transaction with the service
--      role (never trusts a client-composed message), calls the
--      Africa's Talking API, and writes the result to public.sms_logs.
--
-- SMS is best-effort: fn_queue_transaction_sms() never raises out of
-- the trigger, so a mis-configured or unreachable Edge Function can
-- never roll back a deposit/withdrawal.
-- ============================================================

-- pg_net ships enabled on hosted Supabase projects; `if not exists`
-- keeps this migration idempotent for local dev too.
create extension if not exists pg_net with schema extensions;

-- ---------- private.app_settings ----------
-- "private" is deliberately not in config.toml's api.schemas, so
-- nothing here is ever reachable via PostgREST/the client libraries —
-- this is server-only config for the trigger -> Edge Function call.
create schema if not exists private;

create table if not exists private.app_settings (
  key text primary key,
  value text not null default ''
);

insert into private.app_settings (key, value) values
  ('edge_functions_url', ''),
  ('service_role_key', '')
on conflict (key) do nothing;

comment on table private.app_settings is
  'Server-only config, never exposed via the API. Populate after `supabase functions deploy send-transaction-sms` (or `supabase functions serve` locally): '
  '''edge_functions_url'' = your project''s function base URL (http://127.0.0.1:54321 locally, https://<ref>.functions.supabase.co when hosted); '
  '''service_role_key'' = Project Settings > API > service_role key. Used only to authorize this one internal call — never returned to clients.';

create or replace function private.get_setting(p_key text)
returns text
language sql
stable
security definer
set search_path = private
as $$
  select value from private.app_settings where key = p_key;
$$;

-- ---------- sms_logs: correlate a notification with its transaction ----------
-- The dev doc's original sms_logs shape (migration 7) has no
-- transaction reference, which made "did this transaction get an SMS"
-- unanswerable except by fragile member_id + trigger_type + time-window
-- matching. Nullable addition: loan_due/loan_overdue reminders (later
-- phases) aren't tied to a single transaction either.
alter table public.sms_logs
  add column if not exists transaction_id uuid references public.transactions (id) on delete set null;

create index if not exists idx_sms_logs_transaction_id on public.sms_logs (transaction_id);

comment on column public.sms_logs.transaction_id is
  'Added in Phase 5. Set by the send-transaction-sms Edge Function for deposit/withdrawal notifications; null for reminder-type messages that aren''t tied to one ledger entry.';

-- ---------- trigger: queue the SMS, never block the transaction ----------
create or replace function public.fn_queue_transaction_sms()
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
    -- Not configured yet (fresh checkout before the app_settings rows
    -- are filled in). Silently skip — SMS is a notification, never a
    -- condition for the deposit/withdrawal itself succeeding.
    return new;
  end if;

  begin
    perform net.http_post(
      url := v_base_url || '/functions/v1/send-transaction-sms',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_service_key
      ),
      body := jsonb_build_object('transaction_id', new.id)
    );
  exception when others then
    -- pg_net misconfigured, extension unavailable, etc. Log and move on.
    raise warning 'fn_queue_transaction_sms: failed to queue SMS for transaction %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

comment on function public.fn_queue_transaction_sms() is
  'Fires the send-transaction-sms Edge Function via pg_net after a deposit/withdrawal posts. Fire-and-forget: any failure here is caught and logged, never propagated, so SMS delivery problems can never block money movement.';

drop trigger if exists trg_transactions_queue_sms on public.transactions;
create trigger trg_transactions_queue_sms
  after insert on public.transactions
  for each row
  when (new.type in ('deposit', 'withdrawal'))
  execute function public.fn_queue_transaction_sms();
