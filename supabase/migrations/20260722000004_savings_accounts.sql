-- ============================================================
-- 20260722000004_savings_accounts.sql
-- Savings accounts. balance is DERIVED — never written directly
-- outside of the trigger defined in the transactions migration.
-- ============================================================

create table if not exists public.savings_accounts (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  account_type text not null
    check (account_type in ('shares', 'regular', 'fixed_deposit', 'target')),
  balance numeric(14, 2) not null default 0,
  status text not null default 'active'
    check (status in ('active', 'dormant', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_savings_accounts_sacco_id on public.savings_accounts (sacco_id);
create index if not exists idx_savings_accounts_member_id on public.savings_accounts (member_id);

drop trigger if exists trg_savings_accounts_updated_at on public.savings_accounts;
create trigger trg_savings_accounts_updated_at
  before update on public.savings_accounts
  for each row execute function public.set_updated_at();

comment on column public.savings_accounts.balance is
  'DERIVED FIELD. Only ever mutated by fn_transactions_apply() via INSERT on public.transactions. Do not UPDATE directly.';
