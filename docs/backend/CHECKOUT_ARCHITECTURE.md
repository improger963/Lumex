# LUMEX Backend Architecture — V6 Checkout

This document describes the **checkout domain as actually implemented** in
Backend V6. It sits between the cart
([CART_ARCHITECTURE.md](./CART_ARCHITECTURE.md)) and the order placement
transaction ([ORDER_ARCHITECTURE.md](./ORDER_ARCHITECTURE.md)), and follows the
V1 conventions in [ARCHITECTURE.md](./ARCHITECTURE.md).

Reference spec: `LUMEX BACKEND V6 — CART, CHECKOUT & ORDER MANAGEMENT`
(§11–§17 / §32).

---

## 1. Scope & ownership

One authoritative checkout core: `App\Services\Checkout\CheckoutEngine`, with
placement delegated to the single `App\Actions\Order\PlaceOrder` transaction.
Checkout **selects and validates**; it never writes prices (V5), stock (V4) or
orders (PlaceOrder only).

## 2. Session model & lifecycle

Migration `2026_12_16_003100_create_checkout_tables.php` creates
`checkout_sessions`: opaque `uuid` (the only handle clients ever see), bound
`cart_id`, `user_id`/`guest_token` ownership, contact fields, selections
(`delivery_method`, `payment_method`, `customer_address_id`), stored
`delivery_snapshot` / `payment_snapshot` / `quote_snapshot` +
`quote_pricing_revision`, `status`, `expires_at`, `version`.

`CheckoutStatus`: `open → quoted → (open | awaiting_confirmation) → placed`,
with `expired` / `abandoned` terminal states. Rules enforced by the engine:

- `begin()` resumes the live session for the caller's cart or opens a new one
  (TTL `lumex.orders.checkout_ttl`, default 1800s).
- Changing any selection demotes a `quoted` session back to `open` and clears
  the quote snapshots (§11) — a stale quote can never be shown as current.
- `assertLive()` rejects `placed` (409 `ALREADY_PLACED`) and lapsed sessions
  (410 `CHECKOUT_EXPIRED`, status materialised on the spot).
- Ownership is re-asserted on every call — begin/update/quote/place all accept
  only the session's own user or guest token (§36).

## 3. Selections & validation boundaries

`PATCH /checkout/{session}` accepts camelCase (`deliveryMethod`,
`paymentMethod`, `customerAddressId`, contact fields); `UpdateCheckoutRequest`
maps to the engine's snake_case. Validation is config-driven
(`config/lumex.php` → `lumex.orders`):

- **Delivery (§12):** `yerevan_courier` (100 000 luma), `regions_courier`
  (250 000), `pickup` (free); `free_above_minor` thresholds zero the fee. An
  unconfigured method is 422 `DELIVERY_METHOD_INVALID`. The delivery window is
  an **honest boundary**: `promised_mode: "unavailable"` until the V7 delivery
  service exists — no date or fee is ever fabricated.
- **Payment (§13):** `cash_on_delivery`, `card_on_delivery`, `bank_transfer`
  are settle-by-reconciliation (`settlement: "reconciliation"`); the online
  providers (`idram`, `telcell`, `arca_online`) are configured but reported
  `available: false, reason: PAYMENT_ONLINE_UNAVAILABLE`. **V6 processes no
  money at all** — placement refuses an unavailable payment method with 422
  `PAYMENT_METHOD_INVALID`.
- **Addresses:** `customer_address_id` must resolve inside the shopper's own
  address book (404/403 otherwise). Guests may inline a `shippingAddress` at
  placement instead.
- Minimum order value (`lumex.orders.min_order_minor`) surfaces as
  `BELOW_MINIMUM`.

## 4. Quotation (§09/§14)

`POST /checkout/{session}/quote` runs `CheckoutEngine::quote()`: a fresh
`PricingEngine` quotation over the live cart, framed by the delivery and
payment lines. The returned body carries `cart`, `totals`
(subtotal/discount/tax/delivery/total, minor-derived), `delivery`, `payment`,
`issues[]` and `confirmationRequired`. The stored snapshot is a cache only —
placement **re-quotes** and compares.

Material change rule (§14): if the fresh totals differ from the acknowledged
quote beyond the configured threshold, the session needs confirmation;
placement without `confirmed: true` fails with 409 `CONFIRMATION_REQUIRED`,
carrying the new totals so the UI can re-consent honestly.

## 5. Placement call (§15–§17)

`POST /checkout/{session}/place` (extra `throttle:place`, 10/min) delegates to
`PlaceOrder` — see [ORDER_ARCHITECTURE.md](./ORDER_ARCHITECTURE.md). Contract
at this boundary: `idempotencyKey` is mandatory (body or `Idempotency-Key`
header; missing → 422 `IDEMPOTENCY_REQUIRED` from the engine, not a generic
validation error), no amount/price/discount field is ever accepted, and the
response is `{ order, replayed }` (201 fresh / 200 replay).

## 6. Cache & realtime (§38/§39)

Checkout responses are not read-cached (they are stateful writes); each
authenticated begin/update dispatches the broadcast-only `ShopperEvent`
(`checkout.updated`) on the private `customer.{id}` channel after commit.
Guests get no signal — their session state travels in the HTTP response only.

## 7. Housekeeping & errors

Expired sessions are materialised by `ExpireDueCartsAndCheckouts` (every 15
minutes) but never resurrected: every engine entry point re-checks liveness.
All error messages resolve through `lang/{en,hy,ru}/checkout.php` with full
key parity (§44).

## 8. Guarantees proven by tests

`tests/Feature/OrderContractTest.php`: selection → quote → place golden path,
online payment refused at both quote and place, missing idempotency key
rejected with the contract code, lapsed session 410 + idempotent sweep, and
cross-shopper session access forbidden on update and place.
