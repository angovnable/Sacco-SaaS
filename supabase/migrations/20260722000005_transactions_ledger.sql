-- ============================================================
-- 20260722000005_transactions_ledger.sql
-- Append-only ledger: source of truth for all money movement.
-- No UPDATE or DELETE is permitted (enforced by trigger below);
-- corrections must be posted as new offsetting transactions.
-- ============================================================

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  account_id uuid not null references public.savings_accounts (id) on delete restrict,
  type text not null
    check (type in ('deposit', 'withdrawal', 'loan_disbursement', 'loan_repayment')),
  amount numeric(14, 2) not null check (amount > 0),
  balance_after numeric(14, 2), -- set by trigger, not by caller
  reference text,
  source text not null default 'system'
    check (source in ('mpesa', 'cash', 'bank', 'system')),
  initiated_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_sacco_id on public.transactions (sacco_id);
create index if not exists idx_transactions_account_id on public.transactions (account_id);
create index if not exists idx_transactions_created_at on public.transactions (created_at);

comment on table public.transactions is
  'Append-only ledger. balance_after is computed server-side by fn_transactions_apply — callers must not set it.';

-- ---------- Balance-apply trigger ----------
-- Runs BEFORE INSERT so it can both lock/update the account row and
-- stamp NEW.balance_after in the same operation.
create or replace function public.fn_transactions_apply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sign numeric;
  v_new_balance numeric;
  v_account_sacco_id uuid;
begin
  -- Sign convention is from the member's savings-account perspective:
  -- deposit/loan_disbursement add funds to the account (member receives
  -- money); withdrawal/loan_repayment remove funds (member pays money out).
  if new.type in ('deposit', 'loan_disbursement') then
    v_sign := 1;
  elsif new.type in ('withdrawal', 'loan_repayment') then
    v_sign := -1;
  else
    raise exception 'fn_transactions_apply: unrecognized transaction type %', new.type;
  end if;

  -- Row-lock the account, apply the signed amount, get the new balance atomically.
  update public.savings_accounts
     set balance = balance + (v_sign * new.amount)
   where id = new.account_id
  returning balance, sacco_id into v_new_balance, v_account_sacco_id;

  if v_new_balance is null then
    raise exception 'fn_transactions_apply: savings account % not found', new.account_id;
  end if;

  if v_account_sacco_id <> new.sacco_id then
    raise exception 'fn_transactions_apply: sacco_id mismatch between transaction and account';
  end if;

  if v_sign = -1 and v_new_balance < 0 then
    raise exception 'fn_transactions_apply: insufficient balance for account %', new.account_id;
  end if;

  new.balance_after := v_new_balance;
  return new;
end;
$$;

drop trigger if exists trg_transactions_apply on public.transactions;
create trigger trg_transactions_apply
  before insert on public.transactions
  for each row execute function public.fn_transactions_apply();

-- ---------- Immutability guard ----------
-- The ledger is append-only. Block UPDATE and DELETE outright.
create or replace function public.fn_block_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'transactions is an append-only ledger: % is not permitted', tg_op;
end;
$$;

drop trigger if exists trg_transactions_block_update on public.transactions;
create trigger trg_transactions_block_update
  before update on public.transactions
  for each row execute function public.fn_block_ledger_mutation();

drop trigger if exists trg_transactions_block_delete on public.transactions;
create trigger trg_transactions_block_delete
  before delete on public.transactions
  for each row execute function public.fn_block_ledger_mutation();
