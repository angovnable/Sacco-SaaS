# Sacco Management SaaS

Multi-tenant SaaS for Kenyan Saccos. See `supabase/` for the schema/RLS
foundation (Phase 1) and `web/` for the Phase 2 build: **Auth + role
hierarchy**.

## Project structure

```
sacco-saas/
├── supabase/
│   ├── config.toml              # local Supabase CLI config
│   ├── migrations/               # Phase 1 schema/RLS + Phase 2 auth-context RPC
│   │   ├── 20260722000001_extensions_and_helpers.sql
│   │   ├── 20260722000002_platform_tenancy.sql
│   │   ├── 20260722000003_members.sql
│   │   ├── 20260722000004_savings_accounts.sql
│   │   ├── 20260722000005_transactions_ledger.sql
│   │   ├── 20260722000006_loans.sql
│   │   ├── 20260722000007_integrations.sql
│   │   ├── 20260722000008_rls_helper_functions.sql
│   │   ├── 20260722000009_rls_policies.sql
│   │   ├── 20260722000010_auth_role_context.sql   ← Phase 2
│   │   ├── 20260722000011_members_and_accounts_crud.sql  ← Phase 3
│   │   ├── 20260722000012_manual_transactions.sql  ← Phase 4
│   │   ├── 20260722000013_sms_notifications.sql  ← Phase 5
│   │   ├── 20260722000014_mpesa_stk_push.sql  ← Phase 6
│   │   └── 20260722000015_loan_lifecycle.sql  ← NEW (Phase 7)
│   ├── functions/
│   │   ├── send-transaction-sms/  ← Phase 5: Africa's Talking SMS on deposit/withdrawal
│   │   │   ├── index.ts
│   │   │   └── .env.example
│   │   ├── mpesa-stk-dispatch/  ← Phase 6: calls Daraja to send the STK push
│   │   │   ├── index.ts
│   │   │   └── .env.example
│   │   └── mpesa-stk-callback/  ← Phase 6: public Daraja callback + reconciliation
│   │       ├── index.ts
│   │       └── .env.example
│   └── seed.sql                  # test tenants, staff, members (password: password123)
└── web/                           # React + TypeScript + Vite frontend
    └── src/
        ├── lib/                   # supabase client, query client, permissions, cn(), format()
        ├── features/
        │   ├── auth/              # session state, role resolution, login form, guards
        │   ├── members/           # member + savings account API, types, TanStack Query hooks
        │   ├── transactions/      # manual deposit/withdrawal API, types, hooks, form + history UI
        │   ├── sms/               # Phase 5: read-only sms_logs API, hook, notification list UI
        │   ├── payments/          # Phase 6: STK push API/hooks (with status polling), push form
        │   └── loans/             # NEW (Phase 7): amortization.ts (pure fn), request/review/
        │                          #   disburse/repay API+hooks, RequestLoanForm, LoanReviewCard,
        │                          #   LoanDisbursementCard, LoanRepaymentCard
        ├── components/
        │   ├── ui/                # Button, Input, Label, Card, Select, Badge
        │   └── layout/            # AppShell, RoleNav
        └── routes/                # TanStack Router route tree + pages/dashboards
            ├── members/           # Members list, new member form, member detail
            ├── transactions/      # Sacco-wide transaction register (search + record + feed)
            ├── payments/          # Phase 6: M-Pesa STK push page (search + push + activity feed)
            └── loans/             # NEW (Phase 7): request/pending/approved/active/history tabs
```


## What Phase 2 delivers

**Database**
- `get_my_context()` RPC (migration `...000010`): one call after login
  resolves whether the user is a platform `super_admin`, Sacco staff
  (`sacco_admin` / `treasurer` / `loan_officer` / `teller`), a `member`,
  or some combination — without needing custom JWT claims. It only
  ever reflects rows the caller already owns, so it can't leak data
  RLS wouldn't already allow.
- `sacco_staff_audit_log` table + trigger: every staff role/status
  change (promotion, suspension, reactivation) is written to an
  append-only audit trail automatically — no client code can bypass it.

