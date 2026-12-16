# LUMEX Backend Architecture — V6 Orders

This document describes the **order domain as actually implemented** in Backend
V6: placement, snapshots, lifecycle, inventory allocation, coupon integration,
cancellation and the fulfillment foundation. It follows the V1 conventions in
[ARCHITECTURE.md](./ARCHITECTURE.md) and consumes the checkout boundary
documented in [CHECKOUT_ARCHITECTURE.md](./CHECKOUT_ARCHITECTURE.md).

Reference spec: `LUMEX BACKEND V6 — CART, CHECKOUT & ORDER MANAGEMENT`
(§15–§29 / §33 / §35–§39).

---

## 1. Scope & ownership

`App\Actions\Order\PlaceOrder` is the **only** code path that creates an order,
and the only place that coordinates checkout re-validation, a fresh
`PricingEngine` quotation, order rows + immutable snapshots, `InventoryEngine`
reservations and the coupon reserve/consume pair. Admin lifecycle runs through
dedicated single-purpose Actions (`TransitionOrderStatus`, `CancelOrder`,
`FulfillOrder`, `AmendOrder`) that share `RecordsOrderMutation`.

## 2. Schema

Migrations `2026_12_16_003200_create_order_tables.php`,
`..._003300_create_order_lifecycle_tables.php`,
`..._003400_create_order_idempotency_tables.php`:

| Table | Notes |
| --- | --- |
| `orders` | `order_number` (`ORD-` + zero-padded, `DocumentNumbers`), `uuid`, `user_id` nullable, `guest_access_token` (48-hex, tracking only), four independent state dims, `source`, `currency`, integer minor money columns, `placed_at`/`confirmed_at`/`completed_at`, `version` |
| `order_items` | immutable placement snapshot: sellable identity, SKU/name copies, quantities `decimal(14,3)`, unit/final/discount/tax minor amounts, stock-sourcing fields |
| `order_addresses` | typed snapshots (`shipping`/`billing`), never references the mutable address book (§20) |
| `order_pricing_snapshots` | the full QuoteResult envelope + `pricing_revision` — the commercial truth of the moment of placement |
| `order_status_history` | every transition: from/to, actor, `internal` flag, note, timestamp |
| `order_inventory_allocations` | per-line link to the `InventoryEngine` reservation that fences the units |
| `order_cancellations` | reason code + note, actor type, `restocked`, `coupon_released`, `refund_obligation` (minor), `physical_already_issued` |
| `order_notes` / `order_documents` | staff/customer notes; document slots (invoice/waybill land in V7) |
| `order_idempotency_records` | unique `(scope_key, idempotency_key)`, `request_fingerprint`, `order_id`, claim status |

## 3. Four independent state dimensions (§21/§22)

An order's truth is four orthogonal enums, never one merged status:

- `OrderStatus`: `pending → confirmed → processing → preparing →
  ready_for_pickup → shipped → delivered → completed`, `cancelled` reachable
  from the pre-shipment states (`canTransitionTo()` on the enum is the single
  edge table; violations → 422 `INVALID_TRANSITION`).
- `OrderPaymentStatus`: `unpaid | paid | partially_refunded | refunded` —
  written only by reconciliation flows (V7 owns real capture).
- `OrderFulfillmentStatus`: `unfulfilled | partially_fulfilled | fulfilled` —
  derived by `FulfillOrder` from issued vs ordered quantities.
- `OrderDeliveryStatus`: `none | scheduled | dispatched | delivered | returned`
  — the V7 delivery boundary; V6 sets at most `dispatched`/`returned`.

All label maps exist in `lang/{en,hy,ru}/orders.php` (§44 parity).

## 4. The placement transaction (§15–§20, §23–§25)

One atomic InnoDB transaction (`InventoryEngine::run()`), in order:

1. **Idempotency first (§16).** Before any live re-validation, a completed
   claim on `(scope_key = principal:session, idempotency_key)` replays the
   original order — even though the session is already `placed`. The
   fingerprint (sha256 over session id, sorted cart lines, `confirmed`,
   address selection, inline-shipping hash) is **request-stable**: identical
   retries replay, a *different* intent under the same key is 409
   `IDEMPOTENCY_CONFLICT`. Missing key → 422 `IDEMPOTENCY_REQUIRED`. Lost
   races are resolved through the unique-key duplicate error by re-reading the
   winner's claim.
2. **Re-quote (§14).** `CheckoutEngine::finalValidation()` at the real clock;
   material change without `confirmed: true` → 409 `CONFIRMATION_REQUIRED`.
3. **Guardrails.** guest + coupon → 403 `COUPON_AUTH_REQUIRED`; unavailable
   payment snapshot → 422 `PAYMENT_METHOD_INVALID`; empty/below-minimum cart
   refused.
4. **Order + items + reservations.** Inside the transaction each line is
   fenced by `InventoryEngine::apply()` under `lockForUpdate` — availability
   can never go negative, so two concurrent placements cannot both take the
   last unit (§23). Reservations are created **COMMITTED** (`expires_at =
   null`): a confirmed order's stock cannot lapse like a temporary hold; the
   physical issue at fulfillment consumes the same reservation exactly once
   (§24). Rows are mirrored into `order_inventory_allocations`.
