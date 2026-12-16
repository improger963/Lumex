# LUMEX Backend Architecture — V6 Shopping Cart

This document describes the **cart domain as actually implemented** in Backend
V6. It complements (does not replace) the V1 foundation conventions in
[ARCHITECTURE.md](./ARCHITECTURE.md), reuses the V2 identity/RBAC/audit stack,
the V3 catalog entities and the V5 `PricingEngine`, and feeds the checkout
slice documented in [CHECKOUT_ARCHITECTURE.md](./CHECKOUT_ARCHITECTURE.md).

Reference spec: `LUMEX BACKEND V6 — CART, CHECKOUT & ORDER MANAGEMENT`
(§04–§10 / §31 / §38–§39).

---

## 1. Scope & ownership

V6 establishes **one authoritative cart core**: `App\Services\Cart\CartEngine`.
Every cart mutation and every cart total goes through it.

- **One engine, no shortcuts.** `CartController` (thin) → `CartEngine` → Eloquent.
  No other class creates, merges or re-prices cart lines.
- **Prices are never stored as truth.** `cart_items` keeps only the shopper's
  selection (sellable + quantity + optional note). Every read re-derives the
  commercial picture through `PricingEngine::quote()` (`BuildsCartView`); the
  QuoteResult is the only price truth (§09).
- **No stock fencing.** Adding an item never reserves inventory (§08);
  over-demand surfaces as a soft `issues[]` entry plus `availability` data, and
  the real fence lands at placement via `InventoryEngine`
  ([ORDER_ARCHITECTURE.md](./ORDER_ARCHITECTURE.md) §23).
- **Quantities** ride as decimal strings at most 3 dp (`decimal:0,3` at the
  boundary, `decimal(14,3)` in storage). Per-unit integrality is decided by
  the engine (`CartEngine::validateLine`), not by the request.

## 2. Identity & ownership (§05/§06/§30)

Cart identity is resolved by `ResolvesCartIdentity` — never a body field:

1. An authenticated principal always wins (`$request->user()`, then `user('sanctum')`).
2. A guest is carried by an opaque 48-hex token (`bin2hex(random_bytes(24))`)
   presented in the `X-Cart-Token` header (SPA/localStorage) or the
   `lumex_cart` signed http-only SameSite=lax cookie (no-JS persistence).
3. The first anonymous call mints a new cart; the response echoes the token in
   `X-Cart-Token` and sets the cookie.

The token is **identity, never authorization**: `CartEngine::assertOwnership()`
runs on every call (§36). A cart that `resolve()` just minted for the current
caller is owned by definition — `resolve()` can never hand back someone else's
cart without a matching token, so bootstrap writes without a token pass.

## 3. Schema

Migration `2026_12_16_003000_create_cart_tables.php`:

| Table | Notes |
| --- | --- |
| `customer_addresses` | §10 address book; one `is_default` per user (partial-unique), `label`, full address fields, soft-delete-safe |
| `carts` | `user_id` nullable XOR `guest_token` nullable, `status`, `currency`, `expires_at`, `last_seen_at`, `version`, `merged_into_cart_id` |
| `cart_items` | unique `(cart_id, sellable_type, sellable_id)`, `quantity decimal(14,3)`, `max_qty_per_line`, note |

`CartStatus`: `active → converted | merged | expired | abandoned`.
TTLs from `config/lumex.php`: guests `guest_cart_ttl_days` (30), customers
`customer_cart_ttl_days` (90).

## 4. Address book (§10)

`AccountAddressController` + `AddressActions` — owner-scoped CRUD under
`/account/addresses` plus `POST /{address}/default`. Setting a default clears
the previous one in the same write; ownership is absolute (no policy loophole
for staff reads of raw addresses). `CustomerAddressResource` renders camelCase.

## 5. Guest cart merging (§07)

`POST /cart/merge` (auth only) folds a presented guest token into the
authenticated cart:

- No live guest cart, or it already belongs to the user → no-op replay
  (`merged: false`).
- The user has no live cart → the guest cart is **adopted wholesale**
  (ownership reassigned, guest token cleared).
- Both exist → lines are summed per sellable; the survivor is capped at its
  line ceiling and every capped line is returned in `conflicts[]` so nothing
  is silently lost. The guest cart becomes `merged` with
  `merged_into_cart_id` — never deleted.

## 6. Quotation & validation (§08/§09)

Each read builds: live cart → `PricingEngine::quote()` (same context as catalog
cards) → per-line availability from V4 balances. Surfaced per line: unit/final
price, discount, purchasability, stock soft issues; cart-level: subtotal,
discount, tax, total, `pricingRevision`, coupon state. Unpublishing or a price
list change is picked up on the next read — the cart holds no stale numbers.

## 7. HTTP surface (§31)

`/api/v1/cart` behind `throttle:cart` (120/min, `lumex.orders.rate_limits`):
`GET /` (show), `POST /items`, `PATCH|DELETE /items/{item}`,
`PUT /coupon`, `DELETE /` (clear), `POST /merge` (auth). Responses render via
`CartResource`/`CartItemResource`; the guest token is returned as
`X-Cart-Token` + cookie when fresh.

## 8. Cache & realtime (§38/§39)

- `OrderCache::remember(FAMILY_CART, ownerSegment, cart_ttl)` fronts only
  `GET /cart`; every mutation calls `forgetCart()` synchronously (guests
  included — the controller knows the owner identity directly).
- Every authenticated cart write dispatches a broadcast-only `ShopperEvent`
  (`cart.updated`) on the private `customer.{id}` channel after commit. It is
  deliberately **not** audited (cart churn is noise) and guests receive no
  signal (no authorized channel exists for them).
- Placement NEVER reads the cached body; the engines re-quote live.

## 9. Housekeeping

`ExpireDueCartsAndCheckouts` (queued via `ExpireCartsAndCheckouts`, every 15
minutes) materialises the `expired` status for lapsed carts/sessions. It is
pure bookkeeping — `CartEngine::resolve()` only restores *live* carts, so a
lapsed row can never be silently reused.

## 10. Guarantees proven by tests

`tests/Feature/OrderContractTest.php`: guest token bootstrap + reuse, engine
rejection of fractional units on integer sellables, authenticated cart
re-pricing, checkout-session ownership isolation (intruder 403s).