**Frontend**
- Supabase email/password auth wired through a Zustand store
  (`features/auth/store.ts`), which is also readable outside React
  (`useAuthStore.getState()`) so router guards can check it synchronously.
- `lib/permissions.ts` — the role hierarchy (`super_admin` > `sacco_admin`
  > `treasurer`/`loan_officer` > `teller` > `member`), matching the dev
  document's diagram and the DB's `is_sacco_officer()` split.
- TanStack Router route tree with a `beforeLoad` guard per dashboard
  route: unauthenticated users are sent to `/login`, authenticated
  users without the right role are sent to `/unauthorized`, and each
  role sees the roles "above" it too (e.g. a `sacco_admin` can open the
  teller dashboard), mirroring the RLS staff/officer helper functions.
- A `RoleGuard` component for in-page defense-in-depth (handles the
  edge case where a role is revoked while a page is already open).
- Placeholder dashboards per role (`/super-admin`, `/sacco-admin`,
  `/treasurer`, `/loan-officer`, `/teller`, `/member`) — intentionally
  empty of business features; those come in the next build phases
  (member CRUD, ledger, loans, etc.) per the suggested build order.

## What Phase 3 delivers

**Database** (migration `...000011`)
- `generate_member_number(sacco_id)` — race-safe, Sacco-scoped member
  number generation (e.g. `NAK-000123`), serialized with an advisory
  lock so two concurrent signups never collide.
