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

- **No automatic commerce postings yet.** V8 ships the accounting *core* — the
  engine, chart, settlement accounts, periods, journal and admin API. The
  domain-originated postings (receivables/payables, COGS recognition, revenue
  recognition from order/payment/refund/procurement events, §08–§16) are a later
  increment and are **not** claimed here. The `JournalSourceDomain` enum and the
  `source_record_*` stamps reserve those seams today.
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

Full server suite green (**92 passed / 582 assertions**); `pint` clean. en/hy/ru
parity for `finance.php`.
