# LUMEX Backend Architecture — V4 Suppliers & Procurement

This document describes the **procurement domain as actually implemented** in
Backend V4. It complements (does not replace) the V1 foundation conventions in
[ARCHITECTURE.md](./ARCHITECTURE.md), reuses the V2 identity/RBAC/audit/
localization plumbing, and is the sibling of
[INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) — the two together are
the V4 slice. Where a rule here differs from a generic default, the rule here
wins for the procurement domain.

Reference spec: `LUMEX BACKEND V4 — INVENTORY, WAREHOUSES, SUPPLIERS & PROCUREMENT`
(§14–§20 / §23–§26). Balances, the movement ledger, transfers, counts and
availability are documented in [INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md).

---

## 1. Scope & boundaries

V4 procurement turns the stocked catalogue into a **buyable** one: supplier
master data, supplier↔sellable mappings, a purchase-order lifecycle with an
exact commercial snapshot, goods receipts that post real stock through the
inventory engine, supplier returns, and a threshold-driven replenishment plan.

What V4 procurement deliberately does **not** own:

- **Payments, invoices and accounting entries.** POs carry subtotal / discount /
  tax / shipping / total as frozen minor-unit columns; no payment schedule,
  credit note or ledger posting is produced (§16 / §18). Finance is a later phase.
- **Balance writes.** Goods receipts and supplier returns never touch
  `inventory_balances` directly — every quantity lands as an engine movement
  ([INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) §5).
- **Fabricated commercial data.** Supplier names, tax ids, lead times, MOQs and
  purchase prices are recorded only as an authorized operator supplies them; an
  absent value is rejected or omitted, never invented (§14 / §15 / §20).
- **Frontend application code.** V4 preserves the response shapes the existing
  `client/src/services` consume and adds clean camelCase contracts for the new
  screens; the browser never recomputes a PO total or an authoritative cost.

Laravel 12, PHP 8.5, MySQL 8.4, Redis 7.4, Sanctum, Reverb. No new frameworks,
no duplicate Docker services.

---

## 2. Layering

Procurement follows the same thin-controller flow as inventory, with a shared
math concern:

```
Route (can.permission:*) → Form Request → Controller → Action → Models
                                          │            └→ InventoryEngine (receipts/returns only)
                                          └→ event → audit listener + Reverb broadcast
                                                     + post-commit cache invalidation
```

- **Actions** (`app/Actions/Procurement`) own every invariant — dedup, lifecycle,
  versioning, cost snapshot — and run inside `DB::transaction` (or
  `InventoryEngine::run()` where a balance moves). They then emit one after-commit
  audited event and bust caches.
- **`App\Actions\Procurement\Concerns\PurchaseOrderMath`** is the single source of
  PO arithmetic: `lineTotalMinor()` and `documentTotals()` compute integer minor
  units with bcmath (`App\Support\Qty`), rounding half-up — never floating point.
  Discount over subtotal → `DISCOUNT_OVER_SUBTOTAL`; a negative result →
  `NEGATIVE_TOTAL`. Taxes stay their own header line; nothing sums twice.
- **Controllers** (`app/Http/Controllers/Api/V1/Admin`) authorize via Policies,
  hand off to an Action, and serialize through Resources. No raw model is returned,
  so confidential purchase prices and cost snapshots cannot leak.
- Reused write concern: procurement Actions use the inventory
  `RecordsInventoryMutation` trait so auditing, broadcast and cache-busting stay
  identical across the V4 slice.

---

## 3. Data model (9 tables)

All tables follow `DATABASE_CONVENTIONS.md`: InnoDB, `utf8mb4`, integer
`bigIncrements` ids, snake_case columns, integer minor-unit money, exact
`decimal(14,3)` quantities, `version` for concurrency, and audit FKs.

### Supplier master (§14 / §15)

| table | key | purpose |
|---|---|---|
| `suppliers` | id, unique `name_key`, unique `tax_id` (nullable), unique `code` | `name`, `legal_name`, `tax_id`, `registration_info`, `country_code`, address/phone/email/website, `payment_terms`, `default_currency`, `lead_time_days_min/max`, `is_active`, `notes`, `version`, `created_by`/`updated_by`, soft deletes |
| `supplier_contacts` | id, FK → suppliers (cascade) | `name`, `role`, phone/email, `is_primary`, `note`. Wholesale-replaced on each upsert; at most one primary |
| `supplier_products` | id, unique (supplier_id, sellable_type, sellable_id) | the sellable↔supplier mapping: `supplier_sku`, `supplier_model`, `purchase_price_minor` (confidential), `currency`, `min_order_qty`, `package_qty`, `lead_time_days`, `is_active`, `is_preferred`, `last_purchased_at`, `last_purchase_price_minor`, `version` |

