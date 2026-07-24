-- ============================================================
-- seed.sql
-- Local/test data only. Run via `supabase db reset` (which runs
-- migrations then this file) or directly with psql against a
-- local dev database. DO NOT run against a hosted/production
-- Supabase project — it inserts directly into auth.users, which
-- bypasses GoTrue's normal signup flow and is only safe locally.
--
-- All test users share the password: password123
--
-- Data set:
--   - 1 platform super admin
--   - Sacco A "Nakuru Farmers Sacco" (nakuru-sacco): full staff
--     roster, 5 members (2 with portal logins), transactions,
--     two loan products, a pending loan and an active loan with
--     a guarantor + reducing-balance repayment schedule, plus
--     M-Pesa and SMS log samples.
--   - Sacco B "Eldoret Traders Sacco" (eldoret-sacco): a smaller
--     second tenant, used specifically to sanity-check that RLS
--     keeps Sacco A and Sacco B fully isolated from each other.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- Clean slate (safe to re-run). Scoped to known test subdomains
-- and emails so this never touches unrelated data.
--
-- Deleting a Sacco cascades into public.transactions, which is
-- guarded as an append-only ledger (see migration 5). That guard
-- is correct for the running application but would break this
-- re-runnable cleanup step, so it's disabled for this block only.
-- ------------------------------------------------------------
alter table public.transactions disable trigger trg_transactions_block_delete;
alter table public.transactions disable trigger trg_transactions_block_update;

delete from public.saccos where subdomain in ('nakuru-sacco', 'eldoret-sacco');
delete from auth.users where email like '%@seed.test';
-- Unmatched mpesa_transactions rows are sacco_id=null by design (real callbacks can
-- arrive before reconciliation knows the tenant), so the cascade above won't catch them.
delete from public.mpesa_transactions where mpesa_receipt like 'SEED-%';

alter table public.transactions enable trigger trg_transactions_block_delete;
alter table public.transactions enable trigger trg_transactions_block_update;

-- ------------------------------------------------------------
-- Helper: a reusable snippet is not possible in plain SQL, so
-- each auth.users insert repeats the same shape. encrypted_password
-- uses bcrypt via pgcrypto's crypt(), matching what GoTrue expects.
-- ------------------------------------------------------------

