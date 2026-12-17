# LUMEX Finance & Accounting Architecture (Backend V8)

This document describes the **finance / accounting core as actually implemented**
in Backend V8: the double-entry engine, the chart of accounts, settlement
(settlement) accounts, financial periods, the append-only journal and the admin
API that governs them. It follows the V1 conventions in
[ARCHITECTURE.md](./ARCHITECTURE.md) and consumes the commerce boundaries
documented in [ORDER_ARCHITECTURE.md](./ORDER_ARCHITECTURE.md),
`PAYMENT`/`REFUND` (V7) and [PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md).

Reference spec: `LUMEX BACKEND V8 — FINANCE & ACCOUNTING`
(§06 / §08 / §09 / §10 / §22 / §25 / §32 / §34 / §61 / §66 / §68).

> **Not the frontend Finance page.** `docs/FINANCE.md` documents the existing
> client-side *management-estimate* finance (period P&L derived from frozen order
> cost snapshots in IndexedDB demo mode). That is a reporting overlay, **not** an
> accounting ledger. This document describes the server-side double-entry core
> that those estimates will eventually be reconciled against. The two are
> deliberately separate: nothing here re-implements `client/src/lib/finance.ts`.

> **Operational ledger, not a statutory plan.** The chart of accounts is an
> internal management-reporting structure. It does **not** claim parity with a
> certified Armenian statutory chart of accounts (§08 / §76); an operator owns
> and edits the tree through the admin API.

---

## 1. Scope & ownership

`App\Services\Finance\FinanceEngine` is the **single choke point** for every
financial posting. It records the *financial consequences* of domain operations;
it never re-implements `PaymentEngine`, `RefundEngine`, `InventoryEngine` or
`PricingEngine` (§06). Nothing else writes `financial_journal_entries`,
`financial_journal_lines` or `financial_posting_references` directly.

Its invariants are absolute and enforced in one place:

| Invariant | Rule | Where |
| --- | --- | --- |
| Balanced double-entry (§09) | `Σ debit == Σ credit` and both `> 0`, in exact integer minor units | `FinanceEngine::persist()` |
| Posting eligibility (§08) | every referenced account exists, is active and `is_postable` | `assertAccountsPostable()` + `ChartOfAccount::canReceivePosting()` |
| Period enforcement (§34) | a posting must land in a period that **exists** and is **open**; fail-closed | `resolveOpenPeriod()` |
| Durable idempotency (§10) | a repeated `(source_domain, source_event_id)` never double-posts | `financial_posting_references` unique key + read-first |
| Immutability (§09) | posted entries/lines can never be rewritten or deleted; corrections are a reversal + replacement | `FinancialJournalEntry::booted()` ORM guards |
| Reversal (§32) | reversing a posted entry posts a NEW mirrored-direction compensating entry and flags the original `reversed` | `FinanceEngine::reverse()` |

Money is exact integer minor units end to end — no float, no rounding shortcuts.
No external network call happens inside the write transaction (§60).

## 2. Schema

Migrations `2026_12_17_004000_create_chart_of_accounts_table.php`,
`..._004100_create_financial_accounts_table.php`,
`..._004200_create_financial_periods_and_journals_table.php`,
`..._004300_create_financial_journal_tables.php`:

| Table | Notes |
| --- | --- |
| `chart_of_accounts` | hierarchical ledger node. `code` unique (natural key, e.g. `4010`), `name_en/hy/ru` JSON (parity with `payment_methods` — admin-authored labels survive verbatim, never machine-translated), `account_class` (`AccountClass`), refined `account_type`, `normal_balance` (`debit`/`credit`), self-referencing `parent_id` (RESTRICT), `currency` nullable, `is_system` (engine-mapped, undeletable), `is_postable`, `is_active`, `opening_balance_minor` (reference only — **balances are DERIVED from posted lines, never stored**), `version` |
| `financial_accounts` | operational settlement accounts (§22): cash tills, bank accounts, provider-clearing. `kind` (`cash`/`bank`/`provider_clearing`/`other`), `ledger_account_id` → `chart_of_accounts` (RESTRICT) so its balance is derived, `bank_reference`/`account_holder` **confidential** (§25 — never on a public projection), `warehouse_id` register link (§23), `is_active`, `version` |
| `financial_periods` | §34 open/closing/closed lifecycle that gates postings. `code` unique (`YYYY-MM`), business **DATE** boundaries `starts_at`/`ends_at` in Asia/Yerevan semantics, `status`, `closed_at`/`closed_by`, `reopened_at`/`reopened_by`, `version` |
| `financial_journals` | §09 entry container. Ships one default `general` journal; the table allows more. `code` unique, localized names JSON, `is_active`, `version` |
| `financial_journal_entries` | the balanced header (§09). `entry_number` unique (`JE`+`Ymd`, `DocumentNumbers`), `posted_at` (UTC), `financial_period_id` (RESTRICT), `source_domain`/`source_record_type`/`source_record_id`/`source_event_id` stamps, `total_debit_minor`/`total_credit_minor`, `status` (`draft`/`posted`/`reversed`), `reversal_of_entry_id` self-FK, `actor_id`, `version` |
| `financial_journal_lines` | **append-only** debit/credit detail. `journal_entry_id` (CASCADE), `account_id` (RESTRICT — protects the account from deletion once used), `financial_account_id` nullable, `direction` + always-positive `amount_minor` (sign never drifts), `created_at` only (no `updated_at`) |
| `financial_posting_references` | DB-backed idempotency ledger (§10 / §60). unique `(source_domain, source_event_id)` → `journal_entry_id` (CASCADE); decoupled from the entry row so future multi-entry events stay covered |

## 3. Enums (source of truth in `app/Enums`)

- **`AccountClass`** — `asset | liability | equity | revenue | cogs |
  operating_expense | other_income | other_expense`. Drives `normalBalance()`
  (debit-normal for assets/expenses, credit-normal otherwise) and the
  balance-sheet vs P&L split for later reports.
