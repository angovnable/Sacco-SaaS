-- ============================================================
-- 20260722000012_manual_transactions.sql
-- Phase 4: Manual deposit/withdrawal → ledger + balance trigger.
--
-- The ledger itself (public.transactions), the balance-apply trigger
-- (fn_transactions_apply, migration 5) and the base RLS policy
-- (transactions_staff_insert, migration 9) already exist — any active
-- Sacco staff member can INSERT into public.transactions directly and
-- the trigger derives balance_after atomically.
--
-- What a raw insert does NOT protect against, and what this RPC adds:
--   1. A teller/treasurer could otherwise post a 'loan_disbursement'
--      or 'loan_repayment' transaction by hand, bypassing the loan
--      approval flow entirely (that flow lands in a later phase).
--      Manual entry is restricted to 'deposit' / 'withdrawal' only.
--   2. 'source' could otherwise be set to 'mpesa' on a hand-typed
--      transaction, which would misrepresent it in reconciliation.
--      Manual entry is restricted to 'cash' / 'bank'.
--   3. Nothing stops a transaction being posted against a dormant or
--      closed account. This RPC checks account status first.
--   4. The ledger trigger's "insufficient balance" error references
--      the account by raw UUID — fine as a last-resort guard, but not
--      something to show a teller. This RPC pre-checks the balance
--      with a readable message; the trigger remains the authoritative
--      enforcement either way (defense in depth, same pattern as
--      create_member re-checking is_sacco_staff() despite RLS).
-- ============================================================

create or replace function public.record_manual_transaction(
  p_account_id uuid,
  p_type text,
  p_amount numeric,
  p_source text default 'cash',
  p_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sacco_id uuid;
  v_account_status text;
  v_balance numeric;
  v_transaction_id uuid;
  v_balance_after numeric;
begin
  if p_type not in ('deposit', 'withdrawal') then
    raise exception 'Manual entry only supports deposit or withdrawal (got "%"). Loan transactions are posted by the loan workflow.', p_type
      using errcode = '22023';
  end if;

  if p_source not in ('cash', 'bank') then
    raise exception 'Manual entry only supports cash or bank as source (got "%"). M-Pesa transactions are posted by the payment integration.', p_source
      using errcode = '22023';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero' using errcode = '22023';
  end if;

  -- Lock the account row now so the balance we validate against can't
  -- change under us before the insert below re-locks it in the trigger.
  select sacco_id, status, balance
    into v_sacco_id, v_account_status, v_balance
  from public.savings_accounts
  where id = p_account_id
  for update;

  if v_sacco_id is null then
    raise exception 'Savings account not found' using errcode = 'P0002';
  end if;

  if not public.is_sacco_staff(v_sacco_id) then
    raise exception 'Not authorized to record transactions for this Sacco' using errcode = '42501';
  end if;

  if v_account_status <> 'active' then
    raise exception 'Cannot post a transaction to a % account', v_account_status
      using errcode = '22023';
  end if;

  if p_type = 'withdrawal' and v_balance < p_amount then
    raise exception 'Insufficient balance: available %, requested %', v_balance, p_amount
      using errcode = '22023';
  end if;

  insert into public.transactions (
    sacco_id, account_id, type, amount, reference, source, initiated_by
  ) values (
    v_sacco_id, p_account_id, p_type, p_amount, nullif(trim(p_reference), ''), p_source, auth.uid()
  )
  returning id, balance_after into v_transaction_id, v_balance_after;

  return jsonb_build_object(
    'transaction_id', v_transaction_id,
    'account_id', p_account_id,
    'type', p_type,
    'amount', p_amount,
    'source', p_source,
    'balance_after', v_balance_after
  );
end;
$$;

comment on function public.record_manual_transaction(uuid, text, numeric, text, text) is
  'Posts a manual (cash/bank) deposit or withdrawal. SECURITY DEFINER to lock/read the account ahead of the ledger trigger, but re-checks is_sacco_staff() and account status before writing. loan_disbursement/loan_repayment and mpesa/system sources are intentionally out of scope — those are written by their own flows.';

grant execute on function public.record_manual_transaction(uuid, text, numeric, text, text) to authenticated;