-- ============================================================
-- 1. Platform super admin
-- ============================================================
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values (
  '00000000-0000-0000-0000-000000000000',
  'a0000000-0000-0000-0000-000000000001',
  'authenticated', 'authenticated',
  'super.admin@seed.test',
  crypt('password123', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Platform Super Admin"}',
  now(), now()
);

insert into auth.identities (user_id, identity_data, provider, provider_id, created_at, updated_at)
values (
  'a0000000-0000-0000-0000-000000000001',
  '{"sub":"a0000000-0000-0000-0000-000000000001","email":"super.admin@seed.test"}',
  'email', 'a0000000-0000-0000-0000-000000000001', now(), now()
);

insert into public.super_admins (user_id) values
  ('a0000000-0000-0000-0000-000000000001');

-- ============================================================
-- 2. Sacco A: Nakuru Farmers Sacco
-- ============================================================
insert into public.saccos (id, name, registration_number, subdomain, status, billing_tier, guarantor_liability_policy)
values (
  'b0000000-0000-0000-0000-00000000000a',
  'Nakuru Farmers Sacco',
  'SASRA/NF/2019/0042',
  'nakuru-sacco',
  'active',
  'growth',
  'joint'
);

-- ---------- Staff (one auth user per role) ----------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000a001',
   'authenticated', 'authenticated', 'admin.nakuru@seed.test', crypt('password123', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Grace Wanjiru"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000a002',
   'authenticated', 'authenticated', 'treasurer.nakuru@seed.test', crypt('password123', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Peter Kamau"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000a003',
   'authenticated', 'authenticated', 'loanofficer.nakuru@seed.test', crypt('password123', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Susan Achieng"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000a004',
   'authenticated', 'authenticated', 'teller.nakuru@seed.test', crypt('password123', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}', '{"full_name":"John Mwangi"}', now(), now());

insert into auth.identities (user_id, identity_data, provider, provider_id, created_at, updated_at)
select id, jsonb_build_object('sub', id::text, 'email', email), 'email', id::text, now(), now()
from auth.users
where email in ('admin.nakuru@seed.test','treasurer.nakuru@seed.test','loanofficer.nakuru@seed.test','teller.nakuru@seed.test');

insert into public.sacco_staff (sacco_id, user_id, role) values
  ('b0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000a001', 'sacco_admin'),
  ('b0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000a002', 'treasurer'),
  ('b0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000a003', 'loan_officer'),
  ('b0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000a004', 'teller');

-- ---------- Members ----------
-- Two get portal login (auth user + members.user_id link); three are staff-managed only.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000a001',
   'authenticated', 'authenticated', 'jane.member@seed.test', crypt('password123', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Jane Njeri"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000a002',
   'authenticated', 'authenticated', 'david.member@seed.test', crypt('password123', gen_salt('bf')),
   now(), '{"provider":"email","providers":["email"]}', '{"full_name":"David Otieno"}', now(), now());

insert into auth.identities (user_id, identity_data, provider, provider_id, created_at, updated_at)
select id, jsonb_build_object('sub', id::text, 'email', email), 'email', id::text, now(), now()
from auth.users
where email in ('jane.member@seed.test','david.member@seed.test');

insert into public.members (id, sacco_id, user_id, member_number, full_name, id_number, phone_number, next_of_kin_name, next_of_kin_phone, status) values
  ('e0000000-0000-0000-0000-00000000a001', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000a001', 'NFS/0001', 'Jane Njeri',   'ID10011001', '0711000001', 'Mary Njeri',   '0711000101', 'active'),
  ('e0000000-0000-0000-0000-00000000a002', 'b0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000a002', 'NFS/0002', 'David Otieno', 'ID10011002', '0711000002', 'Paul Otieno',  '0711000102', 'active'),
  ('e0000000-0000-0000-0000-00000000a003', 'b0000000-0000-0000-0000-00000000000a', null,                                   'NFS/0003', 'Faith Wambui', 'ID10011003', '0711000003', 'Ann Wambui',   '0711000103', 'active'),
  ('e0000000-0000-0000-0000-00000000a004', 'b0000000-0000-0000-0000-00000000000a', null,                                   'NFS/0004', 'Samuel Kiptoo','ID10011004', '0711000004', 'Ruth Kiptoo',  '0711000104', 'active'),
  ('e0000000-0000-0000-0000-00000000a005', 'b0000000-0000-0000-0000-00000000000a', null,                                   'NFS/0005', 'Alice Chebet', 'ID10011005', '0711000005', 'Moses Chebet', '0711000105', 'dormant');

-- ---------- Savings accounts (regular + shares per member) ----------
insert into public.savings_accounts (id, sacco_id, member_id, account_type) values
  ('f0000000-0000-0000-0000-00000000a011', 'b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a001', 'regular'),
  ('f0000000-0000-0000-0000-00000000a012', 'b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a001', 'shares'),
  ('f0000000-0000-0000-0000-00000000a021', 'b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a002', 'regular'),
  ('f0000000-0000-0000-0000-00000000a022', 'b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a002', 'shares'),
  ('f0000000-0000-0000-0000-00000000a031', 'b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a003', 'regular'),
  ('f0000000-0000-0000-0000-00000000a041', 'b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a004', 'regular'),
  ('f0000000-0000-0000-0000-00000000a051', 'b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a005', 'regular');

-- ---------- Transactions (drives the balance trigger — do not seed .balance directly) ----------
insert into public.transactions (sacco_id, account_id, type, amount, reference, source, initiated_by) values
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a011', 'deposit', 15000, 'SEED-MPESA-001', 'mpesa', 'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a011', 'deposit', 5000,  'SEED-CASH-001',  'cash',  'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a011', 'withdrawal', 2000, 'SEED-CASH-002', 'cash',  'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a012', 'deposit', 3000,  'SEED-CASH-003',  'cash',  'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a021', 'deposit', 40000, 'SEED-MPESA-002', 'mpesa', 'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a022', 'deposit', 8000,  'SEED-CASH-004',  'cash',  'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a031', 'deposit', 6000,  'SEED-MPESA-003', 'mpesa', 'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a041', 'deposit', 12000, 'SEED-CASH-005',  'cash',  'c0000000-0000-0000-0000-00000000a004'),
  ('b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a051', 'deposit', 1500,  'SEED-CASH-006',  'cash',  'c0000000-0000-0000-0000-00000000a004');

-- ---------- Loan products ----------
insert into public.loan_products (id, sacco_id, name, interest_rate, max_multiplier, max_term_months) values
  ('10000000-0000-0000-0000-00000000a001', 'b0000000-0000-0000-0000-00000000000a', 'Emergency Loan',   14.0, 2.0, 6),
  ('10000000-0000-0000-0000-00000000a002', 'b0000000-0000-0000-0000-00000000000a', 'Development Loan', 12.0, 3.0, 24);

-- ---------- Loans: one pending request, one active with a disbursement + schedule ----------
insert into public.loans (id, sacco_id, member_id, loan_product_id, principal, interest_rate, term_months, status)
values (
  '20000000-0000-0000-0000-00000000a001', 'b0000000-0000-0000-0000-00000000000a',
  'e0000000-0000-0000-0000-00000000a001', '10000000-0000-0000-0000-00000000a001',
  20000, 14.0, 6, 'pending'
);

insert into public.loans (id, sacco_id, member_id, loan_product_id, principal, interest_rate, term_months, status, disbursed_at)
values (
  '20000000-0000-0000-0000-00000000a002', 'b0000000-0000-0000-0000-00000000000a',
  'e0000000-0000-0000-0000-00000000a002', '10000000-0000-0000-0000-00000000a002',
  60000, 12.0, 12, 'active', now() - interval '30 days'
);

-- Disbursement transaction for the active loan, then link it back on the loan row.
insert into public.transactions (id, sacco_id, account_id, type, amount, reference, source, initiated_by)
values (
  '30000000-0000-0000-0000-00000000a001', 'b0000000-0000-0000-0000-00000000000a',
  'f0000000-0000-0000-0000-00000000a021', 'loan_disbursement', 60000, 'LOAN-20000000...a002',
  'system', 'c0000000-0000-0000-0000-00000000a003'
);

update public.loans
set disbursement_transaction_id = '30000000-0000-0000-0000-00000000a001'
where id = '20000000-0000-0000-0000-00000000a002';

-- Guarantor for the active loan
insert into public.loan_guarantors (sacco_id, loan_id, guarantor_member_id, amount_guaranteed, status)
values (
  'b0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000a002',
  'e0000000-0000-0000-0000-00000000a003', 20000, 'accepted'
);

-- Reducing-balance repayment schedule, first two installments: one paid, one overdue.
-- (Amortization math simplified for seed purposes — real schedule is generated by app logic.)
insert into public.loan_repayment_schedule (sacco_id, loan_id, installment_number, due_date, principal_due, interest_due, amount_due, amount_paid, status) values
  ('b0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000a002', 1, current_date - interval '15 days', 4600, 600, 5200, 5200, 'paid'),
  ('b0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000a002', 2, current_date - interval '5 days',  4646, 554, 5200, 0,    'overdue'),
  ('b0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000a002', 3, current_date + interval '25 days',4692, 508, 5200, 0,    'upcoming');

-- Repayment transaction matching installment 1 (feeds the ledger + balance trigger)
insert into public.transactions (sacco_id, account_id, type, amount, reference, source, initiated_by)
values (
  'b0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-00000000a021',
  'loan_repayment', 5200, 'LOAN-REPAY-INST-1', 'mpesa', null
);

-- ---------- M-Pesa staging: one matched, one still unreconciled ----------
insert into public.mpesa_transactions (sacco_id, member_id, mpesa_receipt, amount, phone_number, raw_callback, status) values
  ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a001', 'SEED-MPESA-001', 15000, '0711000001',
   '{"TransID":"SEED-MPESA-001","TransAmount":"15000","MSISDN":"0711000001"}', 'matched');

insert into public.mpesa_transactions (sacco_id, member_id, mpesa_receipt, amount, phone_number, raw_callback, status) values
  (null, null, 'SEED-MPESA-UNMATCHED-001', 2500, '0722999999',
   '{"TransID":"SEED-MPESA-UNMATCHED-001","TransAmount":"2500","MSISDN":"0722999999"}', 'received');

-- ---------- SMS logs ----------
insert into public.sms_logs (sacco_id, member_id, message, trigger_type, status) values
  ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a001',
   'Dear Jane, your deposit of KES 15,000 has been received. New balance: KES 18,000.', 'deposit', 'sent'),
  ('b0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000a002',
   'Dear David, your loan installment of KES 5,200 is overdue. Please pay promptly to avoid penalties.', 'loan_overdue', 'sent');

-- ============================================================
-- 3. Sacco B: Eldoret Traders Sacco (isolation test fixture)
-- ============================================================
insert into public.saccos (id, name, registration_number, subdomain, status, billing_tier)
values (
  'b0000000-0000-0000-0000-00000000000b',
  'Eldoret Traders Sacco',
  'SASRA/ET/2021/0117',
  'eldoret-sacco',
  'trial',
  'starter'
);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '00000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-00000000b001',
  'authenticated', 'authenticated', 'admin.eldoret@seed.test', crypt('password123', gen_salt('bf')),
  now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Brian Kiprop"}', now(), now()
);

insert into auth.identities (user_id, identity_data, provider, provider_id, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-00000000b001',
  jsonb_build_object('sub', 'c0000000-0000-0000-0000-00000000b001', 'email', 'admin.eldoret@seed.test'),
  'email', 'c0000000-0000-0000-0000-00000000b001', now(), now()
);

insert into public.sacco_staff (sacco_id, user_id, role) values
  ('b0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000b001', 'sacco_admin');

insert into public.members (id, sacco_id, member_number, full_name, id_number, phone_number, status) values
  ('e0000000-0000-0000-0000-00000000b001', 'b0000000-0000-0000-0000-00000000000b', 'ETS/0001', 'Caroline Jepkosgei', 'ID20022001', '0733000001', 'active'),
  ('e0000000-0000-0000-0000-00000000b002', 'b0000000-0000-0000-0000-00000000000b', 'ETS/0002', 'Kevin Barasa',       'ID20022002', '0733000002', 'active');

insert into public.savings_accounts (id, sacco_id, member_id, account_type) values
  ('f0000000-0000-0000-0000-00000000b001', 'b0000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-00000000b001', 'regular'),
  ('f0000000-0000-0000-0000-00000000b002', 'b0000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-00000000b002', 'regular');

insert into public.transactions (sacco_id, account_id, type, amount, reference, source, initiated_by) values
  ('b0000000-0000-0000-0000-00000000000b', 'f0000000-0000-0000-0000-00000000b001', 'deposit', 9000, 'SEED-ETS-001', 'cash', 'c0000000-0000-0000-0000-00000000b001'),
  ('b0000000-0000-0000-0000-00000000000b', 'f0000000-0000-0000-0000-00000000b002', 'deposit', 4500, 'SEED-ETS-002', 'cash', 'c0000000-0000-0000-0000-00000000b001');

commit;

-- ============================================================
-- Quick reference after seeding (all passwords: password123)
-- ============================================================
-- super.admin@seed.test        -> platform super admin
-- admin.nakuru@seed.test       -> Nakuru Farmers Sacco, sacco_admin
-- treasurer.nakuru@seed.test   -> Nakuru Farmers Sacco, treasurer
-- loanofficer.nakuru@seed.test -> Nakuru Farmers Sacco, loan_officer
-- teller.nakuru@seed.test      -> Nakuru Farmers Sacco, teller
-- jane.member@seed.test        -> Nakuru member with portal login, balance KES 18,000 (regular) + 3,000 (shares)
-- david.member@seed.test       -> Nakuru member with portal login, has an active loan (KES 60,000, one overdue installment)
-- admin.eldoret@seed.test      -> Eldoret Traders Sacco, sacco_admin (use to verify cross-tenant isolation from Nakuru)
