-- ============================================================
-- 20260722000009_rls_policies.sql
-- Enable RLS + policies. Pattern per table: super_admin full
-- access, sacco_staff scoped to their sacco_id, member scoped to
-- their own records. mpesa_transactions/sms_logs are written by
-- Edge Functions using the service role (which bypasses RLS), so
-- client-facing policies there are read-only.
-- ============================================================

-- ---------- saccos ----------
alter table public.saccos enable row level security;

drop policy if exists saccos_super_admin_all on public.saccos;
create policy saccos_super_admin_all on public.saccos
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists saccos_staff_select on public.saccos;
create policy saccos_staff_select on public.saccos
  for select using (public.is_sacco_staff(id));

drop policy if exists saccos_member_select on public.saccos;
create policy saccos_member_select on public.saccos
  for select using (
    exists (select 1 from public.members m where m.sacco_id = saccos.id and m.user_id = auth.uid())
  );

-- ---------- super_admins ----------
alter table public.super_admins enable row level security;

drop policy if exists super_admins_self_only on public.super_admins;
create policy super_admins_self_only on public.super_admins
  for all using (public.is_super_admin()) with check (public.is_super_admin());

-- ---------- sacco_staff ----------
alter table public.sacco_staff enable row level security;

drop policy if exists sacco_staff_super_admin_all on public.sacco_staff;
create policy sacco_staff_super_admin_all on public.sacco_staff
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists sacco_staff_select on public.sacco_staff;
create policy sacco_staff_select on public.sacco_staff
  for select using (public.is_sacco_staff(sacco_id));

drop policy if exists sacco_staff_admin_manage on public.sacco_staff;
create policy sacco_staff_admin_manage on public.sacco_staff
  for all
  using (exists (
    select 1 from public.sacco_staff s
    where s.sacco_id = sacco_staff.sacco_id and s.user_id = auth.uid() and s.role = 'sacco_admin'
  ))
  with check (exists (
    select 1 from public.sacco_staff s
    where s.sacco_id = sacco_staff.sacco_id and s.user_id = auth.uid() and s.role = 'sacco_admin'
  ));

-- ---------- members ----------
alter table public.members enable row level security;

drop policy if exists members_super_admin_all on public.members;
create policy members_super_admin_all on public.members
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists members_staff_all on public.members;
create policy members_staff_all on public.members
  for all using (public.is_sacco_staff(sacco_id)) with check (public.is_sacco_staff(sacco_id));

drop policy if exists members_self_select on public.members;
create policy members_self_select on public.members
  for select using (user_id = auth.uid());

-- ---------- savings_accounts ----------
alter table public.savings_accounts enable row level security;

drop policy if exists savings_accounts_super_admin_all on public.savings_accounts;
create policy savings_accounts_super_admin_all on public.savings_accounts
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists savings_accounts_staff_all on public.savings_accounts;
create policy savings_accounts_staff_all on public.savings_accounts
  for all using (public.is_sacco_staff(sacco_id)) with check (public.is_sacco_staff(sacco_id));

drop policy if exists savings_accounts_self_select on public.savings_accounts;
create policy savings_accounts_self_select on public.savings_accounts
  for select using (member_id = public.member_id_for_current_user());

-- ---------- transactions ----------
alter table public.transactions enable row level security;

drop policy if exists transactions_super_admin_all on public.transactions;
create policy transactions_super_admin_all on public.transactions
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists transactions_staff_select on public.transactions;
create policy transactions_staff_select on public.transactions
  for select using (public.is_sacco_staff(sacco_id));

drop policy if exists transactions_staff_insert on public.transactions;
create policy transactions_staff_insert on public.transactions
  for insert with check (public.is_sacco_staff(sacco_id));
-- Note: UPDATE/DELETE are blocked at the trigger level (fn_block_ledger_mutation),
-- so no update/delete policy exists here by design.

drop policy if exists transactions_self_select on public.transactions;
create policy transactions_self_select on public.transactions
  for select using (
    exists (
      select 1 from public.savings_accounts sa
      where sa.id = transactions.account_id
        and sa.member_id = public.member_id_for_current_user()
    )
  );

-- ---------- loan_products ----------
alter table public.loan_products enable row level security;

drop policy if exists loan_products_super_admin_all on public.loan_products;
create policy loan_products_super_admin_all on public.loan_products
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists loan_products_staff_all on public.loan_products;
create policy loan_products_staff_all on public.loan_products
  for all using (public.is_sacco_staff(sacco_id)) with check (public.is_sacco_officer(sacco_id));

