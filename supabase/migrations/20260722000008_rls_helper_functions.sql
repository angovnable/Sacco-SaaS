-- ============================================================
-- 20260722000008_rls_helper_functions.sql
-- Helper functions used by RLS policies. Scoping is done via
-- lookups against sacco_staff / members rather than custom JWT
-- claims, so no Supabase auth-hook configuration is required —
-- policies stay correct even before custom claims are set up.
-- All are STABLE + SECURITY DEFINER so they can read tables the
-- calling (anon/authenticated) role wouldn't otherwise see.
-- ============================================================

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.super_admins where user_id = auth.uid()
  );
$$;

create or replace function public.is_sacco_staff(p_sacco_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sacco_staff
    where sacco_id = p_sacco_id
      and user_id = auth.uid()
      and status = 'active'
  );
$$;

-- Restricted to roles allowed to approve/disburse loans and manage money movement.
create or replace function public.is_sacco_officer(p_sacco_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sacco_staff
    where sacco_id = p_sacco_id
      and user_id = auth.uid()
      and status = 'active'
      and role in ('sacco_admin', 'treasurer', 'loan_officer')
  );
$$;

create or replace function public.member_id_for_current_user()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.members where user_id = auth.uid();
$$;

create or replace function public.is_own_member_record(p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where id = p_member_id and user_id = auth.uid()
  );
$$;

comment on function public.is_sacco_staff(uuid) is
  'True if the calling user is any active staff role within the given Sacco.';
comment on function public.is_sacco_officer(uuid) is
  'True for roles allowed to approve loans / move money: sacco_admin, treasurer, loan_officer. Excludes teller.';
