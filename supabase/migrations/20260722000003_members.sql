-- ============================================================
-- 20260722000003_members.sql
-- Sacco members. user_id is nullable: a member exists as a record
-- from day one (added by staff), but only gets an auth.users link
-- once/if they activate self-service portal access.
-- ============================================================

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  member_number text not null,
  full_name text not null,
  id_number text not null,
  phone_number text not null,
  email text,
  next_of_kin_name text,
  next_of_kin_phone text,
  status text not null default 'active'
    check (status in ('active', 'dormant', 'exited')),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sacco_id, member_number),
  unique (sacco_id, id_number),
  unique (sacco_id, phone_number)
);

create index if not exists idx_members_sacco_id on public.members (sacco_id);
create index if not exists idx_members_user_id on public.members (user_id);
create index if not exists idx_members_phone on public.members (phone_number);

drop trigger if exists trg_members_updated_at on public.members;
create trigger trg_members_updated_at
  before update on public.members
  for each row execute function public.set_updated_at();

comment on table public.members is 'Sacco members. Uniqueness constraints are scoped per-Sacco, not global.';
comment on column public.members.user_id is
  'Linked auth.users row once the member activates self-service portal login. Null until then.';