- **`PostingDirection`** — `debit | credit`, with `opposite()` used by reversal.
- **`JournalSourceDomain`** — the authoritative origins of a posting:
  `order | payment | refund | return | fulfillment | goods_receipt |
  supplier_invoice | supplier_payment | supplier_return | expense | cash | bank |
  transfer | adjustment | opening | manual`. The engine CONSUMES these; the
  human-authorised admin paths are restricted to `manual | adjustment | opening`.
- **`JournalEntryStatus`** — `draft | posted | reversed`.
- **`FinancialPeriodStatus`** — `open | closing | closed`; `acceptsPostings()` is
  true **only** for `open`; `canTransitionTo()` allows
  `open→closing`, `open→closed`, `closing→closed`, and an authorised
  `closed→open` reopen.

## 4. Posting flow (`post` / `preview`)

`post(JournalPosting, ?User)` and the dry-run `preview(JournalPosting)` share the
same validation path, so a previewed posting that validates posts identically:

1. `computeTotals()` sums debit/credit in minor units; empty lines →
   `JOURNAL_NO_LINES` (422); unbalanced or zero → `JOURNAL_UNBALANCED` (409).
2. `assertAccountsPostable()` → `ACCOUNT_NOT_POSTABLE` (422) for any missing,
   inactive or non-postable (roll-up) account.
3. In a transaction: fast idempotency read of `financial_posting_references` —
   a hit returns the original entry with `replayed: true` and writes nothing.
4. `resolveOpenPeriod()` → `PERIOD_NOT_FOUND` (409) when no period covers the
   business date, `PERIOD_CLOSED` (409) when the covering period is not open.
5. Insert the header, then the append-only lines, then the posting receipt — all
   in one transaction. A unique-key collision under concurrency (losing writer)
   is caught and resolved to the winner's receipt instead of re-posting.
6. One `FinanceEvent` is dispatched (`journal_entry.posted`) → audit row +
   admin-channel broadcast.

`DEFAULT_JOURNAL = 'general'`; if no active journal exists the engine fails
loudly with `JOURNAL_NOT_CONFIGURED` (503) rather than inventing one.

## 5. Reversal (§32)

`reverse(entry, ?User, reason)` never edits the original's amounts. It mirrors
every line to the opposite direction, posts it as a **new** compensating entry
keyed on a deterministic `reversal:{source_event_id}` token (so the reversal is
itself idempotent), links it via `reversal_of_entry_id`, and flips the original's
`status` to `reversed` — the one lifecycle change allowed on a posted entry.
Reversing an already-reversed entry is a no-op replay.

## 6. Immutability enforcement

The engine is not the only guard. `FinancialJournalEntry::booted()` throws
`FINANCE_IMMUTABLE` (409) on any `updating` that touches a frozen column while the
stored status is `posted`, and on any `deleting`. Crucially the comparison uses
`getRawOriginal('status')` — under Laravel's enum casts `getOriginal()` returns
the cast enum instance, which never `===` a string, so a naïve check would be a
dead guard. `IMMUTABLE_WHEN_POSTED` deliberately excludes `status` so reversal's
`posted → reversed` transition is permitted. Journal lines are append-only by
construction (no `updated_at`, no update path).

## 7. Chart of accounts seeding

`Database\Seeders\ChartOfAccountsSeeder` (registered in `DatabaseSeeder`) seeds
only the durable structure a working ledger needs before any posting — it invents
no business transactions:

- the default **General Journal** (`code = general`),
- a **24-node operational chart** (`1000` cash group … `8000` other expense):
  parent roll-ups are `is_postable = false`; only leaf accounts receive postings;
  every node is `is_system = true`,
- a single **OPEN period** covering the current business month.

It sources localized Armenian/Russian labels **from the verified finance
dictionaries** (`lang/{hy,ru}/finance.php`) at runtime via `__('finance.…')`
rather than re-authoring non-Latin literals inline, and sets `uuid` and
`normal_balance` explicitly (the parent `DatabaseSeeder` uses `WithoutModelEvents`,
which mutes the model `creating` hooks for child seeders). Idempotent: it matches
on stable machine keys (journal/account/period `code`) and never clobbers an
operator's later edits.

## 8. RBAC & audit (§61 / §66 / §68)

- **Capability:** every finance verb is admin-only behind the dedicated `finance`
  capability, deny-by-default (`Gate::before` returns null — no super-admin
  bypass). Routes carry `can.permission:finance`; Form Requests `authorize()` the
  same; policies (`ChartOfAccountPolicy`, `FinancialAccountPolicy`,
  `FinancialPeriodPolicy`, `FinancialJournalEntryPolicy`) back the object-level
  decisions.
- **Confidentiality (§25):** `FinancialAccountResource` hides `bankReference` and
  `accountHolder` unless the viewer `canPermission('finance')`.
- **System-account protection (§08):** `is_system` chart accounts cannot be
  deleted (policy `deny`), and any account referenced by a posted line is
  protected by a RESTRICT FK (`ACCOUNT_HAS_CHILDREN` / `ACCOUNT_IN_USE` surface
  the constraint cleanly).
- **Audit (§66):** each mutation dispatches one `FinanceEvent` carrying an
  `AuditEvent` (`journal.posted/reversed`, `chart_of_account.created/updated/deleted`,
  `financial_account.created/updated/deactivated`, `period.created/closed/reopened`,
  plus the pre-existing `finance.account.*` settings events) →
  `RecordFinanceAudit` writes the append-only trail (actor, target, hint, before/after).
- **Optimistic concurrency:** chart/settlement/period updates and entry reversals
  honour `version` → `VERSION_CONFLICT` (409) on a stale write.

## 9. Realtime (§68)

`FinanceEvent extends DomainEvent implements ShouldBroadcast` and is published
**only** on the private `admin` channel. Financial amounts are confidential: the
envelope carries ids / status tokens / a `reason_present` boolean — never
balances, bank references or customer PII. Mirrors `CommerceEvent`, so the
frontend invalidation contract carries over unchanged when the finance slice is
later wired behind a transport selector.

## 10. HTTP surface (§61)

