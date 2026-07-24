-- ============================================================
-- 20260722000007_integrations.sql
-- M-Pesa callback staging + reconciliation, and SMS audit log.
-- Both tables are written primarily by Edge Functions using the
-- service role — RLS policies (next migration) restrict client
-- access to read-only for staff.
-- ============================================================

-- ---------- mpesa_transactions ----------
create table if not exists public.mpesa_transactions (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid references public.saccos (id) on delete cascade,
  member_id uuid references public.members (id) on delete set null,
  mpesa_receipt text not null unique,
  amount numeric(14, 2) not null,
  phone_number text not null,
  raw_callback jsonb not null,
  matched_transaction_id uuid references public.transactions (id),
  status text not null default 'received'
    check (status in ('received', 'matched', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_mpesa_transactions_sacco_id on public.mpesa_transactions (sacco_id);
create index if not exists idx_mpesa_transactions_member_id on public.mpesa_transactions (member_id);
create index if not exists idx_mpesa_transactions_status on public.mpesa_transactions (status);

comment on table public.mpesa_transactions is
  'Staging table for Daraja callbacks. sacco_id/member_id are nullable because a callback can arrive before the paying phone number is matched to a known member.';
comment on column public.mpesa_transactions.mpesa_receipt is
  'Unique constraint is the idempotency guard against Daraja retrying the same callback.';

-- ---------- sms_logs ----------
create table if not exists public.sms_logs (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  member_id uuid references public.members (id) on delete set null,
  message text not null,
  trigger_type text not null
    check (trigger_type in ('deposit', 'withdrawal', 'loan_repayment', 'loan_due', 'loan_overdue')),
  status text not null default 'sent'
    check (status in ('sent', 'failed')),
  sent_at timestamptz not null default now()
);

create index if not exists idx_sms_logs_sacco_id on public.sms_logs (sacco_id);
create index if not exists idx_sms_logs_member_id on public.sms_logs (member_id);

-- ---------- sacco_billing_usage (metering, referenced in dev doc \u00a78.1) ----------
create table if not exists public.sacco_billing_usage (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  billing_period date not null,   -- first day of the billing month
  active_member_count int not null default 0,
  sms_sent_count int not null default 0,
  created_at timestamptz not null default now(),
  unique (sacco_id, billing_period)
);

comment on table public.sacco_billing_usage is
  'Per-cycle metering snapshot for invoicing. Populated by a scheduled job (pg_cron), not required for prototype functionality.';
