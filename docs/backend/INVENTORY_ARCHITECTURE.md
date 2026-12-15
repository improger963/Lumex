# LUMEX Backend Architecture — V4 Inventory & Warehouses

This document describes the **inventory domain as actually implemented** in
Backend V4. It complements (does not replace) the V1 foundation conventions in
[ARCHITECTURE.md](./ARCHITECTURE.md), reuses the V2 identity/RBAC/audit/
localization plumbing, and builds on the V3 catalog entities documented in
[CATALOG_ARCHITECTURE.md](./CATALOG_ARCHITECTURE.md). Where a rule here differs
from a generic default, the rule here wins for the inventory domain.

Reference spec: `LUMEX BACKEND V4 — INVENTORY, WAREHOUSES, SUPPLIERS & PROCUREMENT`
(§06–§13 / §21–§27). Suppliers, purchase orders, goods receipts and replenishment
are documented separately in [PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md).

---

## 1. Scope & boundaries

V4 turns the catalog into a **stocked, sellable** catalogue: a physical-warehouse
ledger with an append-only movement history, per-warehouse balances, availability,
reservations, manual adjustments, inter-warehouse transfers, cycle counts, opening
imports, and public availability that the storefront can trust.

What V4 deliberately does **not** own:

- **Money math beyond a moving cost snapshot.** V4 stores a per-balance moving
  weighted-average cost (`avg_cost_minor`) fed only by verified inbound; the
  purchase-order totals and cost valuation live in the procurement layer
  ([PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md) §16–§19).
- **Order fulfilment orchestration.** V2 orders may *reserve* stock, but the
  reservation primitives here are domain-owned and idempotent; V4 never reaches
  into the order state machine.
- **Frontend application code.** V4 preserves the response shapes the existing
  `client/src/services` already consumes and adds clean camelCase contracts for
  the new screens; no authoritative quantity is ever computed in the browser.

Laravel 12, PHP 8.5, MySQL 8.4, Redis 7.4, Sanctum, Reverb. No new frameworks, no
duplicate Docker services, no invented locations or fabricated stock.

---

## 2. Layering

Inventory follows the project-wide thin-controller flow, with one addition — every
balance mutation is funnelled through a single engine:

```
Route (can.permission:*) → Form Request → Controller → Action → InventoryEngine → Models
                                          │
                                          └→ event → audit listener + Reverb broadcast
                                                     + post-commit cache invalidation
```

- **`App\Services\Inventory\InventoryEngine` is the ONLY writer of balances and
  movements.** Actions (AdjustStock, transfers, counts, receipts, reservations)
  call `apply()` / `reverse()` / `adjustIncoming()`; no Action mutates
  `inventory_balances` directly. This is what makes availability trustworthy and
  the ledger complete.
- **Controllers** never touch Eloquent writes; they authorize via Policies, hand
  off to an Action, and serialize through Resources.
- **Actions** own lifecycle invariants and versioning, run inside
  `InventoryEngine::run()` (a transaction with deterministic row locking), then
  emit an after-commit audited event and bust caches.
- **Resources** are the only serialization path; the moving cost and per-movement
  unit cost render only for a `products.costPrice` holder (§24).

### 2.1 Cross-cutting write concern

`App\Actions\Inventory\Concerns\RecordsInventoryMutation` is used by every write
Action and provides:

- `emit()` — one `CatalogEvent` carrying the audit record + broadcast hint +
  changed fields + actor + `lumex_request_id`.
- `publishInventory()` / `publishAvailability()` — emit `InventoryChangedEvent`
  (`inventory.changed`) and `StockChangedEvent` (storefront availability) so the
  SPA refetches instead of recomputing.
- `invalidateInventory()` — bump the `availability`, `lowstock`, `product` and
  `filters` cache families **after commit**.
- `guardVersion()` / `bumpVersion()` — optimistic concurrency (409
  `VERSION_CONFLICT`).

---

## 3. Sellable identity (§04)

Every inventory row addresses exactly one unambiguous sellable through the
`(sellable_type, sellable_id)` pair — `product` for a variant-less product,
`variant` for a specific variant. `App\Services\Inventory\SellableItems::resolve()`
turns that pair into the model, its `product_id`, optional `variant_id` and its
`unit`, and is the single source of truth for "what can hold stock". The redundant
`product_id` / `variant_id` FKs are kept in lockstep by the engine so joins and
referential integrity stay cheap. A product that owns variants must never hold
balances itself — the engine refuses it.

`sellable_id` mirrors `product_id`/`variant_id`; it is **not** a foreign key, so a
polymorphic inventory row can address either table without a nullable-FK maze.

---

## 4. Data model (9 tables)

All tables follow `DATABASE_CONVENTIONS.md`: InnoDB, `utf8mb4`, integer
`bigIncrements` ids (except the ledger), snake_case columns, integer minor-unit
money, exact `decimal(14,3)` quantities, `version` for concurrency, and audit FKs.

### Core (§06 / §08)