- `create_member(...)` RPC — creates a member and (by default) its
  opening `shares` savings account in one transaction, so a failure
  can never leave a member with no account or an orphaned account.
  Re-checks `is_sacco_staff()` itself even though it's `SECURITY
  DEFINER`.
- `create_savings_account(member_id, account_type)` RPC — opens an
  additional account (regular / fixed deposit / target) for an
  existing member, resolving `sacco_id` server-side.
- A partial unique index preventing a member from ending up with two
  `shares`/`regular`/`fixed_deposit` accounts by accident, while still
  allowing multiple `target` (goal-savings) accounts.
- Plain reads/updates (listing members, editing details, changing
  member status) go through the existing RLS policies from migration
  9 via the ordinary Supabase client — no new RPC needed for those.

**Frontend**
- `features/members/` — types, API wrapper, and TanStack Query hooks
  (`useMembers`, `useMember`, `useCreateMember`, `useUpdateMember`,
  `useUpdateMemberStatus`, `useCreateSavingsAccount`).
- `/members` — searchable, status-filterable member list, scoped to
  the signed-in staff member's Sacco.
- `/members/new` — add-member form with an "open a shares account
  immediately" toggle.
- `/members/$memberId` — view/edit member details, change status
  (active / dormant / exited), and view + open savings accounts.
- Accessible to any active Sacco staff role (`sacco_admin`,
  `treasurer`, `loan_officer`, `teller`), matching the underlying RLS
  policies, which aren't officer-restricted for members/accounts.

## What Phase 4 delivers

**Database** (migration `...000012`)
- The append-only ledger, `fn_transactions_apply()` balance trigger,
  and `transactions_staff_insert` RLS policy already existed from
  Phase 1 (migration 5) — any active Sacco staff member could already
  `insert` into `transactions` directly and have the trigger derive
  `balance_after`. A raw insert just didn't stop a few things a real
  Sacco needs stopped:
- `record_manual_transaction(account_id, type, amount, source,
  reference)` RPC — the only sanctioned way to post a manual entry:
  - **Type** is restricted to `deposit` / `withdrawal`. `
    loan_disbursement` / `loan_repayment` are left for the loan
    workflow (Phase 7) so a teller can't accidentally disburse a loan
    by hand.
  - **Source** is restricted to `cash` / `bank`. `mpesa` stays
    reserved for the Daraja callback integration (Phase 6), `system`
    for other server-side processes.
  - Rejects transactions against a **dormant/closed** account.
  - Pre-checks the withdrawal amount against the current balance with
    a readable error message; the ledger trigger remains the final
    authority either way (same defense-in-depth pattern as
    `create_member` re-checking `is_sacco_staff()` despite RLS).
  - Re-checks `is_sacco_staff()` itself and stamps `initiated_by =
    auth.uid()` server-side.

**Frontend**
- `features/transactions/` — types, API wrapper (RPC call +
  account/sacco-scoped ledger reads), and TanStack Query hooks
  (`useRecordTransaction`, `useAccountTransactions`,
  `useRecentTransactions`). Recording a transaction invalidates both
  the transactions and members query caches, since account balances
  are also shown from the members feature.
- `RecordTransactionForm` — deposit/withdrawal entry form (amount,
  cash/bank source, optional reference) with client-side balance/amount
  validation ahead of the RPC call.
- `TransactionHistoryTable` — per-account ledger view (date, type,
  source, signed amount, running balance).
- `/members/$memberId` now has a **Record transaction** action per
  active savings account, opening the form + that account's history
  inline.
- `/transactions` — a Sacco-wide register for tellers/treasurers:
  search a member, post a deposit/withdrawal against any of their
  active accounts, and see a live feed of the Sacco's most recent
  transactions (joined through to member name/number).
- Accessible to any active Sacco staff role, matching
  `record_manual_transaction()`'s own authorization check (not
  officer-restricted — tellers are the primary users here).

## What Phase 5 delivers

**Database** (migration `...000013`)
- `private` schema + `private.app_settings` — server-only config
  (never exposed via the API; `private` isn't in `config.toml`'s
  `api.schemas`), holding the Edge Function base URL and service role
  key that the trigger below needs. Left empty by the migration; you
  fill these in after deploying/serving the function (see setup steps).
- `fn_queue_transaction_sms()` + `trg_transactions_queue_sms` — an
  `AFTER INSERT` trigger on `transactions`, firing only for
  `deposit`/`withdrawal`, that calls the `send-transaction-sms` Edge
  Function via `pg_net` (async, non-blocking HTTP from Postgres). Any
  failure (extension missing, function unreachable, `app_settings` not
  yet configured) is caught and logged as a `warning`, never
  propagated — **SMS delivery can never block or roll back a
  deposit/withdrawal**.
- `sms_logs.transaction_id` (nullable) — added so a notification can
  be traced back to the ledger entry that triggered it, which the
  original Phase-1 shape (`sacco_id` + `member_id` + `trigger_type` +
  `sent_at`) couldn't do reliably. Reminder-type messages from later
  phases (`loan_due`/`loan_overdue`) will leave it null.

**Edge Function** (`supabase/functions/send-transaction-sms/`)
- Receives `{ transaction_id }`, and — using the service role, never
  trusting the trigger's payload for anything the member will actually
  read — re-fetches the transaction joined through to the account,
  member, and Sacco.
- Requires the caller's Bearer token to equal `SUPABASE_SERVICE_ROLE_KEY`
  exactly, on top of Supabase's own JWT verification — this endpoint
  is for the internal trigger only, not the frontend.
- Composes a deposit or withdrawal message, normalizes the member's
  phone number to `+254...`, and posts it via the **Africa's Talking**
  messaging API (sandbox or production, via `AT_ENV`).
- Writes the outcome — sent or failed, and why — to `public.sms_logs`
  every time, including when there's no phone number on file or the
  SMS provider isn't configured yet, so nothing about notification
  delivery is silent.

**Frontend**
- `features/sms/` — read-only API/hook for `sms_logs` (writes are
  Edge-Function-only, matching its RLS) and a `SmsLogList` component.
- `/members/$memberId` gets a **Notifications** card listing the
  member's recent SMS history with a sent/failed badge.
- `useRecordTransaction` now also invalidates the SMS query cache —
  once immediately and once ~4s later, since the SMS is sent
  asynchronously after the deposit/withdrawal RPC already returned.

**Setting it up locally**
1. Deploy or serve the function so there's something for `pg_net` to call:
   ```bash
   cd supabase
   supabase functions serve send-transaction-sms --env-file functions/send-transaction-sms/.env
   ```
   (copy `functions/send-transaction-sms/.env.example` to `.env` first
   and fill in an Africa's Talking sandbox username/API key —
   https://account.africastalking.com — to actually see messages sent).
2. Point the trigger at it and give it the service role key (from
   `supabase status` locally, or Project Settings → API when hosted):
   ```sql
   update private.app_settings set value = 'http://127.0.0.1:54321' where key = 'edge_functions_url';
   update private.app_settings set value = '<service_role_key>'      where key = 'service_role_key';
   ```
3. Post a deposit/withdrawal from the app (or via `record_manual_transaction`)
   and check `select * from sms_logs order by sent_at desc;` — or the
   member's Notifications card in the UI.

If you skip steps 1–2, deposits/withdrawals still work exactly as in
Phase 4 — the trigger just no-ops until `app_settings` is filled in.

## What Phase 6 delivers

**Database** (migration `...000014`)
- `mpesa_stk_requests` — staging for *outbound* push attempts, the
  mirror image of `mpesa_transactions` (which already staged *inbound*
  callbacks since Phase 1). `checkout_request_id` is how the async
  Daraja callback finds its way back to an account.
- `initiate_mpesa_stk_push(account_id, phone_number, amount)` — the
  only way a row gets into that table. Validates that the caller is
  either Sacco staff or the member paying into their own account,
  that the account is active, the amount is sane, and the phone
  number is a valid Kenyan number, then blocks a second push on the
  same account while one is already in flight. Never talks to Daraja
  itself — that needs two sequential HTTP calls (OAuth, then STK
  push), which don't fit a single SQL function well.
- `fn_dispatch_stk_push()` + `trg_stk_requests_dispatch` — an `AFTER
  INSERT` trigger, same fire-and-forget `pg_net` shape as Phase 5's
  SMS trigger, reusing the same `private.app_settings` config. Hands
  off to the `mpesa-stk-dispatch` Edge Function.
- `reconcile_mpesa_transaction(mpesa_transaction_id)` — service-role
  only (revoked from everyone else). Posts the actual ledger entry —
  a normal `insert into transactions (..., source => 'mpesa')` — which
  means the *existing* balance trigger (Phase 1) and SMS trigger
  (Phase 5) fire automatically. Idempotent: safe to call twice for the
  same receipt, since Daraja can redeliver callbacks. If the account
  turned dormant/closed between the push and the callback, it flags
  both staging rows `'failed'` for manual follow-up rather than
  crediting a closed account or silently dropping the money — Daraja
  has no reversal at that point, since the funds already left the
  member's phone.
- `mpesa_transactions.stk_request_id` (nullable) — links a received
  callback back to the request that caused it; left null for any
  future till/paybill (C2B) payment path that was never one of our
  own STK pushes.

**Edge Functions** (`supabase/functions/`)
- `mpesa-stk-dispatch/` — re-reads the pending request with the
  service role, gets a Daraja OAuth token, then calls the STK Push
  (`processrequest`) endpoint. On acceptance, stores
  `CheckoutRequestID`/`MerchantRequestID` on the request row. On
  rejection (bad credentials, invalid shortcode — the member never
  even saw a prompt), marks the row `'dispatch_failed'`. Same
  `Authorization: Bearer <service_role_key>` check as
  `send-transaction-sms`.
- `mpesa-stk-callback/` — the public `CallBackURL` Safaricom calls
  asynchronously once the member enters their PIN (or cancels/times
  out). Daraja can't send a Supabase JWT or Bearer token, so this
  function has `verify_jwt = false` in `config.toml` and instead
  checks a `?key=` shared secret appended to the callback URL. On
  success, upserts the real `mpesa_transactions` row (unique on
  `mpesa_receipt`, so a redelivered callback is a no-op) and calls
  `reconcile_mpesa_transaction`. On failure, logs a synthetic
  `mpesa_transactions` row (`FAILED-<CheckoutRequestID>`, since a
  cancelled push has no real receipt) for the audit trail. Always acks
  Daraja with `{"ResultCode":0}` promptly, even when internal
  reconciliation hit an edge case — that's flagged in
  `mpesa_stk_requests.result_desc` instead, not something a Daraja
  retry would fix.

**Frontend**
- `features/payments/` — `initiate_mpesa_stk_push` API/hook, a
  `useStkPushStatus` polling hook (every 3s while `'pending'`, stops
  at any terminal status, and invalidates the transactions/members/SMS
  caches exactly once when a push completes), and `StkPushForm`.
- New `/payments` route/page: search a member, pick one of their
  active accounts, send a push, and watch its status resolve live —
  plus Sacco-wide feeds of recent STK attempts and recent M-Pesa
  callbacks (including failed ones) for reconciliation visibility.
  Same staff-role scope as `/transactions`.

**Setting it up locally**
1. Get Daraja sandbox credentials at
   https://developer.safaricom.co.ke (create an app under "My Apps";
   the sandbox shortcode `174379` and its passkey are on the app's STK
   Push test-credentials page).
2. Serve both functions so there's something for `pg_net` and Daraja
   to call:
   ```bash
   cd supabase
   supabase functions serve mpesa-stk-dispatch --env-file functions/mpesa-stk-dispatch/.env
   supabase functions serve mpesa-stk-callback --env-file functions/mpesa-stk-callback/.env
   ```
   (copy each function's `.env.example` to `.env` first; generate any
   long random string for `DARAJA_CALLBACK_SECRET` and use the same
   value in both files). Daraja needs a publicly reachable callback
   URL, so local testing typically means tunneling `mpesa-stk-callback`
   (e.g. with `ngrok`) and pointing `DARAJA_CALLBACK_URL` at that.
3. Point the dispatch trigger at your functions, same as Phase 5:
   ```sql
   update private.app_settings set value = 'http://127.0.0.1:54321' where key = 'edge_functions_url';
   update private.app_settings set value = '<service_role_key>'      where key = 'service_role_key';
   ```
4. Send a push from the `/payments` page (or via
   `initiate_mpesa_stk_push`), confirm on the sandbox test phone, and
   check `select * from mpesa_stk_requests order by created_at desc;`
   and `select * from mpesa_transactions order by created_at desc;`.

If you skip steps 1–3, `initiate_mpesa_stk_push` still creates the
request row, but it sits `'pending'` forever with no
`checkout_request_id` — that's the visible signal something isn't
configured yet, deliberately unlike the SMS trigger's silent no-op.

## What Phase 7 delivers

The schema for this phase (`loans`, `loan_products`, `loan_guarantors`,
`loan_repayment_schedule`) and every RLS policy it needs
(`loans_officer_manage`, `loan_guarantors_self_respond`,
`repayment_schedule_staff_all`, `is_sacco_officer()`, etc.) were
already laid down in migrations 6 and 9, back in Phase 1 — anticipating
this exact phase. What migration `...000015` adds is the workflow
itself: the columns that track a request through review, an audit
table for how a payment was split across installments, and four RPCs
that enforce the business rules a raw insert/update can't.

**Database** (migration `...000015`)
- `loans` gains `requested_amount` (the original ask, preserved even
  if approved for less), `approved_amount`, `approved_by`,
  `rejection_reason`, `reviewed_at`, and `disbursement_account_id`.
  `principal` is always overwritten to match whatever was actually
  approved, so it stays "the current authoritative amount" for
  interest/schedule math — `requested_amount` is what preserves the
  history.
- `transactions.loan_id` (nullable) — traces a `loan_disbursement` or
  `loan_repayment` row back to the loan that caused it, same pattern
  as `mpesa_transactions.stk_request_id` from Phase 6.
- `loan_repayment_allocations` — records exactly which transaction paid
  down which specific installment (a single payment can span more than
  one, e.g. catching up a missed month). Full RLS; written only by
  `record_loan_repayment()`.
- `request_loan(member_id, loan_product_id, principal, term_months,
  guarantor_member_ids?)` — staff-or-self authorized (same shape as
  Phase 6's `initiate_mpesa_stk_push`). Checks the member and product
  are active, the term is within the product's limit, the amount is
  within `max_multiplier × the member's active savings`, and that the
  member has no other loan already pending/approved/active — v1 allows
  only one in flight at a time. Optionally records named guarantors as
  `'pending'`; **approval is not gated on guarantor acceptance** — see
  the assumption called out below.