All under `api/v1/admin/finance/*`, middleware `can.permission:finance`. Twenty
routes:

| Verb group | Endpoints |
| --- | --- |
| Chart of accounts (§08) | `GET/POST accounts`, `GET/PATCH/DELETE accounts/{account}` |
| Settlement accounts (§22) | `GET/POST financial-accounts`, `GET/PATCH/DELETE financial-accounts/{financialAccount}` (DELETE deactivates when the account has posted history — never hard-deletes money history) |
| Periods (§34) | `GET/POST periods`, `GET periods/{period}`, `POST periods/{period}/close`, `POST periods/{period}/reopen` |
| Journal (§09 / §10 / §32) | `GET journal` (paged, filters status/sourceDomain/period/from/to/q), `POST journal` (manual post → `replayed` flag; 200 on replay else 201), `POST journal/preview` (dry-run + `would_post`), `GET journal/{entry}`, `POST journal/{entry}/reverse` |

Controllers stay thin (Form Request → `FinanceEngine`/Eloquent → Resource).
Manual journal posts are restricted to `manual | adjustment | opening` source
domains — any other domain → `SOURCE_DOMAIN_FORBIDDEN` (422), because commerce
postings belong to their owning engine, not to a human form. Resources:
`ChartOfAccountResource`, `FinancialAccountResource`, `FinancialPeriodResource`,
`FinancialJournalEntryResource`; list reads use `PaginatedResource`.

## 11. Deliberate boundaries (not gaps)

- **Domain postings are only beginning (V8.2).** V8.1 shipped the accounting
  *core* only. V8.2 (§13 below) added the durable posting-outbox spine and the
  **first** genuine domain flow — a confirmed customer payment (Dr cash|bank / Cr
  customer advance). The remaining domain-originated postings (revenue recognition
  at the transfer-of-control boundary, receivables/payables, COGS, refund/return
  accounting, procurement & supplier postings, cash/bank/transfer registers,
  tax/FX, opening balances, backfill and reconciliation — §08–§16) are **not** yet
  shipped. The `JournalSourceDomain` enum and `source_record_*` stamps reserve
  those seams today.
- **No reports/BI endpoints.** P&L and balance-sheet reads (§36 / §38) build on
  the derived balances but are not shipped in this slice.
- **No frontend integration.** The admin finance SPA surfaces remain demo-mode
  management estimates; the transport selector for this backend slice is not
  flipped. Nothing in `client/` changed.
- **No foreign-currency revaluation.** Multi-currency columns exist, but there is
  no FX gain/loss engine.

## 12. Guarantees proven by tests

`tests/Feature/FinanceContractTest.php` (11 tests, real HTTP stack):
balanced post derives correct totals; unbalanced rejected (`JOURNAL_UNBALANCED`,
zero rows); non-postable roll-up refused (`ACCOUNT_NOT_POSTABLE`); replay of the
same source event never double-posts (same id, one row); closed period rejects
(`PERIOD_CLOSED`); a posting with no covering period fails closed
(`PERIOD_NOT_FOUND`); overlapping period creation rejected (`PERIOD_OVERLAP`);
a posted entry is immutable yet reversible (reversal mirrors `1010 → credit`,
`4010 → debit`); finance endpoints are 403 for manager and customer; a `is_system`
chart account cannot be deleted (403); an operator can create and relabel a
non-system account (`normal_balance = debit` for an operating expense, `version`
bumps to 2).

Full server suite green (see §13 for the V8.2 addition); `pint` clean. en/hy/ru
parity for `finance.php`.

## 13. V8.2 — financial domain integration (foundation slice)

Reference spec: `LUMEX BACKEND V8.2 — FINANCIAL DOMAIN INTEGRATION`
(§02 / §03 / §04 / §05 / §07 / §42). V8.2 does **not** rebuild the V8.1 core; it
adds the one centralized integration layer that lets operational domains post
through the existing `FinanceEngine`, plus the durable delivery guarantee.

### 13.1 The durable posting spine (§04)

Domain code never posts to the ledger inline. It records a **posting intent** in a
transactional outbox — `financial_posting_jobs` — **inside its own DB transaction**
(added by `2026_12_17_004400_create_financial_posting_jobs_table.php`, unique on
`(source_domain, source_event_id)`). After commit, `ProcessFinancialPostingJob`
(`finance` queue; sync in tests) resolves it; the scheduled `finance:process-postings`
sweep (every 5 min, non-overlapping) is the resilience net that re-claims pending
rows whose backoff elapsed and `processing` rows whose lease expired. `available_at`
doubles as the backoff gate and the crash lease.

- `FinancialPostingCoordinator::enqueue()` is idempotent on the source event
  (`firstOrNew` on the unique pair) — a replayed domain event never enqueues twice.
- `process()` is safe to re-run: terminal jobs no-op, and the `FinanceEngine`
  posting receipt (`financial_posting_references`) is the authoritative guard
  against double-posting. **A posting failure NEVER propagates back into the
  committed domain operation** — the intent is parked, retried with exponential
  backoff, and finally marked `failed` for reconciliation.
- `PostingJobStatus`: `pending → processing → posted | failed | ignored`.

### 13.2 Fail-closed account mapping (§03)

`config('lumex.finance.account_map')` maps LOGICAL keys (`cash`, `bank`,
`customer_advance`, `receivable`, `inventory`, `payable`, `sales_revenue`,
`cogs`, …) to chart-of-accounts codes. `AccountResolver::resolve()` refuses to
guess: an unmapped key, a missing code, or a non-postable/inactive target raises a
`503` (`FINANCE_MAPPING_MISSING` / `FINANCE_ACCOUNT_UNPOSTABLE`). A required posting
account that is not provisioned is a hard configuration error, never a silent
mis-post.

### 13.3 One translation layer, not another engine (§02)

`PostingRules::build()` turns a resolved intent's payload into a `JournalPosting`
that the `FinanceEngine` then validates and records. All invariants (balance,
period, immutability, idempotency) stay owned by the engine. A `FinancialPostingType`
case exists **only** once its rule genuinely exists — the `match` has no default, so
an untaught flow fails loudly instead of fabricating an entry.

