-- ============================================================
-- 20260722000015_loan_lifecycle.sql
-- Phase 7: Loan request → approval → disbursement → repayment.
--
-- The schema (loans, loan_products, loan_guarantors,
-- loan_repayment_schedule), the transactions.type check constraint
-- (already includes 'loan_disbursement'/'loan_repayment'), the
-- balance-sign convention in fn_transactions_apply (already handles
-- both), and every RLS policy this phase needs (loans_officer_manage,
-- loan_guarantors_self_respond, repayment_schedule_staff_all, etc.)
-- were all laid down back in migrations 6 and 9, in anticipation of
-- this phase. What was missing — and what this migration adds — is
-- the actual workflow: the columns that track a request through
-- review, the table that records which payment settled which
-- installment, and the four RPCs that enforce the business rules a
-- raw insert/update can't (borrowing limits, single-active-loan,
-- schedule integrity, payment allocation).
--
-- Amortization math (the actual reducing-balance schedule
-- calculation) deliberately stays in the frontend, per the decision
-- already recorded in migration 6's header comment — it's a pure
-- calculation, easiest to unit-test as a plain TypeScript function,
-- and disburse_loan() below only validates + persists the result
-- rather than recomputing it in SQL.
-- ============================================================

-- ---------- loans: track a request through review/disbursement ----------
alter table public.loans add column if not exists requested_amount numeric(14, 2);
update public.loans set requested_amount = principal where requested_amount is null;
alter table public.loans alter column requested_amount set not null;

alter table public.loans add column if not exists approved_amount numeric(14, 2);
alter table public.loans add column if not exists approved_by uuid references auth.users (id);
alter table public.loans add column if not exists rejection_reason text;
alter table public.loans add column if not exists disbursement_account_id uuid references public.savings_accounts (id);
alter table public.loans add column if not exists reviewed_at timestamptz;

-- Backfill for any loan that was already disbursed before this
-- migration (e.g. the seeded active loan): recover the disbursement
-- account from its linked transaction, and treat its principal as
-- the approved amount since it clearly passed review to get this far.
update public.loans l
set disbursement_account_id = t.account_id
from public.transactions t
where l.disbursement_transaction_id = t.id
  and l.disbursement_account_id is null;

update public.loans
set approved_amount = principal
where status in ('active', 'completed', 'defaulted')
  and approved_amount is null;

comment on column public.loans.requested_amount is
  'What the member originally asked for. principal may be lowered at approval; this preserves the original ask.';
comment on column public.loans.approved_amount is
  'What an officer actually approved. Copied into principal at approval time — principal is always "the current authoritative amount" for interest/schedule purposes.';

-- ---------- transactions: trace a disbursement/repayment back to its loan ----------
alter table public.transactions add column if not exists loan_id uuid references public.loans (id) on delete set null;
create index if not exists idx_transactions_loan_id on public.transactions (loan_id);

comment on column public.transactions.loan_id is
  'Set on loan_disbursement/loan_repayment rows by disburse_loan()/record_loan_repayment(). Null for deposit/withdrawal, and for pre-Phase-7 historical rows.';

