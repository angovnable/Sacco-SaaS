-- ============================================================
-- 20260722000002_platform_tenancy.sql
-- Tenant (Sacco) registry, platform super-admins, and Sacco staff.
-- ============================================================

-- ---------- saccos ----------
create table if not exists public.saccos (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  registration_number text unique,
  subdomain text not null unique,
  status text not null default 'trial'
    check (status in ('trial', 'active', 'suspended')),
  billing_tier text not null default 'starter'
    check (billing_tier in ('starter', 'growth', 'enterprise')),
  guarantor_liability_policy text not null default 'none'
    check (guarantor_liability_policy in ('joint', 'proportional', 'none')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_saccos_updated_at on public.saccos;
create trigger trg_saccos_updated_at
  before update on public.saccos
  for each row execute function public.set_updated_at();

comment on table public.saccos is 'Tenant registry. One row per Sacco using the platform.';
comment on column public.saccos.guarantor_liability_policy is
  'Per-Sacco policy for loan defaults. Platform never auto-debits guarantors regardless of value; this only controls flagging/reporting behavior.';

-- ---------- super_admins ----------
-- Platform-level operators (you), distinct from any Sacco's own admin role.
create table if not exists public.super_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.super_admins is 'Platform operators with cross-tenant access. Keep this list small.';

-- ---------- sacco_staff ----------
create table if not exists public.sacco_staff (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null
    check (role in ('sacco_admin', 'treasurer', 'loan_officer', 'teller')),
  status text not null default 'active'
    check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  unique (sacco_id, user_id)
);

create index if not exists idx_sacco_staff_user_id on public.sacco_staff (user_id);
create index if not exists idx_sacco_staff_sacco_id on public.sacco_staff (sacco_id);

comment on table public.sacco_staff is
  'Maps an auth user to a role within a specific Sacco. A user can staff multiple Saccos in principle, though v1 UX assumes one.';