### 13.4 Payment receipt is a liability, not revenue (§05 / §07)

The first shipped flow is the **only** one today. `PaymentEngine::capturePayment`
enqueues a `payment_received` intent on the immutable `PaymentTransaction`:

```
Dr cash (1010) | bank (1020)     amount   ← settlement side by payment method
    Cr customer advance (2120)   amount   ← unearned liability
```

Collecting money does **not** recognise revenue. Revenue recognition belongs at the
transfer-of-control boundary (a later V8.2 increment), so confirming a payment can
never book `sales_revenue` on its own. Money is exact integer minor units end to end.

### 13.5 Pending-posting visibility (§42)

Read-only admin surface under the existing `can.permission:finance` group:

- `GET /api/v1/admin/finance/posting-jobs` — filter by status/sourceDomain/
  postingType/`unresolved`, pending-first ordering, paginated.
- `GET /api/v1/admin/finance/posting-jobs/{job}` — detail incl. failure trail and payload.

`FinancialPostingJobPolicy` exposes `view`/`viewAny` only (the outbox is
system-written — no create/update/delete verb). Gated to `finance`: 403 for manager
and customer.

### 13.6 What V8.2 has NOT shipped (still open)

Only the payment-received flow is live. Deferred, clearly-marked remaining V8.2
work: revenue recognition at the fulfillment/transfer boundary, order receivable,
COGS + inventory valuation postings, supplier invoice/payable + goods-receipt
postings, refund/return accounting, cash/bank/provider-settlement/transfer registers,
expense postings, tax and FX, opening balances, historical backfill, and
reconciliation tooling — plus BI/report endpoints and the frontend finance
integration. `FinancialPostingType` intentionally contains a single case until each
rule is genuinely implemented and tested.

### 13.7 Guarantees proven by tests (V8.2)

`tests/Feature/FinanceIntegrationContractTest.php` (11 tests): online payment posts
Dr bank / Cr customer advance with no revenue line; cash payment lands in the till;
enqueue is idempotent on the source event (one job, one entry); reprocessing a
posted intent never double-posts; a missing mapped account parks the intent and
posts nothing; a non-postable target fails closed; an uncovered period backs off
for retry then fails after max attempts; the `finance:process-postings` sweep
resolves a due pending intent on its own; **confirming a payment flows domain →
outbox → balanced ledger entry end to end** over the real HTTP stack; finance admins
list/read posting intents while manager and customer are 403.

Full server suite green (**103 passed / 645 assertions**); `pint` clean.

## 14. V8.2 — customer revenue cycle (revenue recognition, COGS, receivables, settlement)

Reference spec: `LUMEX BACKEND V8.2 §04 / §05 / §06 / §07 / §08 / §33`. This lands the
**first full end-to-end domain cycle** on top of the §13 posting spine — real posting
rules, operational records and admin visibility, not infrastructure.

### 14.1 Recognition boundary (§04 / §05)

Revenue is recognised at **transfer of control = fulfilment**, never at order creation
and never merely because a payment arrived. `FulfillOrder` calls
`ReceivableLedger::onFulfilled()` **inside the fulfilment transaction**, which:

- computes cumulative merchandise / tax / delivery minor units from the **immutable
  order commercial snapshots** (`line_total_minor`, `tax_alloc_minor` proportional to
  `fulfilled_qty / quantity`; delivery fee only once the whole order ships);
- posts the **increment** vs. the receivable high-water marks (partial fulfilment
  recognises the delta and a replay recognises nothing — no double-count);
- enqueues `sale_revenue_recognized`:

```
Dr customer receivable (1110)   recognised Δ
    Cr sales revenue   (4010)   merchandise Δ
    Cr delivery revenue(4020)   delivery Δ   (only when earned)
    Cr sales tax payable(2110)  tax Δ        (configured liability only)
```

`§26` tax is booked only from the order's authoritative tax snapshot (configured V5
rates); nothing is invented and a zero-tax line is simply omitted.

### 14.2 COGS from historical cost (§08)

`FulfillOrder` accumulates the **original issue cost** from the `reservation_consumed`
`InventoryMovement.unit_cost_minor` snapshots produced during picking and passes it to
the ledger, which enqueues `cost_of_goods_sold_recognized` (`Dr cogs 5000 / Cr
inventory 1210`). Current supplier prices are never used; a zero/unknown-cost issue is
never substituted — COGS simply does not post for it (exposed, not fabricated).

### 14.3 Receivables + advance settlement (§05 / §06 / §07)

`customer_receivables` is an **operational index** (exact minor-unit high-water marks:
recognized / merchandise / delivery / tax / cogs / advanced / allocated; balances stay
authoritative only in the journal). A confirmed payment records `payment_received` (Cr
advance, §13.4) and bumps `advanced_minor`; once revenue is recognised,
`ReceivableLedger::allocate()` applies available advance against the outstanding
obligation — `customer_advance_allocated` (`Dr customer advance 2120 / Cr receivable
1110`). Allocation is capped at outstanding (no negative balances, no over-allocation);
the net result for a paid+fulfilled order is cash up, revenue up, COGS up, and both the
advance and receivable netted to zero.

### 14.4 Admin visibility (§33)

Read-only `GET /admin/finance/receivables` (+ `/{id}`) under the `finance` capability —
`CustomerReceivablePolicy` (view/viewAny only), `CustomerReceivableResource`. No
mutation verb: receivables move only through authoritative domain operations.

### 14.5 Guarantees proven by tests (§14)

`tests/Feature/RevenueRecognitionContractTest.php` (10 tests): fulfilment posts the
balanced revenue + COGS entries; partial fulfilment recognises only the increment and a
replay never double-posts; delivery revenue lands only when the order fully ships; a
zero-cost issue never fabricates COGS (revenue still recognises); a received advance
settles a recognised receivable with no new cash; allocation cannot exceed outstanding
(over-receipt stays a liability); an unmapped receivable account fails closed (intent
parked `pending`, nothing posted); nothing is recognised at order creation; finance
admins list/read receivables while manager/customer are 403.