| table | key | purpose |
|---|---|---|
| `warehouses` | id | `code` (unique), `name`, address/phone/email, `is_active`, `is_default`, `notes`, `version`, `created_by`/`updated_by` |
| `inventory_balances` | id, unique (sellable_type, sellable_id, warehouse_id) | `on_hand_qty`, `reserved_qty`, `incoming_qty`, `reorder/min/max`, `avg_cost_minor` (confidential), `currency`, `cost_verified_at`, `version`. `available` is **derived** (`on_hand - reserved`), never stored |
| `inventory_movements` | **uuid** PK | append-only ledger: `type` enum, `is_physical`, signed `quantity`, before/after `on_hand` & `reserved`, `unit_cost_minor` + `currency` snapshot, `reference_type`/`_id`/`_number`, `actor_id`, `reason`, `note`, `idempotency_key` (unique). No `updated_at` |
| `inventory_reservations` | id | fenced holds: `quantity`, `status` (`active/released/consumed/expired`), `reference_type`/`_id`, `held_by`, `expires_at`, `version` |
| `inventory_adjustments` | id | authorized manual movement record: signed `delta_qty`, `reason` enum, `document_path`, `movement_id` (uuid FK → ledger), `actor_id`, `idempotency_key` (unique) |

### Workflows (§12 / §13)

| table | purpose |
|---|---|
| `inventory_transfers` | `reference_number` (TR-…, derived), `from/to_warehouse_id`, `status` enum, actor + timestamp per lifecycle step, `cancellation_reason`, `version` |
| `inventory_transfer_items` | per line: sellable, `requested_qty`, `dispatched_qty`, `received_qty`. **In-transit = dispatched − received** and lives only here — never a balance |
| `inventory_counts` | `reference_number` (IC-…), `warehouse_id`, `scope` (`full/selected`), `status` enum, actor + timestamp per step, `version` |
| `inventory_count_items` | `expected_qty` (snapshot at count time), `counted_qty`, `difference_qty`, optional `adjustment_id`. The count tables **never mutate balances** — variance posts exclusively through the adjustment engine |

`InventoryMovement` uses a UUID primary key (`$incrementing = false`,
`$keyType = 'string'`) and a `creating` hook (`$model->id ??= (string) Str::uuid()`);
`inventory_adjustments.movement_id` is a `foreignUuid` back-reference so the ledger
row itself is never updated after insert (§08).

---

## 5. The engine — invariants (§06 / §08)

`InventoryEngine::apply($sellable, $warehouse, MovementType $type, $qty, $opts)`
is the one write path:

1. **Deterministic locking.** `run()` opens a transaction; `prewarm()` locks the
   affected balance rows in a stable order so concurrent multi-line operations
   (transfers, receipts) can never deadlock.
2. **Idempotency.** When `$opts['idempotency_key']` matches an existing movement,
   the stored movement + balance are returned with `replayed = true` and nothing
   is written — a retried request or job can never double-post.
3. **Delta routing.** `deltas($type, $qty)` maps each `MovementType` to its
   on-hand / reserved effect; `isPhysical()` distinguishes a real stock move from
   a reservation-only ledger row.
4. **Non-negativity (§06).** After applying deltas the engine refuses `on_hand <
   0` (`NEGATIVE_STOCK`), `reserved < 0` (`NEGATIVE_RESERVATION`) and available <
   0 (`INSUFFICIENT_STOCK`) — the reservation ledger can never strand units.
5. **Cost snapshot (§19).** A positive inbound carrying `unit_cost_minor` updates
   the balance moving weighted average and stamps `cost_verified_at` + currency;
   outbound never re-prices.

`reverse()` writes a compensating movement (the correction mechanism, since the
ledger is append-only); `adjustIncoming()` bumps `incoming_qty` for approved,
not-yet-received purchase-order supply without touching physical stock.

`MovementType` (12): `opening, goods_receipt, stock_issue, adjustment_in,
adjustment_out, transfer_dispatch, transfer_receipt, customer_return,
supplier_return, reservation_created, reservation_released, reservation_consumed`.

---

## 6. Reservations (§10 / §11)

`ReserveStock` places a fenced hold (creates an `active` reservation + a
non-physical `reservation_created` movement). `SettleReservation` moves it to
`released` or `consumed`, refusing already-terminal rows. A scheduled job
(`App\Jobs\ExpireInventoryReservations`, wired in `routes/console.php` every five
minutes) runs `ExpireDueReservations` to release `active` holds past
`expires_at`; the action is idempotent per reservation, so overlapping or retried
runs never double-release.

---

## 7. Transfers (§12)

A transfer only moves goods between two **distinct**, active warehouses and walks
an explicit lifecycle — one authorized endpoint per verb, never a free-form
status edit:

```
draft → approved → dispatched → (partially_received →) received
   └──────────── cancel (before dispatch) ────────────┘
```

- `DispatchTransfer` physically leaves the source through the engine (one
  `transfer_dispatch` movement per line under the deterministic key
  `transfer:{id}:dispatch:{itemId}`) and records the source moving average so
  receipt carries cost across unchanged. It can never strand reserved units.