- `review_loan(loan_id, decision, approved_amount?, notes?)` —
  `is_sacco_officer()` only (excludes tellers). Approving can lower the
  amount but never raise it above what was requested, and re-validates
  the borrowing cap against current savings (they can move between
  request and review). Rejecting requires a reason.
- `disburse_loan(loan_id, account_id, schedule)` — also officer-only.
  Validates the account belongs to the loan's member and is active,
  sanity-checks that the caller-supplied schedule's principal total
  matches the approved principal (within rounding), then atomically
  posts the `loan_disbursement` transaction and inserts the schedule
  rows. **Does not compute the amortization schedule itself** — see
  below.
- `record_loan_repayment(loan_id, account_id, amount, source)` —
  `is_sacco_staff()` (any active role, like manual deposits — this is
  routine teller work, unlike approval/disbursement). Posts the
  payment as a **paired `deposit` + `loan_repayment`** on the same
  account rather than a lone debit: `fn_transactions_apply`'s
  insufficient-balance guard applies to every debit alike, and a
  member walking in with fresh cash has no obligation to already be
  holding that amount in savings. Net effect on the balance is zero;
  only the loan schedule moves, and every shilling that came in is
  still its own visible ledger entry. Allocates the payment across
  unpaid installments oldest-first and marks the loan `'completed'`
  once nothing is outstanding.

