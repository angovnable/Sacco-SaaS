-- ============================================================
-- 20260722000016_dashboard_stats.sql
-- Phase 9: role dashboards. Aggregate reads are expensive to do as
-- several round-tripped client queries (and, for money sums, would
-- otherwise mean pulling every row to the client to reduce() them),
-- so — same reasoning as get_my_context() in migration 10 — these
-- are single SECURITY DEFINER RPCs that return one jsonb payload
-- each. Both re-check caller privilege internally rather than
-- relying solely on RLS, since they aggregate across rows the
-- caller couldn't necessarily SELECT individually (e.g. a treasurer
-- calling sum() over other staff's transactions).
-- ============================================================

-- ---------- platform-wide stats (super_admin only) ----------
create or replace function public.get_platform_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Only platform super admins can view platform-wide stats';
  end if;

  select jsonb_build_object(
    'sacco_counts', (
      select jsonb_build_object(
        'total', count(*),
        'trial', count(*) filter (where status = 'trial'),
        'active', count(*) filter (where status = 'active'),
        'suspended', count(*) filter (where status = 'suspended')
      )
      from public.saccos
    ),
    'total_members', (select count(*) from public.members where status = 'active'),
    'total_savings_balance', (select coalesce(sum(balance), 0) from public.savings_accounts where status = 'active'),
    'loan_counts', (
      select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'active', count(*) filter (where status = 'active'),
        'defaulted', count(*) filter (where status = 'defaulted')
      )
      from public.loans
    ),
    'total_active_loan_principal', (
      select coalesce(sum(principal), 0) from public.loans where status = 'active'
    ),
    'recent_saccos', (
      select coalesce(jsonb_agg(row_to_json(recent) order by recent.created_at desc), '[]'::jsonb)
      from (
        select s.id, s.name, s.subdomain, s.status, s.billing_tier, s.created_at,
          (select count(*) from public.members m where m.sacco_id = s.id and m.status = 'active') as member_count
        from public.saccos s
        order by s.created_at desc
        limit 5
      ) recent
    )
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.get_platform_dashboard_stats() is
  'Platform-wide aggregate stats for the super_admin dashboard. Raises if the caller is not a super admin.';

-- ---------- single-Sacco stats (any active staff role at that Sacco) ----------
create or replace function public.get_sacco_dashboard_stats(p_sacco_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not (public.is_super_admin() or public.is_sacco_staff(p_sacco_id)) then
    raise exception 'Not authorized to view this Sacco''s dashboard';
  end if;

  select jsonb_build_object(
    'member_counts', (
      select jsonb_build_object(
        'total', count(*),
        'active', count(*) filter (where status = 'active'),
        'dormant', count(*) filter (where status = 'dormant'),
        'exited', count(*) filter (where status = 'exited')
      )
      from public.members where sacco_id = p_sacco_id
    ),
    'total_savings_balance', (
      select coalesce(sum(balance), 0) from public.savings_accounts
      where sacco_id = p_sacco_id and status = 'active'
    ),
    'loan_counts', (
      select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'approved', count(*) filter (where status = 'approved'),
        'active', count(*) filter (where status = 'active'),
        'completed', count(*) filter (where status = 'completed'),
        'defaulted', count(*) filter (where status = 'defaulted')
      )
      from public.loans where sacco_id = p_sacco_id
    ),
    'total_active_loan_principal', (
      select coalesce(sum(principal), 0) from public.loans
      where sacco_id = p_sacco_id and status = 'active'
    ),
    'overdue_installments', (
      select jsonb_build_object(
        'count', count(*),
        'portfolio_at_risk', coalesce(sum(amount_due - amount_paid), 0)
      )
      from public.loan_repayment_schedule
      where sacco_id = p_sacco_id and status = 'overdue'
    ),
    'pending_stk_pushes', (
      select count(*) from public.mpesa_stk_requests
      where sacco_id = p_sacco_id and status = 'pending'
    ),
    'recent_sms_failures_7d', (
      select count(*) from public.sms_logs
      where sacco_id = p_sacco_id and status = 'failed' and sent_at > now() - interval '7 days'
    ),
    'staff_count', (
      select count(*) from public.sacco_staff
      where sacco_id = p_sacco_id and status = 'active'
    ),
    'recent_transactions', (
      select coalesce(jsonb_agg(row_to_json(recent) order by recent.created_at desc), '[]'::jsonb)
      from (
        select t.id, t.type, t.amount, t.source, t.created_at,
          sa.account_type, m.full_name, m.member_number
        from public.transactions t
        join public.savings_accounts sa on sa.id = t.account_id
        join public.members m on m.id = sa.member_id
        where t.sacco_id = p_sacco_id
        order by t.created_at desc
        limit 5
      ) recent
    )
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.get_sacco_dashboard_stats(uuid) is
  'Per-Sacco aggregate stats for staff dashboards (sacco_admin/treasurer/loan_officer/teller views). Raises if the caller has no active staff role at that Sacco (super_admin exempt).';

-- ---------- own member self-service summary (member role) ----------
create or replace function public.get_member_dashboard_stats(p_member_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not (public.is_super_admin() or public.is_own_member_record(p_member_id)) then
    raise exception 'Not authorized to view this member''s dashboard';
  end if;

  select jsonb_build_object(
    'total_savings_balance', (
      select coalesce(sum(balance), 0) from public.savings_accounts
      where member_id = p_member_id and status = 'active'
    ),
    'accounts', (
      select coalesce(jsonb_agg(row_to_json(a) order by a.account_type), '[]'::jsonb)
      from (
        select id, account_type, balance, status
        from public.savings_accounts
        where member_id = p_member_id
      ) a
    ),
    'active_loans', (
      select coalesce(jsonb_agg(row_to_json(l) order by l.created_at desc), '[]'::jsonb)
      from (
        select id, principal, approved_amount, status, term_months, disbursed_at, created_at
        from public.loans
        where member_id = p_member_id and status in ('pending', 'approved', 'active')
      ) l
    ),
    'next_installment_due', (
      select jsonb_build_object('due_date', s.due_date, 'amount_due', s.amount_due, 'amount_paid', s.amount_paid)
      from public.loan_repayment_schedule s
      join public.loans l on l.id = s.loan_id
      where l.member_id = p_member_id and s.status in ('due', 'overdue', 'upcoming')
      order by s.due_date asc
      limit 1
    )
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.get_member_dashboard_stats(uuid) is
  'Self-service summary for a member''s own dashboard: balances, active loans, next repayment due.';