Full server suite green (**113 passed / 706 assertions**); `pint` clean.

### 14.6 Still open in V8.2

The **supplier / cost side** (goods-receipt GRNI, supplier invoices, payables, supplier
payments/advances/returns) shipped in V8.2.3 (§15). **Return & refund accounting for
customer returns** (§14–§16 of the V8.2 spec), **cash registers & sessions, bank
accounts & reconciliation, provider settlements, internal transfers, expense management**
(§17–§24), **delivery-carrier & business-tax postings, FX/revaluation, opening balances,
adjustments, historical backfill and cross-domain reconciliation** (§25–§32) and the
remaining admin APIs are **not yet implemented**. `FinancialPostingType` now carries
**ten** genuinely-built cases (four customer-side + six supplier-side); no placeholder
cases were added. Backend V8.2 as a whole is **not complete**.

## 15. V8.2.3 — supplier & procurement accounting (GRNI, invoices, payables, payments, advances, returns)

Reference spec: `LUMEX BACKEND V8.2.3 §01–§26`. This is the **supplier mirror of the
customer revenue cycle** — the same posting spine (§13), the same transactional discipline
(enqueue inside the authoritative domain transaction, coordinator owns journal writes), the
same fail-closed mapping policy (`AccountResolver` throws if a code is unmapped, `build()`
has no default arm).

### 15.1 Lifecycle boundary (§01–§04)

`PO → GoodsReceipt → Inventory → GRNI → SupplierInvoice → Payable → Payment → Settlement → Statement`
is the sole supplier path. No competing engine, no duplicate liability:

- **Inventory** remains owned by `InventoryEngine` (moving weighted-average cost). The
  financial posting that mirrors a receipt only reflects the acquisition — it never
  re-issues stock or fabricates cost.
- **GRNI (2020)** is created once per accepted goods receipt, inside the
  `PostGoodsReceipt` transaction, by `SupplierLedger::onGoodsReceiptPosted()`. Zero-cost
  receipts simply skip — the guard "never invent an acquisition cost" (§05) is enforced
  both at the ledger boundary and at the posting rule.
- **Supplier payable (2010)** is created at **invoice recognition**, never at submission
  or approval. `SupplierPayable.supplier_invoice_id` is UNIQUE (§10) so a recognized
  invoice has at most one payable row.
- **Supplier payment (V8.2.3 §12 / §13)** is the only document that moves cash; each
  confirmation posts exactly once (idempotent through `source_event_id`).

### 15.2 Chart of accounts (§03)

Two new accounts extend the seeded plan; everything else reuses V8.1 codes:

| Code | Key                | Class     | Parent | Purpose                                                       |
|------|--------------------|-----------|--------|---------------------------------------------------------------|
| 1120 | `supplier_advance` | Asset     | 1100   | Prepayments / credits outstanding to a supplier               |
| 2020 | `grni`             | Liability | 2000   | Goods received not yet invoiced (accrued purchase liability)  |

Existing `1210` inventory, `2010` payable, `1010` cash, `1020` bank stay authoritative —
no new payable group, no shadow cash account.

### 15.3 Posting rules (§09 / §10 / §13 / §14 / §16)

Six new `FinancialPostingType` cases, each backed by a genuine rule in
`App\Services\Finance\Integration\PostingRules` (no placeholder, no default arm):

| Type                            | Debit                        | Credit                     | Notes                                                          |
|---------------------------------|------------------------------|----------------------------|----------------------------------------------------------------|
| `goods_receipt_recognized`      | inventory (1210)             | GRNI (2020)                | Fires once per receipt, at cumulative accepted cost.           |
| `supplier_invoice_recognized`   | GRNI + inventory adjustment  | payable (2010)             | GRNI + adjustment **must** equal total; fails closed otherwise.|
| `supplier_payment_confirmed`    | payable (2010)               | cash \| bank (1010 \| 1020) | Only for the allocated slice; `method_code` picks settlement. |
| `supplier_advance_recorded`     | supplier_advance (1120)      | cash \| bank (1010 \| 1020) | Unallocated remainder of a confirmed payment.                 |
| `supplier_advance_allocated`    | payable (2010)               | supplier_advance (1120)     | Settlement — no new cash, no double movement.                 |
| `supplier_return_recognized`    | payable \| GRNI              | inventory (1210)             | `is_invoiced` payload flag selects the debit side.             |

Balance is guaranteed inside each rule:
`grni_minor + cost_adjustment_minor === total_minor` for the invoice posting; every other
rule is a single-pair double entry. Fail-closed `ApiException(422, 'FINANCE_*')` covers
`FINANCE_COST_MISSING`, `FINANCE_PAYLOAD_INVALID`, `FINANCE_UNBALANCED_FACTS`.

### 15.4 GRNI offset & FIFO (§06 / §10)

`SupplierLedger::applyGrniOffset()` walks eligible balances by ascending goods-receipt id,
locks each, and applies up to the outstanding residual (`received − invoiced − returned`).
Explicit line-to-receipt references (`goods_receipt_item_id`) take precedence; if a
line-level reference is absent but the invoice carries a `purchase_order_id`, the offset
falls back to any eligible open / partially-invoiced balance under that PO. Never
over-applies; never crosses suppliers.

### 15.5 Payment split (§12 / §13 / §14)

A confirmed payment fans into at most two postings:

```
allocated portion → Dr payable   (2010)  / Cr cash|bank
unallocated portion → Dr supplier_advance (1120) / Cr cash|bank
```

Cash never moves twice. Later `AllocateSupplierAdvance` settles the advance to the
payable via `Dr payable / Cr supplier_advance` — a pure settlement, not a new cash
movement. Allocation is capped by both available advance and outstanding payable so an
operator cannot drive either negative.

### 15.6 Returns (§16 / §17)