- `ReceiveTransfer` posts the accepted quantity into the destination
  (`transfer_receipt`); in-transit lives only on the item rows until then.

---

## 8. Counts (§13)

`CreateInventoryCount` snapshots expected quantities for the chosen scope (full
warehouse or a selected sellable set). `RecordCountLines` records counted
quantities and recomputes `difference_qty`; `SubmitInventoryCount` moves to
`pending_approval`; `ApproveInventoryCount` posts each non-zero variance as an
adjustment movement (`count:{id}:line:{itemId}`) and returns the number posted;
`CancelInventoryCount` abandons the session. The count rows never touch balances
directly — every correction is a real, auditable ledger movement.

---

## 9. Warehouses (§12 / §22)

`UpsertWarehouse` owns the **single-default invariant** (setting `is_default`
clears the others) and upper-cases / de-duplicates the code. `DeleteWarehouse`
hard-deletes only a warehouse with no history; when balances or movements exist it
**deactivates instead of dropping** (mirrors the V3 brand contract) and the
controller answers `{deactivated: true, reason: has_inventory_history}`. Nothing
creates a warehouse implicitly — the model documents "nothing is seeded with
invented locations", so the admin UI provisions the first one.

---

## 10. Public availability (§21) & caching (§24)

`App\Services\Inventory\AvailabilityService` derives a product's storefront state
as `available` / `out_of_stock` / `unknown` **from server balances** (aggregated
across active warehouses) and caches it via `App\Support\CatalogCache`. The V3
guarantee that the catalog never fabricates stock still holds: availability only
becomes real once V4 balances exist, and an unknown/never-counted product is
reported as such rather than guessed. Actions bust the `availability`,
`lowstock`, `product` and `filters` families after commit, so a stale publication
state can never be re-cached. **Cost never enters a public cache projection.**

---

## 11. Realtime (§25)

Two after-commit domain events extend `DomainEvent`: `StockChangedEvent` (public,
storefront availability refetch for the affected products) and
`InventoryChangedEvent` (`inventory.changed`, admin channel). Admin-only detail
goes to `PrivateChannel('admin')`. Payloads carry ids + invalidation hints only —
never balances or cost — so the browser refetches authoritative numbers instead of
trusting a pushed quantity.

---

## 12. HTTP surface (`/api/v1/admin/*`, `auth:sanctum` + `active` + `can.permission:inventory`)

| resource | endpoints |
|---|---|
| warehouses | list / create / show / update / delete (204 or `{deactivated}`) |
| inventory overview | `GET inventory` (paginated balances) · `GET inventory/low-stock` · `GET inventory/{identifier}` picture (`product:`/`variant:` prefix or SKU) |
| movements | `GET inventory/movements` |
| adjustments | `POST inventory/adjustments` (201, or 200 `replayed`) |
| reservations | `GET`/`POST inventory/reservations` · `POST reservations/{id}/settle` |
| transfers | list / create / show / `approve` / `dispatch` / `receive` / `cancel` |
| counts | list / create / show / `lines` / `submit` / `approve` / `cancel` |
| imports | `POST inventory/imports` (202) / list / show |

Each write authorizes through its Policy and audits inside its Action. Envelopes use
the shared `PaginatedResource` (`{items,page,pageSize,total,totalPages}`);
warehouse list is `{items}`; the per-sellable picture is a custom object
(`{sellableType, sellableId, sku, name, unit, totals, inTransit, balances[]}`).

---

## 13. Import (§27)

`StartInventoryImport` stores the upload on the private disk and queues
`ProcessInventoryImport`; `App\Services\Inventory\InventoryImporter` parses rows and
opens balances **exclusively through the engine** (`opening` movements), so an
import is idempotent, never invents SKUs (an unknown sellable is rejected with
`IMPORT_SELLABLE_NOT_FOUND`), and produces a complete auditable ledger.

---

## 14. Permissions & localization (§22 / §30)

The whole slice runs under the `inventory` permission (extended in
`App\Enums\Permission` and granted by `RolesAndPermissionsSeeder`); cost visibility
additionally requires `products.costPrice`. Machine error codes are stable and
language-independent; human messages resolve from `lang/{hy,ru,en}/inventory.php`
(`errors.*`, `movement_types.*`, `adjustment_reasons.*`, `transfer_statuses.*`,
`count_statuses.*`, `reservation_statuses.*`, `counts.*`) with identical key sets
across the three locales. Armenian is the primary storefront locale with English
as the framework fallback.

---

## 15. Verification

`cd server && php artisan test` includes `tests/Feature/InventoryContractTest.php`
covering: single-default warehouse invariant; an adjustment writing a movement and
an authoritative server-derived balance; idempotent replay (same key → 200, no
double-post); a reservation holding availability then releasing; a full transfer
lifecycle moving stock between warehouses with in-transit derived correctly; a
count whose approval true-ups the balance to the counted quantity; warehouse delete
deactivating when history exists; and permission gating. These tests drove four
real fixes during V4: the balance `adjust` policy arity, the ledger UUID key
handling, the missing movement `currency` column, and the count-approval posted
adjustment count.