5. **Coupon (§25).** `ReserveCoupon` + `ConsumeCoupon` in the same transaction;
   the unique redemption ledger makes double consumption impossible.
6. **Snapshots (§18–§20).** Items, commercial envelope and addresses are copied
   irreversibly — later catalog/price/address edits never rewrite history.
7. **Closure.** Cart → `converted`, session → `placed`, claim → completed.
8. **After commit only:** audit row (`OrderPlaced`) + audited `OrderEvent`
   (`order.placed`) broadcast on the private `admin` channel and the owning
   `customer.{id}` channel (§35/§39). No external calls, no events
   inside the transaction.

## 5. Lifecycle, amendment & cancellation

- **Transitions** (`POST /admin/orders/{order}/status`): enum edge table,
  `expectedVersion` optimistic lock (409 `VERSION_CONFLICT`), history row,
  audit + `OrderEvent` after commit. Timestamps (`confirmed_at`,
  `completed_at`) materialise on entry.
- **Amendment** (`PATCH /admin/orders/{order}`): notes/contact/lines metadata
  only within `AmendOrder`'s allowed field set; totals never change post-
  placement (new commercial facts require a new order — documented decision).
- **Cancellation** (`CancelOrder`, both account + admin surfaces): mandatory
  structured `reasonCode`, edge check, then inside one transaction the
  order's reservations are released once (`restocked` flag records whether any
  stock actually returned — already-issued fulfillment is never clawed back
  silently). A `refund_obligation` minor amount is recorded for V7 finance;
  the coupon is **not** un-consumed (`coupon_released: false`) — the
  redemption ledger stays immutable (§25 decision).
- **Fulfillment foundation** (`FulfillOrder`, separate `orders.fulfill`
  grant): partial or full issue of reserved units through `InventoryEngine`,
  advancing `fulfillment_status` (and `delivery_status: dispatched` where the
  method implies it). Goods already moved cannot be reversed by cancel —
  `physical_already_issued` blocks restocking.

## 6. Authorization & identifiers (§29/§35/§36)

- RBAC grants: `orders` (console read/lifecycle/amend), `orders.fulfill`
  (physical issue), `orders.documents` (V7 docs); COGS columns additionally
  gated by the existing `products.costPrice` grant — the admin index cache
  signature folds the visibility flag so segments never leak.
- `OrderPolicy`: customers see and cancel only their own orders; guests reach
  exactly one order via `GET /orders/track/{orderNumber}?token=` with a
  constant-time token compare (mismatch or customer order → 404, never a
  listing).
- Every lifecycle Action records `AuditEvent` rows through
  `RecordsOrderMutation` (actor, IP, request id, before/after).

## 7. HTTP surface (§29)

- Account: `GET /account/orders` (paged, status filter), `GET /account/orders/{id}`,
  `POST /account/orders/{id}/cancel`, `PATCH /account/orders/{id}` (amend window).
- Admin: `GET /admin/orders` (filters/sorts), `GET /admin/orders/counters`
  (status cube), `GET|PATCH /admin/orders/{order}`,
  `POST /admin/orders/{order}/status|cancel|fulfill`.
- Rendering: `OrderResource` (admin flag switches staff-only fields),
  `OrderItemResource`, `OrderAddressResource`, `OrderStatusHistoryResource`
  (internal notes hidden from customers).

## 8. Cache & realtime (§38/§39)

`OrderCache` is family-versioned (`lumex-order:v:{family}` bump busts a whole
family; keys embed owner + filters segment):

- `FAMILY_ORDER` fronts the account list; `FAMILY_ADMIN_ORDER` the admin
  console; `FAMILY_STATUS_COUNT` the counters; placement/list writes bump the
  relevant families through the `InvalidateOrderCache` listener on `OrderEvent`.
- `FAMILY_CART` is busted synchronously by `CartController` (guests have no
  event identity) — see [CART_ARCHITECTURE.md](./CART_ARCHITECTURE.md).
- `OrderEvent` (audited, after-commit) feeds Reverb: `order.placed`,
  `order.confirmed`, `order.status.changed`, `order.ready`, `order.dispatched`,
  `order.completed`, `order.cancelled`, `order.fulfilled`, `order.amended` —
  envelope carries opaque ids/status only, never PII or money detail.

## 9. Deliberate boundaries (not gaps)

- **Payments (§13):** no capture, no gateway calls; `payment_status` moves only
  via reconciliation actions. Refunds are V7 finance.
- **Delivery (§12):** `promised_mode: unavailable` until V7; `order_documents`
  slots stay empty.
- **Returns (§ return boundary):** `delivery_status: returned` +
  `refund_obligation` are the reserved seams; the RMA domain remains V7.

## 10. Guarantees proven by tests

`tests/Feature/OrderContractTest.php` (6 tests): golden path place → replay →
cancel with exact inventory fencing (`onHand` unchanged, `available` dips and
returns), idempotency contract codes, guest placement + token tracking
(right token 200 / wrong token 404), online-payment refusal, ownership
isolation, expiry sweep idempotency. Full server suite green; `pint` clean.