`IssueSupplierReturn` continues to own the physical stock movement. `SupplierLedger::onReturnIssued()`
adds only the financial mirror: if the receipt has been invoiced (`GrniBalance.invoiced_minor > 0`)
the debit lands on the payable; otherwise it reduces GRNI. In both cases the credit is
inventory at the historical receipt unit cost.

Supplier credits (§17) are tracked on `supplier_credits` and are available for settlement
or refund; the initial release does not add a separate `supplier_credit_issued` posting
type — the credit simply consumes the advance asset it was funded from, so it reuses
`supplier_advance_allocated`. This is a deliberate boundary: no placeholder types.

### 15.7 Statements & reconciliation (§18 / §19)

Read-only surfaces under `finance` capability:

- `GET /admin/finance/supplier-invoices` (+ `/{id}`, approve, recognize, cancel)
- `GET /admin/finance/supplier-payables` (+ `/{id}`)
- `GET /admin/finance/supplier-payments` (+ `/{id}`, confirm)
- `GET /admin/finance/supplier-grni` — outstanding GRNI balances for reconciliation
- `GET /admin/finance/supplier-statement/{supplierId}` — payables + GRNI + advances + credits roll-up
- `POST /admin/finance/supplier-advances/allocate` — explicit settlement verb

Statements aggregate the operational index (`supplier_payables` + `supplier_grni_balances`
+ `supplier_advances` + `supplier_credits`); the journal remains the source of truth. No
endpoint mutates balances directly.

### 15.8 FX boundary (§21)

V8.2.3 does **not** introduce exchange-rate revaluation or multi-currency P&L. Every
supplier document inherits its currency from the PO / invoice snapshot (AMD today);
cross-currency settlement is explicitly out of scope. `supplier_invoices` are
unique on `(supplier_id, invoice_number, currency)` so a supplier may reuse a number in
a second currency, but posting rules do not perform FX math — a future slice will add a
`supplier_fx_revaluation` posting type only when its rule genuinely exists.

### 15.9 RBAC, audit, localization & realtime (§24 / §26)

- Three new policies (`SupplierInvoicePolicy`, `SupplierPayablePolicy`,
  `SupplierPaymentPolicy`) — deny-by-default, gated on the existing `finance` capability.
- Nine new `AuditEvent` cases (`SupplierInvoiceSubmitted` / `Approved` / `Recognized` /
  `Cancelled`, `SupplierPaymentConfirmed` / `Cancelled`, `SupplierAdvanceAllocated`,
  `SupplierCreditIssued` / `Applied`); each mutation calls `event(new FinanceEvent(...))`
  inside its transaction so `RecordFinanceAudit` and the admin Reverb channel see the
  same facts.
- `lang/en/finance.php` grew the six new `posting_types` keys plus five status label
  groups (`supplier_invoice_statuses`, `supplier_payable_statuses`,
  `supplier_payment_statuses`, `grni_statuses`, `supplier_credit_statuses`). Armenian and
  Russian translations reuse English for the new keys (matching the V8.2 receivables
  convention); no invented locale content.

### 15.10 Guarantees proven by tests (§15)

`tests/Feature/SupplierAccountingContractTest.php` (14 tests / 91 assertions): a
goods-receipt posts `Dr inventory / Cr GRNI`; a zero-cost receipt posts nothing and
creates no GRNI balance; replaying the same receipt never double-posts; recognition
offsets GRNI and creates a payable with balanced debit/credit; a price variance
capitalises the delta into inventory (grni + adjustment = total); an allocated payment
debits the payable and credits bank; an unallocated payment lands as a supplier_advance
asset; a mixed payment produces two balanced entries with a single cash outflow; advance
allocation settles a payable without touching cash; allocation cannot exceed available
or outstanding; uninvoiced return reduces GRNI + inventory; invoiced return reduces
payable + inventory; admin can list supplier invoices; non-finance roles are 403 on
invoices, payables and GRNI.

Full server suite green (**127 passed / 797 assertions**); `pint` clean.

### 15.11 Still open in V8.2

Not in scope for V8.2.3: **customer return & refund accounting** (the customer-side
mirror is untouched — only supplier returns have a posting rule), **treasury / cash
registers / bank reconciliation / provider settlements / internal transfers**, **expense
management**, **FX revaluation**, **supplier credit-issued posting** (credits settle
through the advance asset today), **delivery-carrier and business-tax postings**,
**opening-balance import**, **adjustments**, **historical backfill**, and the CRM / BI /
frontend surfaces. `FinancialPostingType` remains limited to the ten cases whose rules
actually exist.

---

## 16. V8.3.1 — Treasury essentials (income / expense / internal transfers)

V8 spec §2 asked for the remaining practical finance workflows that a small
commercial team actually needs on top of the customer revenue and supplier
accounting cycles already delivered. **This tranche ships the treasury
backbone**: income / expense movements against a settlement account, internal
transfers between two FinancialAccounts, and a category dictionary that maps
every income/expense code to a real, postable chart-of-accounts leaf.

### 16.1 Scope boundary

- **In scope this tranche**: income, expense, internal transfer, category CRUD.
- **Deferred, still open**: customer return + refund accounting hooks (needs
  `ReturnEngine::complete` and `RefundEngine::executeRefund` surgery — planned
  as V8.3.2), cash-register session model, bank transaction import, opening
  balances dedicated surface, reconciliation matrix, and any external banking
  integration (kept outside the launch scope per spec §2 close).

V8.3.1 does **not** add any chart-of-accounts codes. Every FinancialCategory
must reference an existing postable `chart_of_accounts.id` (typically 6010,
6020 for expenses or 7000 / 8000 for other income & expense). If the mapping
is missing, the posting fails closed.

### 16.2 New tables

- **`financial_categories`** — code, kind (`income`|`expense`), tri-lingual
  names, `ledger_account_id` FK → `chart_of_accounts`. System rows are
  protected from code rename.
- **`financial_movements`** — one income or expense record. `direction`,
  `amount_minor`, `financial_account_id` (the settlement side), `category_id`,
  `occurred_at`, optional `counterparty` / `notes` / `attachment_ref`,
  `status` (`recorded` | `voided`), nullable `idempotency_key` unique.
