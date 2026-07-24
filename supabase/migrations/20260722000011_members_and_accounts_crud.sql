-- ============================================================
-- 20260722000011_members_and_accounts_crud.sql
-- Phase 3: Member CRUD + savings account creation.
--
-- Plain reads/updates on members and savings_accounts already work
-- through the existing RLS policies (migration 9) via the normal
-- Supabase client (`supabase.from('members').select/update(...)`),
-- so this migration only adds what those simple calls can't do
-- safely on their own:
--
--   1. member_number generation — must be race-safe and unique per
--      Sacco, so it's generated server-side, not left to the client.
--   2. Creating a member and its opening savings account together —
--      needs to happen in one transaction so a failure never leaves
--      a member with no account or an orphaned account.
--   3. A guard against a member ending up with two 'shares' (or two
--      'regular'/'fixed_deposit') accounts by accident, while still
--      allowing multiple 'target' accounts (goal-based savings).
-- ============================================================

-- ---------- guard: at most one non-target account per type per member ----------
-- 'target' accounts are goal-based and a member may reasonably want
-- several (e.g. "school fees", "land deposit"), so they're excluded.
create unique index if not exists uq_savings_accounts_one_per_type
  on public.savings_accounts (member_id, account_type)
  where account_type <> 'target';

comment on index public.uq_savings_accounts_one_per_type is
  'Prevents duplicate shares/regular/fixed_deposit accounts per member. Multiple target (goal) accounts are allowed.';

-- ---------- member_number generation ----------
-- Format: <first 3 letters of subdomain, upper>-<zero-padded sequence>
-- e.g. NAK-000123. Sequence is scoped per Sacco by counting existing
-- members, guarded by an advisory lock so two concurrent inserts
-- can't race onto the same number.
create or replace function public.generate_member_number(p_sacco_id uuid)
returns text
language plpgsql
as $$
declare
  v_prefix text;
  v_next_seq int;
  v_candidate text;
begin
  -- Advisory lock keyed on the sacco_id so concurrent signups for the
  -- same Sacco serialize here rather than colliding on the unique
  -- (sacco_id, member_number) constraint.
  perform pg_advisory_xact_lock(hashtext('member_number:' || p_sacco_id::text));

  select upper(left(regexp_replace(subdomain, '[^a-zA-Z]', '', 'g'), 3))
  into v_prefix
  from public.saccos
  where id = p_sacco_id;

  if v_prefix is null or length(v_prefix) = 0 then
    v_prefix := 'MEM';
  end if;

  select coalesce(max(
    nullif(regexp_replace(member_number, '^.*-(\d+)$', '\1'), member_number)::int
  ), 0) + 1
  into v_next_seq
  from public.members
  where sacco_id = p_sacco_id
    and member_number ~ '-\d+$';

  v_candidate := v_prefix || '-' || lpad(v_next_seq::text, 6, '0');
  return v_candidate;
end;
$$;

comment on function public.generate_member_number(uuid) is
  'Generates the next sequential, Sacco-scoped member number (e.g. NAK-000123). Serialized via advisory lock to avoid races between concurrent member creations.';

-- ---------- create_member: member + optional opening account, atomically ----------
create or replace function public.create_member(
  p_sacco_id uuid,
  p_full_name text,
  p_id_number text,
  p_phone_number text,
  p_email text default null,
  p_next_of_kin_name text default null,
  p_next_of_kin_phone text default null,
  p_open_shares_account boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_number text;
  v_member_id uuid;
  v_account_id uuid;
begin
  if not public.is_sacco_staff(p_sacco_id) then
    raise exception 'Not authorized to add members to this Sacco' using errcode = '42501';
  end if;

  v_member_number := public.generate_member_number(p_sacco_id);

  insert into public.members (
    sacco_id, member_number, full_name, id_number, phone_number,
    email, next_of_kin_name, next_of_kin_phone
  ) values (
    p_sacco_id, v_member_number, p_full_name, p_id_number, p_phone_number,
    p_email, p_next_of_kin_name, p_next_of_kin_phone
  )
  returning id into v_member_id;

  if p_open_shares_account then
    insert into public.savings_accounts (sacco_id, member_id, account_type)
    values (p_sacco_id, v_member_id, 'shares')
    returning id into v_account_id;
  end if;

  return jsonb_build_object(
    'member_id', v_member_id,
    'member_number', v_member_number,
    'shares_account_id', v_account_id
  );
exception
  when unique_violation then
    raise exception 'A member with this ID number or phone number already exists in this Sacco'
      using errcode = 'unique_violation';
end;
$$;

comment on function public.create_member(uuid, text, text, text, text, text, text, boolean) is
  'Atomically creates a member (with a server-generated member_number) and, by default, an opening shares account. SECURITY DEFINER so it can generate member numbers, but re-checks is_sacco_staff() itself before writing anything.';

grant execute on function public.create_member(uuid, text, text, text, text, text, text, boolean) to authenticated;

-- ---------- create_savings_account: additional accounts for an existing member ----------
create or replace function public.create_savings_account(
  p_member_id uuid,
  p_account_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sacco_id uuid;
  v_account_id uuid;
begin
  select sacco_id into v_sacco_id from public.members where id = p_member_id;

  if v_sacco_id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;

  if not public.is_sacco_staff(v_sacco_id) then
    raise exception 'Not authorized to open accounts for this member' using errcode = '42501';
  end if;

  if p_account_type not in ('shares', 'regular', 'fixed_deposit', 'target') then
    raise exception 'Invalid account type: %', p_account_type using errcode = '22023';
  end if;

  insert into public.savings_accounts (sacco_id, member_id, account_type)
  values (v_sacco_id, p_member_id, p_account_type)
  returning id into v_account_id;

  return jsonb_build_object('account_id', v_account_id, 'account_type', p_account_type);
exception
  when unique_violation then
    raise exception 'This member already has an account of type "%"', p_account_type
      using errcode = 'unique_violation';
end;
$$;

comment on function public.create_savings_account(uuid, text) is
  'Opens an additional savings account for an existing member. SECURITY DEFINER to resolve sacco_id from member_id, but re-checks is_sacco_staff() before writing.';

grant execute on function public.create_savings_account(uuid, text) to authenticated;