`name_key` is a lowercase dedup key (`Supplier::makeNameKey`) so a case-insensitive
duplicate name is refused even though `tax_id` may be NULL (MySQL allows multiple
NULLs in a unique index). `supplier_products` carries its own `(sellable_type,
sellable_id)` identity pair (§04) so one LUMEX sellable can have many suppliers
while supplier SKUs stay supplier-specific.

### Documents (§16 / §17 / §18)

| table | key | purpose |
|---|---|---|
| `purchase_orders` | id, unique `po_number` | `supplier_id`/`warehouse_id` (destination, restrict), `status` enum, `order_date`/`expected_date`, `currency`, `exchange_rate` (snapshot at approval), `subtotal/discount/tax/shipping/total_minor`, actor + timestamp per lifecycle step, `cancellation_reason`, `version`, soft deletes |
| `purchase_order_items` | id, unique (po_id, sellable_type, sellable_id) | `supplier_product_id`, sellable pair + redundant `product_id`/`variant_id`, `qty_ordered`, `qty_received` (updated by receipts only), `unit_price_minor` (frozen snapshot), `discount_minor`, `tax_rate`, `line_total_minor` |
| `goods_receipts` | id, unique `receipt_number`, unique `idempotency_key` | `purchase_order_id`, `warehouse_id`, `status` (`posted/cancelled`), `supplier_delivery_ref`, `received_at`/`received_by`, cancellation columns |
| `goods_receipt_items` | id, FK → PO item (restrict) | `qty_received`, `qty_accepted` (**only accepted goods move stock**), `qty_rejected`, `unit_cost_minor` (cost snapshot from the PO), `rejection_reason` |
| `supplier_returns` | id, unique `return_number`, unique `idempotency_key` | `supplier_id`, `warehouse_id`, `goods_receipt_id` (original ref), `status` (`issued/cancelled`), `reason`, `issued_by`/`issued_at` |
| `supplier_return_items` | id, FK → goods_receipt_item | sellable pair, `quantity` (capped by eligible received), `reason` |

Document numbers are sequence-derived via `App\Support\DocumentNumbers::next()` —
`PO-YYYYMM-####`, `GR-YYYYMMDD-####`, `SR-YYYYMMDD-####` — never client-supplied.

---

## 4. Supplier & supplier-product invariants (§14 / §15)

- **`UpsertSupplier`** requires a name (`SUPPLIER_NAME_REQUIRED`), enforces the
  lowercase `name_key` uniqueness (`SUPPLIER_NAME_TAKEN`) and the verified-tax-id
  uniqueness (`SUPPLIER_TAX_ID_TAKEN`) checked against soft-deleted rows too.
  Contacts are replaced wholesale and only one survives as `is_primary`. Nothing
  is inferred — a blank field stays null.
- **`DeleteSupplier`** refuses while the supplier still has purchase-order history
  (FK `restrictOnDelete` + an explicit guard → `SUPPLIER_HAS_HISTORY`, HTTP 409);
  otherwise it soft-deletes.
- **`UpsertSupplierProduct`** upserts the unique (supplier, sellable) row rather
  than duplicating it; purchase price parses to minor units (`INVALID_PRICE`), MOQ
  cannot be negative, and **at most one active mapping per sellable keeps
  `is_preferred`** — setting a new preferred source clears the others. Purchase
  prices are confidential: they never appear on a public response and never alter
  a product's selling price.

---

## 5. Purchase-order lifecycle (§16)

```
draft → pending_approval → approved → ordered → partially_received → received → closed
   └──────────────── cancel (until goods arrive) ────────────────┘
```

One authorized endpoint per verb (`POST {id}/submit|approve|order|cancel|close`),
never a free-form status edit. `PurchaseOrderStatus` encodes the guards:
`isEditable()` (draft, pending_approval) gates line edits; `isReceivable()`
(approved, ordered, partially_received) gates receipts; `canCancel()` allows cancel
until goods start arriving; `isTerminal()` (cancelled, closed) is final.

