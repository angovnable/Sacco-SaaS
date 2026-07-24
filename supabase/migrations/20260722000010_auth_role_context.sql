-- ============================================================
-- 20260722000010_auth_role_context.sql
-- Phase 2: Auth + role hierarchy.
--
-- The client authenticates with plain Supabase email/password auth
-- (see seed.sql for test accounts). Role membership itself is NOT
-- stored in a JWT claim (existing RLS in migration 9 already reads
-- straight from sacco_staff/members, which is the right call for
-- correctness). The frontend, however, needs a single cheap call on
-- login to answer "who is this user, and what can they see" so it
-- can route them to the right dashboard and hide UI they can't use.
--
-- get_my_context() is that call. It is STABLE + SECURITY DEFINER,
-- same pattern as the helpers in migration 8, and only ever reflects
-- rows the calling user is already entitled to see (super_admins /
-- sacco_staff / members for that same user), so it exposes nothing
-- that RLS would otherwise hide.
-- ============================================================

create or replace function public.get_my_context()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'is_super_admin', public.is_super_admin(),
    'staff_memberships', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'sacco_id', s.sacco_id,
          'sacco_name', sc.name,
          'subdomain', sc.subdomain,
          'role', s.role,
          'status', s.status
        )
        order by sc.name
      )
      from public.sacco_staff s
      join public.saccos sc on sc.id = s.sacco_id
      where s.user_id = auth.uid()
    ), '[]'::jsonb),
    'member_profiles', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'member_id', m.id,
          'sacco_id', m.sacco_id,
          'sacco_name', sc.name,
          'subdomain', sc.subdomain,
          'member_number', m.member_number,
          'status', m.status
        )
        order by sc.name
      )
      from public.members m
      join public.saccos sc on sc.id = m.sacco_id
      where m.user_id = auth.uid()
    ), '[]'::jsonb)
  );
$$;

comment on function public.get_my_context() is
  'Single-call role/tenancy resolution for the authenticated user. Drives frontend routing and role-based UI. Reflects only rows the caller already owns (super_admins / sacco_staff / members), so it grants no visibility beyond existing RLS.';

grant execute on function public.get_my_context() to authenticated;

-- ---------- audit trail for staff role changes ----------
-- Phase 2 introduces staff-role management from the sacco_admin
-- dashboard (promote/suspend/change role). Because this directly
-- changes what a user can do and see, every change is logged.
create table if not exists public.sacco_staff_audit_log (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  target_user_id uuid not null references auth.users (id) on delete cascade,
  changed_by uuid references auth.users (id) on delete set null,
  action text not null
    check (action in ('created', 'role_changed', 'suspended', 'reactivated')),
  previous_role text,
  new_role text,
  previous_status text,
  new_status text,
  created_at timestamptz not null default now()
);

create index if not exists idx_sacco_staff_audit_sacco_id
  on public.sacco_staff_audit_log (sacco_id);

comment on table public.sacco_staff_audit_log is
  'Append-only audit trail for sacco_staff role/status changes. Written by fn_log_sacco_staff_change trigger, never directly by clients.';

alter table public.sacco_staff_audit_log enable row level security;

drop policy if exists sacco_staff_audit_super_admin_all on public.sacco_staff_audit_log;
create policy sacco_staff_audit_super_admin_all on public.sacco_staff_audit_log
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists sacco_staff_audit_admin_select on public.sacco_staff_audit_log;
create policy sacco_staff_audit_admin_select on public.sacco_staff_audit_log
  for select using (
    exists (
      select 1 from public.sacco_staff s
      where s.sacco_id = sacco_staff_audit_log.sacco_id
        and s.user_id = auth.uid()
        and s.role = 'sacco_admin'
    )
  );

-- No insert/update/delete policy for clients: rows are written only
-- by the trigger below, which runs as the table owner.
create or replace function public.fn_log_sacco_staff_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.sacco_staff_audit_log
      (sacco_id, target_user_id, changed_by, action, new_role, new_status)
    values
      (new.sacco_id, new.user_id, auth.uid(), 'created', new.role, new.status);
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      insert into public.sacco_staff_audit_log
        (sacco_id, target_user_id, changed_by, action, previous_role, new_role, previous_status, new_status)
      values
        (new.sacco_id, new.user_id, auth.uid(), 'role_changed', old.role, new.role, old.status, new.status);
    elsif old.status = 'active' and new.status = 'suspended' then
      insert into public.sacco_staff_audit_log
        (sacco_id, target_user_id, changed_by, action, previous_status, new_status)
      values
        (new.sacco_id, new.user_id, auth.uid(), 'suspended', old.status, new.status);
    elsif old.status = 'suspended' and new.status = 'active' then
      insert into public.sacco_staff_audit_log
        (sacco_id, target_user_id, changed_by, action, previous_status, new_status)
      values
        (new.sacco_id, new.user_id, auth.uid(), 'reactivated', old.status, new.status);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sacco_staff_audit on public.sacco_staff;
create trigger trg_sacco_staff_audit
  after insert or update on public.sacco_staff
  for each row execute function public.fn_log_sacco_staff_change();