drop policy if exists loan_products_member_select on public.loan_products;
create policy loan_products_member_select on public.loan_products
  for select using (
    status = 'active'
    and exists (select 1 from public.members m where m.sacco_id = loan_products.sacco_id and m.user_id = auth.uid())
  );

-- ---------- loans ----------
alter table public.loans enable row level security;

drop policy if exists loans_super_admin_all on public.loans;
create policy loans_super_admin_all on public.loans
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists loans_staff_select on public.loans;
create policy loans_staff_select on public.loans
  for select using (public.is_sacco_staff(sacco_id));

drop policy if exists loans_officer_manage on public.loans;
create policy loans_officer_manage on public.loans
  for update using (public.is_sacco_officer(sacco_id)) with check (public.is_sacco_officer(sacco_id));

drop policy if exists loans_self_select on public.loans;
create policy loans_self_select on public.loans
  for select using (public.is_own_member_record(member_id));

drop policy if exists loans_self_request on public.loans;
create policy loans_self_request on public.loans
  for insert with check (
    public.is_own_member_record(member_id) and status = 'pending'
  );

-- ---------- loan_guarantors ----------
alter table public.loan_guarantors enable row level security;

drop policy if exists loan_guarantors_super_admin_all on public.loan_guarantors;
create policy loan_guarantors_super_admin_all on public.loan_guarantors
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists loan_guarantors_staff_select on public.loan_guarantors;
create policy loan_guarantors_staff_select on public.loan_guarantors
  for select using (public.is_sacco_staff(sacco_id));

drop policy if exists loan_guarantors_staff_manage on public.loan_guarantors;
create policy loan_guarantors_staff_manage on public.loan_guarantors
  for insert with check (public.is_sacco_staff(sacco_id));

drop policy if exists loan_guarantors_self_select on public.loan_guarantors;
create policy loan_guarantors_self_select on public.loan_guarantors
  for select using (public.is_own_member_record(guarantor_member_id));

drop policy if exists loan_guarantors_self_respond on public.loan_guarantors;
create policy loan_guarantors_self_respond on public.loan_guarantors
  for update
  using (public.is_own_member_record(guarantor_member_id))
  with check (public.is_own_member_record(guarantor_member_id));

-- ---------- loan_repayment_schedule ----------
alter table public.loan_repayment_schedule enable row level security;

drop policy if exists repayment_schedule_super_admin_all on public.loan_repayment_schedule;
create policy repayment_schedule_super_admin_all on public.loan_repayment_schedule
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists repayment_schedule_staff_all on public.loan_repayment_schedule;
create policy repayment_schedule_staff_all on public.loan_repayment_schedule
  for all using (public.is_sacco_staff(sacco_id)) with check (public.is_sacco_officer(sacco_id));

drop policy if exists repayment_schedule_self_select on public.loan_repayment_schedule;
create policy repayment_schedule_self_select on public.loan_repayment_schedule
  for select using (
    exists (
      select 1 from public.loans l
      where l.id = loan_repayment_schedule.loan_id
        and public.is_own_member_record(l.member_id)
    )
  );

-- ---------- mpesa_transactions (read-only for clients; writes via service role) ----------
alter table public.mpesa_transactions enable row level security;

drop policy if exists mpesa_transactions_super_admin_all on public.mpesa_transactions;
create policy mpesa_transactions_super_admin_all on public.mpesa_transactions
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists mpesa_transactions_staff_select on public.mpesa_transactions;
create policy mpesa_transactions_staff_select on public.mpesa_transactions
  for select using (sacco_id is not null and public.is_sacco_staff(sacco_id));

-- ---------- sms_logs (read-only for clients; writes via service role) ----------
alter table public.sms_logs enable row level security;

drop policy if exists sms_logs_super_admin_all on public.sms_logs;
create policy sms_logs_super_admin_all on public.sms_logs
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists sms_logs_staff_select on public.sms_logs;
create policy sms_logs_staff_select on public.sms_logs
  for select using (public.is_sacco_staff(sacco_id));

-- ---------- sacco_billing_usage ----------
alter table public.sacco_billing_usage enable row level security;

drop policy if exists billing_usage_super_admin_all on public.sacco_billing_usage;
create policy billing_usage_super_admin_all on public.sacco_billing_usage
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists billing_usage_admin_select on public.sacco_billing_usage;
create policy billing_usage_admin_select on public.sacco_billing_usage
  for select using (
    exists (
      select 1 from public.sacco_staff s
      where s.sacco_id = sacco_billing_usage.sacco_id
        and s.user_id = auth.uid()
        and s.role = 'sacco_admin'
    )
  );