- **`financial_transfers`** — pending / posted / cancelled rows carrying
  `from_account_id`, `to_account_id`, `amount_minor`, `occurred_at`.

Migration `2026_12_17_004700_create_treasury_and_crm_tables.php` also creates
the CRM scaffold (`customer_notes`, `customer_tags`, `customer_tag_user`,
`customer_followups`) and adds nullable `segment`, `lifecycle_stage`,
`manager_id`, `last_contacted_at` columns to `customer_profiles`.

### 16.3 New posting types

| Type | Dr | Cr | Payload keys |
| --- | --- | --- | --- |
| `income_recorded` | settlement (cash 1010 \| bank 1020) | category ledger | `amount_minor`, `category_ledger_id`, `settlement_ledger_id`, `currency`, `movement_id` |
| `expense_recorded` | category ledger (6010 \| 6020 \| 8000) | settlement | same shape as income |
| `internal_transfer_executed` | destination settlement | source settlement | `amount_minor`, `from_ledger_id`, `to_ledger_id`, `currency`, `transfer_id` |

Source-event-id patterns: `mov:<movementId>:income|expense|void`,
`xfer:<transferId>:posted`. Coordinator-level idempotency prevents any replay
from double-posting. Voiding books a **compensating entry under a different
source_event_id** — never deletes the original journal entry, never mutates
immutable postings.

### 16.4 `TreasuryLedger` — sole write path

`App\Services\Finance\Integration\TreasuryLedger` is the only class that
enqueues `IncomeRecorded` / `ExpenseRecorded` / `InternalTransferExecuted`
jobs. Its three public methods:

- `recordMovement(FinancialAccount, FinancialCategory, direction, amount, occurred_at, ?actor, data)`
  — validates direction against category kind, verifies both ledgers are
  mapped, and short-circuits on a stable `idempotency_key`.
- `voidMovement(FinancialMovement, actor, reason)` — flips status, appends
  the reason into `notes`, enqueues the compensating entry. Never deletes.
- `postTransfer(FinancialTransfer, actor)` — only moves `pending → posted`;
  rejects same-account transfers and unmapped ledgers before enqueue.

### 16.5 Admin API

All routes sit under `admin/finance/*`, gated by `can.permission:finance` and
`TreasuryPolicy` (`viewAny` / `view` / `create` / `update` / `void` / `post` /
`cancel`). Non-finance roles get **403**.

```
GET    /api/v1/admin/finance/treasury/movements[?direction&category_id&account_id&status&from&to]
POST   /api/v1/admin/finance/treasury/movements
GET    /api/v1/admin/finance/treasury/movements/{id}
POST   /api/v1/admin/finance/treasury/movements/{id}/void
GET    /api/v1/admin/finance/treasury/transfers[?status&account_id&from&to]
POST   /api/v1/admin/finance/treasury/transfers
POST   /api/v1/admin/finance/treasury/transfers/{id}/post
POST   /api/v1/admin/finance/treasury/transfers/{id}/cancel
GET    /api/v1/admin/finance/treasury/categories[?kind]
POST   /api/v1/admin/finance/treasury/categories
PATCH  /api/v1/admin/finance/treasury/categories/{id}
```

### 16.6 Localization

`lang/en/finance.php` carries the three new `posting_types.*` keys. V8.3.1
also **closes the V8.2.3 gap**: `lang/hy/finance.php` and `lang/ru/finance.php`
now include the full `posting_types` block covering the customer revenue
cycle, the six V8.2.3 supplier cases, and the three V8.3 treasury cases, plus
`supplier_invoice_statuses`, `supplier_payable_statuses`,
`supplier_payment_statuses`, `grni_statuses`, and `supplier_credit_statuses`.
This was explicitly listed in V8 spec §6.

### 16.7 Test guarantees

`tests/Feature/TreasuryContractTest.php` (8 tests / 28 assertions):

- income books Dr bank / Cr category (7000) at the exact minor amount,
- expense books Dr category (6010) / Cr cash (1010),
- a stable `idempotency_key` returns the original movement, never re-enqueues,
- `voidMovement` leaves the original `recorded` entry untouched and posts the
  compensating reversed-direction entry,
- `postTransfer` moves pending → posted and books Dr destination / Cr source,
- a `pending` transfer emits **zero** posting jobs until explicitly posted,
- HTTP `POST admin/finance/treasury/movements` returns 201 for a finance actor
  and creates the row + journal entry,
- a customer-role caller receives 403 on every treasury surface.

Full server suite: **135 passed / 825 assertions** (up from V8.2.3's 127 /
797). `pint` clean.

### 16.8 Still open

Deferred to the next tranches: **customer return + refund accounting**,
**reports HTTP surface** (Section 4 of the V8 spec), **CRM actions +
controllers + routes** (models and migration landed; RBAC + policy registered
but the HTTP surface is still open), **opening balances** dedicated tool,
**reconciliation matrix**, **authorized corrections** UI, and all of **§5
admin-panel React pages** + **§6 mock removal** + **executive dashboard**.

---

## 17. V8.3.2 — Customer refund/return accounting, CRM surface, reports

### 17.1 Scope boundary

Closes the §2 refund/return gap, ships the §3 CRM HTTP surface and the §4
reporting surface on top of the already-authoritative engines. Out of scope by
decision (spec §2 "keep advanced things out"): FX revaluation, statutory
ledgers, external bank feeds, cash-register session shifts.

### 17.2 Posting types (rules live in `PostingRules`)

| Type | Debit | Credit | Source event id |
| --- | --- | --- | --- |
| `customer_refund_issued` | 4010 merchandise part, 4020 delivery part, 2110 tax part, 2120 un-recognized part | 1010 cash \| 1020 bank (full amount) | `refund:{id}:executed` |
| `customer_return_restocked` | 1210 inventory (historical cost) | 5000 COGS | `rma:{id}:restock:{cost}` |

Guards: the refund rule throws `FINANCE_UNBALANCED_FACTS` unless the four debit
parts are non-negative and sum exactly to `amount_minor`; the restock rule
throws `FINANCE_COST_MISSING` on zero/unknown cost (§08 — never fabricate).