**Amortization math stays in the frontend** — `web/src/features/
loans/amortization.ts` is a plain, side-effect-free TypeScript function
(`generateAmortizationSchedule`), per the decision already recorded in
migration 6's header comment when this schema was first designed:
reducing-balance schedules are easier to unit-test as application code
than as a PL/pgSQL loop. `disburse_loan()` only validates the totals
and persists them. There's no test runner in this project yet, but the
function's signature (plain numbers/dates in, plain data out, no
Supabase client) is written so one can be added later with no
refactor.

**Frontend**
- `features/loans/` — API/hooks for all four RPCs (cross-invalidating
  `transactions`/`members`/`sms` caches on disbursement and repayment,
  same reasoning as `useRecordTransaction` in the transactions
  feature), plus `RequestLoanForm`, `LoanReviewCard` (approve/reject),
  `LoanDisbursementCard` (account picker + schedule preview + disburse),
  and `LoanRepaymentCard` (schedule table + repayment form).
- New `/loans` staff page with five tabs: New request, Pending review,
  Approved · disburse, Active · repayments, and History
  (completed/rejected/defaulted). Same `STAFF_ROLES` route guard as
  `/transactions` and `/payments` — the RPCs themselves, not the route,
  are what restrict approval/disbursement to officers.

**A scope decision worth flagging**: `loan_guarantors` already had full
RLS from Phase 1 (staff can add guarantors, a guarantor can accept/
decline their own row), and `request_loan()` now writes pending
guarantor rows when named. But I deliberately did **not** make
approval wait on guarantor acceptance, and didn't build a guarantor
accept/decline UI — there's no per-product "requires guarantor" flag
anywhere in the schema to hang that rule on, and a member-facing
"guarantor requests" screen fits more naturally alongside the member
dashboards already slated for Phase 9. Guarantor status is shown to
the reviewing officer as context in `LoanReviewCard`, nothing more.
Worth confirming this matches the actual policy before it's relied on.