- **`CreatePurchaseOrder`** drafts lines with explicit commercial data; when a unit
  price is omitted it copies the recorded supplier-product price, and when neither
  exists it refuses (`PO_LINE_PRICE_REQUIRED`) rather than invent a figure. Totals
  are computed exactly via `PurchaseOrderMath`. A draft moves no stock.
- **`UpdatePurchaseOrder`** only touches an editable PO; re-deriving lines re-runs
  the same total math and bumps the version.
- **`ApprovePurchaseOrder`** is the **commercial snapshot point**: from approval the
  lines, prices and totals are frozen and receipts post against them, never
  re-reading supplier prices. An exchange rate is stored **only** when an explicit,
  verified rate is supplied (`INVALID_EXCHANGE_RATE` on a malformed or ≤0 value) —
  it is never fetched over the network inside the transaction. Approval is also the
  only moment the outstanding quantity becomes **informational** `incoming_qty` on
  the balance (`adjustIncoming`), which is deliberately excluded from availability.
- **`MarkPurchaseOrderOrdered`**, **`CancelPurchaseOrder`** and **`ClosePurchaseOrder`**
  walk the remaining transitions, each guarding state + version.

---

## 6. Goods receipt (§17)

**`PostGoodsReceipt`** posts stock through the engine and is partial- and
multi-receipt-first-class:

1. A client `idempotencyKey` that matches an existing receipt replays it (no
   double-post); otherwise the PO is locked and its version guarded, and a
   non-receivable PO is refused (`PO_NOT_RECEIVABLE`, 409).
2. Each line resolves to a PO item (`PO_LINE_NOT_FOUND`); received must be positive
   (`ZERO_QUANTITY`), accepted + rejected cannot be negative (`RECEIPT_QTY_INVALID`),
   and accepted cannot exceed the item's `outstandingQty()` (`OVER_RECEIPT`, 422).
3. Only **accepted** units move stock — a `goods_receipt` movement per line under the
   deterministic key `receipt:{id}:item:{itemId}`, carrying the frozen PO unit cost so
   the moving weighted average is fed by verified inbound. Rejected quantities are
   recorded with a reason and stay off the balance. Acceptance settles the
   informational `incoming_qty`.
4. The PO advances to `partially_received` or `received` based on the recomputed
   outstanding total.

`CancelGoodsReceipt` reverses the posted movements through the engine (compensating
rows) rather than deleting history, and restores the PO/expectation state.

---

## 7. Supplier return (§18)

**`IssueSupplierReturn`** moves goods back out of a warehouse as one
`supplier_return` movement per accepted receipt line, negated. Eligibility is
capped at `qty_accepted − already_returned` across live returns (returning more than
was accepted → `RETURN_NOT_ELIGIBLE` / `RETURN_OVER_ELIGIBLE`); costs ride the
original receipt snapshot. `CancelSupplierReturn` reverses via the engine. Refunds,
credit notes and supplier payments are explicitly **not** produced — the return only
keeps the receipt reference future financial reconciliation will need.

---

## 8. Cost valuation (§19)

Unit costs are **snapshots, never live lookups**. The PO freezes
`unit_price_minor` per line at approval; a goods receipt copies that value into
`goods_receipt_items.unit_cost_minor` and hands it to the engine, which folds it
into the balance moving weighted average on positive inbound only
([INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) §5.5). Outbound never
re-prices. The moving average (`avg_cost_minor`) and per-movement cost are
confidential and render only for a `products.costPrice` holder (§24).

---

## 9. Replenishment & low-stock monitoring (§20)

`App\Services\Procurement\ReplenishmentService` derives suggestions **only from
recorded facts** — configured thresholds on balance rows, actual ledger history in
the lookback window, and open POs. There are no sales forecasts and no automatic
POs; the planner proposes a quantity and a human buyer decides.

- `plan()` (`GET inventory/planning`) is threshold-driven: a product qualifies only
  when its summed available ≤ a configured `reorder_qty`/`min_stock_qty`; the demand
  term uses recorded `stock_issue` + `reservation_consumed` movements over the window;
  a recorded MOQ is respected; lead time comes only from a verified supplier-product.
  Rows without a threshold are **omitted**, never assigned an invented default;
  uninitialized inventory is skipped rather than faked as zero-everywhere. Output is
  `{items, assumptions}`.