-- ---------- loan_repayment_allocations ----------
-- Which specific transaction paid down which specific installment.
-- A single payment can span more than one installment (e.g. catching
-- up after a missed one), so this is its own table rather than a
-- single FK on loan_repayment_schedule.
create table if not exists public.loan_repayment_allocations (
  id uuid primary key default gen_random_uuid(),
  sacco_id uuid not null references public.saccos (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  schedule_id uuid not null references public.loan_repayment_schedule (id) on delete cascade,
  transaction_id uuid not null references public.transactions (id) on delete restrict,
  amount_applied numeric(14, 2) not null check (amount_applied > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_repayment_allocations_loan_id on public.loan_repayment_allocations (loan_id);
create index if not exists idx_repayment_allocations_schedule_id on public.loan_repayment_allocations (schedule_id);
create index if not exists idx_repayment_allocations_transaction_id on public.loan_repayment_allocations (transaction_id);

comment on table public.loan_repayment_allocations is
  'Audit trail of how each loan_repayment transaction was split across installments. Written only by record_loan_repayment().';

alter table public.loan_repayment_allocations enable row level security;

drop policy if exists repayment_allocations_super_admin_all on public.loan_repayment_allocations;
create policy repayment_allocations_super_admin_all on public.loan_repayment_allocations
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists repayment_allocations_staff_select on public.loan_repayment_allocations;
create policy repayment_allocations_staff_select on public.loan_repayment_allocations
  for select using (public.is_sacco_staff(sacco_id));

drop policy if exists repayment_allocations_self_select on public.loan_repayment_allocations;
create policy repayment_allocations_self_select on public.loan_repayment_allocations
  for select using (
    exists (
      select 1 from public.loans l
      where l.id = loan_repayment_allocations.loan_id
        and public.is_own_member_record(l.member_id)
    )
  );
-- No INSERT/UPDATE/DELETE policies: written only by
-- record_loan_repayment() (SECURITY DEFINER), same pattern as
-- mpesa_stk_requests in migration 14.

-- ---------- request_loan ----------
create or replace function public.request_loan(
  p_member_id uuid,
  p_loan_product_id uuid,
  p_principal numeric,
  p_term_months int,
  p_guarantor_member_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sacco_id uuid;
  v_member_status text;
  v_product_sacco_id uuid;
  v_product_status text;
  v_max_multiplier numeric;
  v_max_term_months int;
  v_interest_rate numeric;
  v_total_savings numeric;
  v_loan_id uuid;
  v_guarantor_id uuid;
  v_guarantor_count int;
  v_guarantor_share numeric;
begin
  select sacco_id, status into v_sacco_id, v_member_status
  from public.members where id = p_member_id;

  if v_sacco_id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;

  if not (public.is_sacco_staff(v_sacco_id) or public.is_own_member_record(p_member_id)) then
    raise exception 'Not authorized to request a loan for this member' using errcode = '42501';
  end if;

  if v_member_status <> 'active' then
    raise exception 'Cannot request a loan for a % member', v_member_status using errcode = '22023';
  end if;

  select sacco_id, status, max_multiplier, max_term_months, interest_rate
    into v_product_sacco_id, v_product_status, v_max_multiplier, v_max_term_months, v_interest_rate
  from public.loan_products
  where id = p_loan_product_id;

  if v_product_sacco_id is null then
    raise exception 'Loan product not found' using errcode = 'P0002';
  end if;

  if v_product_sacco_id <> v_sacco_id then
    raise exception 'Loan product does not belong to this member''s Sacco' using errcode = '22023';
  end if;

  if v_product_status <> 'active' then
    raise exception 'This loan product is no longer offered' using errcode = '22023';
  end if;

  if p_term_months is null or p_term_months <= 0 or p_term_months > v_max_term_months then
    raise exception 'Term must be between 1 and % months for this product', v_max_term_months
      using errcode = '22023';
  end if;

  if p_principal is null or p_principal <= 0 then
    raise exception 'Amount must be greater than zero' using errcode = '22023';
  end if;

  -- A member can only have one loan in flight at a time (pending,
  -- approved-but-not-yet-disbursed, or active) — keeps borrowing
  -- limits and repayment tracking unambiguous for v1.
  if exists (
    select 1 from public.loans
    where member_id = p_member_id and status in ('pending', 'approved', 'active')
  ) then
    raise exception 'This member already has a loan request or active loan in progress' using errcode = '22023';
  end if;

  select coalesce(sum(balance), 0) into v_total_savings
  from public.savings_accounts
  where member_id = p_member_id and status = 'active';

  if p_principal > v_max_multiplier * v_total_savings then
    raise exception 'Amount exceeds this product''s limit of %x savings (member has % in active savings)',
      v_max_multiplier, v_total_savings
      using errcode = '22023';
  end if;

  insert into public.loans (
    sacco_id, member_id, loan_product_id, principal, requested_amount,
    interest_rate, interest_method, term_months, status
  ) values (
    v_sacco_id, p_member_id, p_loan_product_id, p_principal, p_principal,
    v_interest_rate, 'reducing_balance', p_term_months, 'pending'
  )
  returning id into v_loan_id;

  -- Optional guarantors, split evenly across however many were named.
  -- loan_guarantors already has full RLS (migration 9) for the
  -- guarantor's own accept/decline; this just creates the pending
  -- rows atomically with the request.
  if p_guarantor_member_ids is not null and array_length(p_guarantor_member_ids, 1) > 0 then
    select count(distinct g) into v_guarantor_count
    from unnest(p_guarantor_member_ids) as g
    where g <> p_member_id;

    if v_guarantor_count > 0 then
      v_guarantor_share := round(p_principal / v_guarantor_count, 2);

      for v_guarantor_id in
        select distinct g from unnest(p_guarantor_member_ids) as g where g <> p_member_id
      loop
        insert into public.loan_guarantors (
          sacco_id, loan_id, guarantor_member_id, amount_guaranteed, status
        ) values (
          v_sacco_id, v_loan_id, v_guarantor_id, v_guarantor_share, 'pending'
        )
        on conflict (loan_id, guarantor_member_id) do nothing;
      end loop;
    end if;
  end if;

  return jsonb_build_object(
    'id', v_loan_id,
    'sacco_id', v_sacco_id,
    'member_id', p_member_id,
    'status', 'pending'
  );
end;
$$;

comment on function public.request_loan(uuid, uuid, numeric, int, uuid[]) is
  'Creates a pending loan request after checking member/product status, term limit, the max_multiplier x savings borrowing cap, and that the member has no other loan already in flight. Optionally records named guarantors as pending — approval is not gated on guarantor acceptance in v1; that status is informational for the reviewing officer.';

grant execute on function public.request_loan(uuid, uuid, numeric, int, uuid[]) to authenticated;

-- ---------- review_loan ----------
create or replace function public.review_loan(
  p_loan_id uuid,
  p_decision text,
  p_approved_amount numeric default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sacco_id uuid;
  v_member_id uuid;
  v_loan_product_id uuid;
  v_requested_amount numeric;
  v_status text;
  v_max_multiplier numeric;
  v_total_savings numeric;
  v_final_amount numeric;
begin
  if p_decision not in ('approve', 'reject') then
    raise exception 'Decision must be ''approve'' or ''reject'' (got "%")', p_decision using errcode = '22023';
  end if;

  select sacco_id, member_id, loan_product_id, requested_amount, status
    into v_sacco_id, v_member_id, v_loan_product_id, v_requested_amount, v_status
  from public.loans
  where id = p_loan_id
  for update;

  if v_sacco_id is null then
    raise exception 'Loan not found' using errcode = 'P0002';
  end if;

  if not public.is_sacco_officer(v_sacco_id) then
    raise exception 'Not authorized to review loans for this Sacco' using errcode = '42501';
  end if;

  if v_status <> 'pending' then
    raise exception 'Loan is % — only a pending loan can be reviewed', v_status using errcode = '22023';
  end if;

  if p_decision = 'reject' then
    if p_notes is null or trim(p_notes) = '' then
      raise exception 'A rejection reason is required' using errcode = '22023';
    end if;

    update public.loans
      set status = 'rejected', rejection_reason = p_notes, approved_by = auth.uid(), reviewed_at = now()
    where id = p_loan_id;

    return jsonb_build_object('id', p_loan_id, 'status', 'rejected');
  end if;

  -- approve
  v_final_amount := coalesce(p_approved_amount, v_requested_amount);

  if v_final_amount <= 0 then
    raise exception 'Approved amount must be greater than zero' using errcode = '22023';
  end if;

  if v_final_amount > v_requested_amount then
    raise exception 'Approved amount (%) cannot exceed the requested amount (%)', v_final_amount, v_requested_amount
      using errcode = '22023';
  end if;

  -- Re-check the borrowing cap: savings can move between request and
  -- review, so re-validate rather than trusting the check that ran
  -- at request time (same defense-in-depth as record_manual_transaction).
  select max_multiplier into v_max_multiplier from public.loan_products where id = v_loan_product_id;

  select coalesce(sum(balance), 0) into v_total_savings
  from public.savings_accounts
  where member_id = v_member_id and status = 'active';

  if v_final_amount > v_max_multiplier * v_total_savings then
    raise exception 'Approved amount exceeds this product''s limit of %x savings (member now has % in active savings)',
      v_max_multiplier, v_total_savings
      using errcode = '22023';
  end if;

  update public.loans
    set status = 'approved',
        approved_amount = v_final_amount,
        principal = v_final_amount,
        approved_by = auth.uid(),
        reviewed_at = now()
  where id = p_loan_id;

  return jsonb_build_object('id', p_loan_id, 'status', 'approved', 'approved_amount', v_final_amount);
end;
$$;

comment on function public.review_loan(uuid, text, numeric, text) is
  'Approves or rejects a pending loan. On approval, principal is overwritten with the approved amount (which may be less than what was requested, never more) and re-validated against the borrowing cap. Restricted to is_sacco_officer — excludes tellers.';

grant execute on function public.review_loan(uuid, text, numeric, text) to authenticated;

-- ---------- disburse_loan ----------
create or replace function public.disburse_loan(
  p_loan_id uuid,
  p_account_id uuid,
  p_schedule jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sacco_id uuid;
  v_member_id uuid;
  v_principal numeric;
  v_status text;
  v_account_member_id uuid;
  v_account_sacco_id uuid;
  v_account_status text;
  v_schedule_count int;
  v_schedule_principal_sum numeric;
  v_transaction_id uuid;
  v_balance_after numeric;
begin
  select sacco_id, member_id, principal, status
    into v_sacco_id, v_member_id, v_principal, v_status
  from public.loans
  where id = p_loan_id
  for update;

  if v_sacco_id is null then
    raise exception 'Loan not found' using errcode = 'P0002';
  end if;

  if not public.is_sacco_officer(v_sacco_id) then
    raise exception 'Not authorized to disburse loans for this Sacco' using errcode = '42501';
  end if;

  if v_status <> 'approved' then
    raise exception 'Loan is % — only an approved loan can be disbursed', v_status using errcode = '22023';
  end if;

  select member_id, sacco_id, status
    into v_account_member_id, v_account_sacco_id, v_account_status
  from public.savings_accounts
  where id = p_account_id
  for update;

  if v_account_sacco_id is null then
    raise exception 'Disbursement account not found' using errcode = 'P0002';
  end if;

  if v_account_member_id <> v_member_id or v_account_sacco_id <> v_sacco_id then
    raise exception 'Disbursement account does not belong to this loan''s member' using errcode = '22023';
  end if;

  if v_account_status <> 'active' then
    raise exception 'Cannot disburse into a % account', v_account_status using errcode = '22023';
  end if;

  -- Sanity-check the frontend-computed schedule before trusting it:
  -- non-empty, and its principal_due total matches the approved
  -- principal within a couple of cents of rounding slack. The
  -- amortization math itself is not recomputed here — see the header
  -- comment on why that logic lives in the frontend.
  select count(*), coalesce(sum(principal_due), 0)
    into v_schedule_count, v_schedule_principal_sum
  from jsonb_to_recordset(p_schedule)
    as x(installment_number int, due_date date, principal_due numeric, interest_due numeric, amount_due numeric);

  if v_schedule_count = 0 then
    raise exception 'Repayment schedule must include at least one installment' using errcode = '22023';
  end if;

  if abs(v_schedule_principal_sum - v_principal) > 0.05 then
    raise exception 'Schedule principal total (%) does not match the approved loan principal (%)',
      v_schedule_principal_sum, v_principal
      using errcode = '22023';
  end if;

  insert into public.transactions (
    sacco_id, account_id, type, amount, reference, source, loan_id, initiated_by
  ) values (
    v_sacco_id, p_account_id, 'loan_disbursement', v_principal, 'Loan disbursement', 'system', p_loan_id, auth.uid()
  )
  returning id, balance_after into v_transaction_id, v_balance_after;

  insert into public.loan_repayment_schedule (
    sacco_id, loan_id, installment_number, due_date, principal_due, interest_due, amount_due
  )
  select v_sacco_id, p_loan_id, x.installment_number, x.due_date, x.principal_due, x.interest_due, x.amount_due
  from jsonb_to_recordset(p_schedule)
    as x(installment_number int, due_date date, principal_due numeric, interest_due numeric, amount_due numeric);

  update public.loans
    set status = 'active',
        disbursed_at = now(),
        disbursement_transaction_id = v_transaction_id,
        disbursement_account_id = p_account_id
  where id = p_loan_id;

  return jsonb_build_object(
    'id', p_loan_id,
    'status', 'active',
    'transaction_id', v_transaction_id,
    'account_id', p_account_id,
    'balance_after', v_balance_after,
    'installments', v_schedule_count
  );
end;
$$;

comment on function public.disburse_loan(uuid, uuid, jsonb) is
  'Disburses an approved loan into one of the member''s own active savings accounts and persists the repayment schedule the caller computed. p_schedule: jsonb array of {installment_number, due_date, principal_due, interest_due, amount_due}. Restricted to is_sacco_officer.';

grant execute on function public.disburse_loan(uuid, uuid, jsonb) to authenticated;

-- ---------- record_loan_repayment ----------
create or replace function public.record_loan_repayment(
  p_loan_id uuid,
  p_account_id uuid,
  p_amount numeric,
  p_source text default 'cash'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sacco_id uuid;
  v_member_id uuid;
  v_status text;
  v_account_member_id uuid;
  v_account_sacco_id uuid;
  v_account_status text;
  v_outstanding numeric;
  v_deposit_transaction_id uuid;
  v_repayment_transaction_id uuid;
  v_remaining numeric;
  v_applied numeric;
  v_row_outstanding numeric;
  r record;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero' using errcode = '22023';
  end if;

  if p_source not in ('cash', 'bank') then
    raise exception 'Repayments can only be recorded as cash or bank (got "%"). M-Pesa repayments are posted by the payment integration.', p_source
      using errcode = '22023';
  end if;

  select sacco_id, member_id, status into v_sacco_id, v_member_id, v_status
  from public.loans
  where id = p_loan_id
  for update;

  if v_sacco_id is null then
    raise exception 'Loan not found' using errcode = 'P0002';
  end if;

  -- Repayment collection is a routine teller task, same authorization
  -- level as record_manual_transaction — unlike review/disbursement,
  -- which are restricted to is_sacco_officer.
  if not public.is_sacco_staff(v_sacco_id) then
    raise exception 'Not authorized to record repayments for this Sacco' using errcode = '42501';
  end if;

  if v_status <> 'active' then
    raise exception 'Loan is % — repayments can only be recorded against an active loan', v_status
      using errcode = '22023';
  end if;

  select member_id, sacco_id, status
    into v_account_member_id, v_account_sacco_id, v_account_status
  from public.savings_accounts
  where id = p_account_id
  for update;

  if v_account_sacco_id is null then
    raise exception 'Savings account not found' using errcode = 'P0002';
  end if;

  if v_account_member_id <> v_member_id or v_account_sacco_id <> v_sacco_id then
    raise exception 'Account does not belong to this loan''s member' using errcode = '22023';
  end if;

  if v_account_status <> 'active' then
    raise exception 'Cannot post a repayment against a % account', v_account_status using errcode = '22023';
  end if;

  select coalesce(sum(amount_due - amount_paid), 0) into v_outstanding
  from public.loan_repayment_schedule
  where loan_id = p_loan_id and status <> 'paid';

  if v_outstanding <= 0 then
    raise exception 'This loan has no outstanding balance' using errcode = '22023';
  end if;

  if p_amount > v_outstanding + 0.05 then
    raise exception 'Amount (%) exceeds the outstanding loan balance (%)', p_amount, v_outstanding
      using errcode = '22023';
  end if;

  -- Post as a paired deposit + loan_repayment, both against the same
  -- account, rather than a lone debit. This is the intentional
  -- double-entry move for Phase 7: fn_transactions_apply's
  -- insufficient-balance guard applies to every debit alike, and a
  -- member walking in with fresh cash to repay a loan has no
  -- obligation to already be holding that amount in savings. Net
  -- effect on the account balance is zero either way; only the loan
  -- schedule actually moves. Every shilling that came in is still
  -- visible in the ledger as its own deposit entry.
  insert into public.transactions (
    sacco_id, account_id, type, amount, reference, source, loan_id, initiated_by
  ) values (
    v_sacco_id, p_account_id, 'deposit', p_amount, 'Loan repayment received', p_source, p_loan_id, auth.uid()
  )
  returning id into v_deposit_transaction_id;

  insert into public.transactions (
    sacco_id, account_id, type, amount, reference, source, loan_id, initiated_by
  ) values (
    v_sacco_id, p_account_id, 'loan_repayment', p_amount, 'Loan repayment applied', 'system', p_loan_id, auth.uid()
  )
  returning id into v_repayment_transaction_id;

  v_remaining := p_amount;

  for r in
    select id, amount_due, amount_paid
    from public.loan_repayment_schedule
    where loan_id = p_loan_id and status <> 'paid'
    order by installment_number
    for update
  loop
    exit when v_remaining <= 0;

    v_row_outstanding := r.amount_due - r.amount_paid;
    if v_row_outstanding <= 0 then
      continue;
    end if;

    v_applied := least(v_remaining, v_row_outstanding);

    update public.loan_repayment_schedule
      set amount_paid = amount_paid + v_applied,
          status = case when amount_paid + v_applied >= amount_due then 'paid' else status end
    where id = r.id;

    insert into public.loan_repayment_allocations (
      sacco_id, loan_id, schedule_id, transaction_id, amount_applied
    ) values (
      v_sacco_id, p_loan_id, r.id, v_repayment_transaction_id, v_applied
    );

    v_remaining := v_remaining - v_applied;
  end loop;

  select coalesce(sum(amount_due - amount_paid), 0) into v_outstanding
  from public.loan_repayment_schedule
  where loan_id = p_loan_id and status <> 'paid';

  if v_outstanding <= 0.005 then
    update public.loans set status = 'completed' where id = p_loan_id;
  end if;

  return jsonb_build_object(
    'loan_id', p_loan_id,
    'amount', p_amount,
    'deposit_transaction_id', v_deposit_transaction_id,
    'repayment_transaction_id', v_repayment_transaction_id,
    'remaining_outstanding', v_outstanding,
    'loan_status', case when v_outstanding <= 0.005 then 'completed' else 'active' end
  );
end;
$$;

comment on function public.record_loan_repayment(uuid, uuid, numeric, text) is
  'Records a cash/bank loan repayment as a paired deposit + loan_repayment ledger entry (see body comment for why), allocates it across unpaid installments oldest-first, and marks the loan completed once nothing is outstanding. due/overdue/upcoming status transitions on untouched installments are not recalculated here — that needs a scheduled job comparing due_date to today, which is out of scope for this phase.';

grant execute on function public.record_loan_repayment(uuid, uuid, numeric, text) to authenticated;