## What Phase 8 delivers

Statement PDF export, per the dev doc's §5 scope ("PDF generation per
member, per account"). No new migration this phase — every read this
needs was already reachable under existing RLS
(`transactions_staff_select`/`transactions_self_select`,
`savings_accounts_staff_all`/`_self_select`,
`saccos_staff_select`/`_member_select`), so this is a frontend-only
addition, and the dev doc's own tech-stack table already called for
reusing InstaRatiba's report-card approach rather than standing up a
PDF Edge Function.

**Frontend** — new `features/statements/`
- `api.ts` — two plain reads, no RPC: `getOpeningBalance()` finds the
  single `transactions` row immediately before the period start and
  takes its `balance_after` (0 if the account has no prior history —
  never re-summed from scratch, since `balance_after` is already
  `fn_transactions_apply`'s derived value), and
  `listTransactionsInPeriod()` pulls the range in ascending order.
  `getSaccoLetterhead()` fetches `saccos.name`/`registration_number`
  for the header.
- `generateStatementPdf.ts` — pure rendering function using `jspdf` +
  `jspdf-autotable` (both newly added to `web/package.json`): letterhead,
  member/account/period block, opening/closing balance, then a
  Date/Type/Source/Reference/Credit/Debit/Balance table. Credit vs.
  debit column placement reuses `isCreditType()` from the transactions
  feature (Phase 4) rather than re-deriving the sign convention.
  Triggers a direct browser download (`doc.save(...)`) — no server
  round trip once the data's in hand.
- `StatementPanel.tsx` — date-range inputs (defaulting to
  month-to-date), a "Preview" step that shows opening/closing balance
  and transaction count before committing to a download, then
  "Download PDF". Wired into `MemberDetailPage.tsx` as a new
  "Statement" action alongside each account's existing "Record
  transaction" toggle — deliberately available regardless of account
  status (dormant/closed accounts can still need a historical
  statement, unlike posting a new transaction).

**A scope decision worth flagging**: this only covers savings-account
statements, not a loan repayment statement — the dev doc's phrasing
("per member, per account") maps cleanly onto `savings_accounts`, and
`loans/LoanRepaymentCard` (Phase 7) already surfaces the full
installment schedule on-screen. A loan-specific statement export would
reuse the same `generateStatementPdf` scaffolding but isn't built here;
worth confirming whether Phase 9's member dashboards need one before
adding it. Likewise, member self-service access to their own
statement is already RLS-safe (`transactions_self_select` etc.) and
`StatementPanel` takes no staff-only dependency, so it should drop
into a member-facing account view later with no changes — it's just
not routed there yet since `/member` is still a placeholder dashboard.

## Running it locally

Requires the [Supabase CLI](https://supabase.com/docs/guides/cli) and Node 18+.

```bash
# 1. Start local Supabase (Postgres + Auth + Studio)
cd supabase
supabase start
# copy the printed "anon key" and API URL

# 2. Apply migrations + seed data
supabase db reset   # runs migrations, then seed.sql

# 3. Configure and run the frontend
cd ../web
cp .env.example .env
# paste the URL/anon key from step 1 into .env
npm install
npm run dev
```

Open http://localhost:5173. Sign in with any seed account — password
is `password123` for all of them:

| Email | Role |
|---|---|
| `super.admin@seed.test` | Platform super admin |
| `admin.nakuru@seed.test` | Sacco admin (Nakuru Farmers Sacco) |
| `treasurer.nakuru@seed.test` | Treasurer |
| `loanofficer.nakuru@seed.test` | Loan officer |
| `teller.nakuru@seed.test` | Teller |
| `jane.member@seed.test` | Member (self-service) |

Each account lands on its own dashboard route automatically; visiting
a route above your role redirects to `/unauthorized`.

## Verifying against a hosted Supabase project

If you'd rather point this at a hosted project instead of the local
CLI: run the 15 migrations in `supabase/migrations/` in order (via the
SQL editor or `supabase db push`), deploy the Edge Functions
(`supabase functions deploy send-transaction-sms`,
`supabase functions deploy mpesa-stk-dispatch`,
`supabase functions deploy mpesa-stk-callback --no-verify-jwt`), set
their secrets (`supabase secrets set --env-file supabase/functions/<name>/.env`
for each), and update `private.app_settings` as in the setup steps
above. **Do not** run `seed.sql` against anything other than a
local/throwaway database — it inserts directly into `auth.users`,
bypassing normal signup, which is explicitly only safe for local dev
(see the comment at the top of the file).

## Next build phases (per the dev doc's suggested order)

9. Full dashboards per role