- `lowStock()` (`GET inventory/low-stock`) surfaces out-of-stock rows even without a
  threshold (zero available is a fact) but marks unconfigured items distinctly rather
  than silently calling them "low".

---

## 10. Confidentiality (§14 / §15 / §24)

Supplier data and purchase prices are private end-to-end:

1. **No public surface** reads `suppliers`, `supplier_contacts`, `supplier_products`,
   purchase orders or receipts — the routes are all `auth:sanctum` admin-only and the
   public catalog never joins these tables.
2. Purchase prices and cost snapshots render only through admin Resources and only for
   a `products.costPrice` holder; the frontend never receives a cost it must hide.
3. **Audit redacts amounts**: PO create/approve record only that a draft "has value"
   (`priced`), supplier-product updates record only that a price exists, and supplier
   contact changes record only that the (staff-only PII) contact block changed — never
   the numbers or the personal detail.
4. Cost/price never enters a cache projection or a broadcast payload.

---

## 11. HTTP surface

All under `/api/v1/admin/*`, `auth:sanctum` + `active`, grouped by capability:

| resource | capability | endpoints |
|---|---|---|
| suppliers | `suppliers` | list / create / show / update / delete (soft-delete or 409 `SUPPLIER_HAS_HISTORY`) |
| supplier-products | `suppliers` | list / create-or-update / update / delete |
| purchase orders | `purchases` (+ `purchases.manage` for approve/close) | list / create / show / update / `submit` / `order` / `cancel` / `approve` / `close` / `POST {id}/receipts` / `GET {id}/receipts` |
| goods receipts | `purchases` (+ `purchases.manage` for cancel) | list / show / `POST {id}/cancel` |
| supplier returns | `returns` (V2 grant) | list / create / show / `POST {id}/cancel` |

Each write authorizes through its Policy (approval, receipt cancellation and closing
additionally require `purchases.manage`) and audits inside its Action. Envelopes use the
shared `PaginatedResource` (`{items,page,pageSize,total,totalPages}`); supplier and
PO-receipt lists are `{items}`; planning is `{items, assumptions}`. Request bodies are
camelCase **except** `UpsertSupplier`, whose body uses snake_case columns
(`legal_name`, `default_currency`, `lead_time_days_min/max`, …) with `contacts.*.isPrimary`
kept camel.

---

## 12. Realtime & caching (§25 / §24)

Procurement mutations reuse the inventory write concern: after commit they emit
`InventoryChangedEvent` (`inventory.changed`, admin channel) and
`StockChangedEvent` (storefront availability refetch) where a balance moved, and bust
the `supplier`, `purchase`, `availability`, `lowstock`, `product` and `filters` cache
families. PO-only changes (draft/create) invalidate just `purchase` since no stock or
availability moved. Payloads carry ids + invalidation hints only — never costs,
amounts or supplier PII — so the SPA refetches authoritative numbers.

---

## 13. Permissions & localization (§22 / §23 / §30)

Master data runs under `suppliers`, buying under `purchases`, and the privileged
transitions under `purchases.manage`; supplier returns reuse the V2 `returns` grant
(all extended in `App\Enums\Permission` and granted by `RolesAndPermissionsSeeder`;
cost visibility additionally needs `products.costPrice`). Machine error codes are
stable and language-independent; human messages resolve from
`lang/{hy,ru,en}/procurement.php` (`errors.*`, `purchase_order_statuses.*`,
`receipts.*`, supplier/return labels) with identical key sets across the three locales.
Armenian is the primary storefront locale with English as the framework fallback.

---

## 14. Verification

`cd server && php artisan test` includes `tests/Feature/ProcurementContractTest.php`
covering: supplier create/update plus the duplicate-name guard (422
`SUPPLIER_NAME_TAKEN`) and delete-refused-with-history (409 `SUPPLIER_HAS_HISTORY`);
the full PO lifecycle (draft → pending_approval → approved → ordered); a goods receipt
that posts stock and cost and drives the PO to `received`; over-receipt refused (422
`OVER_RECEIPT`); a receipt against a not-yet-receivable draft PO refused (409
`PO_NOT_RECEIVABLE`); and permission gating. These tests, together with
`InventoryContractTest`, verified the four real V4 fixes recorded in
[INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) §15.