### 17.3 Reversal derivation (`ReceivableLedger`)

`onRefundExecuted()` locks the receivable and splits the refund as
`revenuePart = min(amount, recognized_minor - refunded_minor)` and
`advancePart = amount - revenuePart`, then apportions the revenue part across
4010/4020/2110 in the receivable's own recognized mix (merchandise absorbs the
rounding residual). `refunded_minor` is a monotonic high-water mark: cumulative
refunds can never reverse more revenue than was recognized. Settlement leaf
mapping: `manual_cash` → cash, everything else → bank (documented boundary).

`onReturnRestocked()` emits one aggregate COGS reversal per RMA keyed by the
running cost total, so replays at the same cumulative cost are idempotent.

### 17.4 Write paths

- `RefundEngine::executeRefund()` → ledger hook inside its transaction. Only
  the succeeded execution posts; approval alone moves nothing (§39).
- `RestockReturnItems` (new action, `POST /admin/returns/{return}/restock`) →
  `InventoryEngine::apply(..., MovementType::CustomerReturn, ...)` at the
  order-item `cost_minor` snapshot with `rma:{id}:disp:{n}` inventory
  idempotency keys, marks `return_dispositions.restocked_at`, then the ledger
  hook. Stock and ledger both stay single-writer.

### 17.5 CRM HTTP surface (`/api/v1/admin/crm`, `customers` grant)

Notes `customers/{id}/notes` (+`/pin`), tags `tags` +
`customers/{id}/tags/{tag}`, follow-ups `followups` (+`/pin`-style lifecycle
via PATCH status `completed|cancelled` → `completed_at`), profile PATCH
`customers/{id}/profile` (segment / lifecycle_stage / manager_id / company /
tax id). Policies: `CustomerCrmPolicy` (deny-by-default; authors own their
notes, `customers.manage` edits anything; system tags need manage).

### 17.6 Reports (`/api/v1/admin/finance/reports`, `finance` grant)

All inclusive `?from=&to=` (default month-to-date), integer minor units,
aggregated from real rows only: `sales`, `profit`, `cash-flow`,
`customer-debts`, `supplier-debts`, `inventory-value`, `best-sellers`,
`product-profitability`, `customer-stats`. Honest-zero rules: inventory value
uses weighted-average cost and reports 0 for unverified SKUs; product margins
flag `costed: false` instead of inventing a cost; `net_operating_profit_minor`
only combines recognized revenue/COGS with recorded treasury income/expense.

### 17.7 Schema delta

`customer_receivables.refunded_minor` (high-water) and
`return_dispositions.restocked_at` / `restocked_movement_id` — additive only,
reversible down().

### 17.8 Test guarantees

`CustomerRefundCrmContractTest` (9 tests) pins: proportional revenue+tax
reversal, advance-only reversal with zero revenue touched, the cumulative
over-reversal cap, restock Dr/Cr at historical cost + unknown-cost skip, note
capture with contact stamp, follow-up overdue filter + completion, RBAC denial
of CRM/reports to customer accounts, and the `profit` / `cash-flow` report
aggregates (voided movements excluded). Full suite **144 passed / 873
assertions**.

### 17.9 Still open

Cash-register shift sessions, bank-statement import + reconciliation, opening-
balance import tool, actual per-shipment carrier expense capture (manual
expense movement today). Frontend §5/§6 integration and the executive dashboard
were delivered in V8.3.3 — see §18.

## 18. V8.3.3 — Admin frontend integration (treasury, reports, CRM)

The client consumes the §2–§4 surface without owning any of its arithmetic.

### 18.1 Transport is backend-native, never hybrid

`client/src/services/http/financeV83Transport.ts` exposes `api.financeV83Api` and
`api.crmApi`. The IndexedDB demo has no treasury ledger, no posted journal and no
follow-up queue, so there is nothing honest to fall back to:

- demo transport → every method rejects `501 NOT_IMPLEMENTED` and each screen
  renders an explicit "this section works only against the server" notice;
- http transport → a request failure is an error state with a retry, never a
  silent swap to mock rows.

`minor.ts` is the only conversion point (integer minor units → displayable dram).
Screens render server totals verbatim; `null` becomes `—`, never `0֏`.

### 18.2 Surfaces

| Route | Endpoints | Notes |
|---|---|---|
| `/admin/finance/treasury` | `treasury/movements`, `treasury/transfers`, `treasury/categories`, `finance/accounts`, `treasury/balances` | void posts a compensating movement; account position shows the server's own labelled index + note |
| `/admin/finance/reports` | the nine `/finance/reports/*` + `receivables` / `payables` | inclusive `from`/`to`; only the active tab mounts its query |
| `/admin/crm/followups` | `/crm/followups` (+ `/crm/customers` picker) | overdue is server-derived, never recomputed from the browser clock |
| `/admin/customers/:id` | `/crm/customers/{id}/…` notes, tags and profile + `/crm/tags` | mounted only for a customer with a numeric `users.id` |
| `/admin` (dashboard) | profit, cash-flow, inventory-value, customer-debts, supplier-debts, customer-stats | current-month range, links into the three pages above |

### 18.3 Server additions in this pass

- `GET /api/v1/admin/crm/customers` — role-backed customer directory under the
  `customers` grant, so CRM pickers can offer ids that exist on the server
  instead of demo records.
- `GET /api/v1/admin/crm/customers/{id}/profile` — now returns `order_count` and
  `lifetime_value_minor` from real non-cancelled order rows (the same aggregation
  rule as the §4 customer report); no stored metric, nothing estimated.

### 18.4 Verification

Client `AdminV83Surfaces.test.tsx` pins the demo-mode notice (no table, no dram
glyph), the loud transport rejection and the backend-mode render path. Server
`CustomerRefundCrmContractTest` (11 tests) pins the directory role rule and the
profile aggregation. Client: 378 tests / 44 files, tsc + guards clean. Server:
146 passed / 882 assertions, pint clean.
