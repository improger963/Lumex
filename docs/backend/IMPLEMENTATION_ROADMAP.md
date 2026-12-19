# LUMEX Backend Implementation Roadmap

> **Status note.** This roadmap is a historical phase record. The transport/auth
> mode selectors it refers to (`VITE_API_TRANSPORT`, `VITE_AUTH_MODE`) and the
> IndexedDB demo path have since been **removed** — the client is HTTP-only and
> every slice below is live behind the Laravel backend.

Derived from the frontend contract discovery in
[FRONTEND_CONTRACT_MAP.md](FRONTEND_CONTRACT_MAP.md) — not from invented
requirements.

## Phase 0 — Foundation (Backend V1) — DONE

Delivered and verified:

| Area | Artifact |
| --- | --- |
| API versioning | `apiPrefix: 'api/v1'` in `bootstrap/app.php`, `routes/api.php` |
| Error contract | `App\Exceptions\ApiException`, `ApiExceptionRenderer` |
| Request correlation | `AssignRequestId` (id → header → log context → error body) |
| Structured logging | `structured` log channel + `App\Support\LogRedactor` |
| Security | `SecurityHeaders`, `LimitRequestSize`, `IssueCsrfCookie`, `VerifyCsrfDoubleSubmit`, CORS allowlist, trusted proxies, `throttle:api` / `throttle:auth` |
| Health | `GET /api/v1/health/live`, `GET /api/v1/health/ready` |
| Localization | `SetLocale` (hy/ru), `APP_TIMEZONE=UTC`, `lumex.business_timezone` |
| Money | `App\Enums\Currency`, `App\Domain\Money` (integer minor units) |
| Pagination | `App\Http\Resources\PaginatedResource`, `lumex.pagination` |
| Async/realtime bases | `DomainEvent`, `DomainJob`, `routes/channels.php`, `after_commit` queues |
| Maintenance | `lumex:prune-temp` + scheduler, `private`/`tmp` disks |
| Config | `config/lumex.php`, `.env` / `.env.example` alignment |
| Docs | this `docs/backend/` set, `server/docs/openapi.yaml` |

Exit criteria met: `php artisan test` green (17 tests), live MySQL + Redis
reachability confirmed, no new packages, no frontend changes, no destructive
database operations.

## Phase 1 — Identity & Access

Why first: `client/src/services/http/auth.ts` and `VITE_AUTH_MODE=backend` are
already wired, and every other slice needs an authenticated actor.

Scope: `users`/`sessions` schema on top of the framework tables, `AuthController`
(login, register, me, logout, logout-all, password change/forgot/reset, email
verify/resend, session list/revoke), `LoginUser`/`LogoutUser` actions,
`UserPolicy`, role column `admin|manager|customer`, blocked accounts, audit
entry on auth events, `throttle:auth` binding, opt-in `csrf.double` on mutating
auth routes.

Codes to honour: `SESSION_EXPIRED`, `USER_BLOCKED`. Response keeps the
documented `token` field only for non-browser clients; the browser session is
the HttpOnly Sanctum cookie.

Exit criteria: `VITE_AUTH_MODE=backend` login/me/logout round-trip works in the
existing SPA with no client edits; demo auth mode still default.

## Phase 2 — Catalog: Categories

Why second: the transport selector
(`client/src/services/http/categoriesTransport.ts`) is the only slice already
wired end to end, and the facade defers realtime publishing to the server once
the backend answers (`source: 'http'`).

Scope: `categories` migration (string ids, `version`, tree), CRUD + `/reorder`,
Form Requests, `CategoryResource`, `MAX_DEPTH`/`SLUG_TAKEN`/`CATEGORY_IN_USE`/
`INVALID_PARENT`/`VERSION_CONFLICT`, server-published `category.changed`.

Exit criteria: storefront category tree reads/writes through HTTP; mock fallback
only on `NETWORK_ERROR`.

## Phase 3 — Administration directory

`/admin/users` list with `PaginatedResource`, role/status/adminNote updates,
session revocation. Depends on Phase 1 RBAC.

## Phase 4 — Catalog core, Inventory, Pricing

Products, brands, attributes, variants; stock movements with `operationId`
idempotency and `expectedVersion`; pricing resolution ported from
`client/src/lib/pricing.ts` onto `Money` (integer luma, no floats). Largest
facade surface — land it with feature tests per slice.

> **Status (2026-12-16):** catalog core shipped in V3
> ([CATALOG_ARCHITECTURE.md](./CATALOG_ARCHITECTURE.md)). **Inventory and
> warehouses shipped in V4** — balances, the append-only movement ledger,
> reservations, transfers, counts, opening imports and server-derived availability
> ([INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md)). **Authoritative
> pricing, promotions, coupons, tax, quotes, bulk and import/export shipped in
> V5** — one `PricingEngine` + one `PromotionEngine`, integer-luma money on the
> nearest-10-AMD lattice, non-stacking precedence, transactional coupon
> reservations and admin previews
> ([PRICING_ARCHITECTURE.md](./PRICING_ARCHITECTURE.md),
> [PROMOTION_ARCHITECTURE.md](./PROMOTION_ARCHITECTURE.md)). Order placement and
> coupon **consumption** remain V6.

## Phase 5 — Cart, Checkout, Orders, Payments, Delivery, Returns

> **Cart, Checkout & Orders are DONE (Backend V6)** — one `CartEngine`, one
> `CheckoutEngine`, the atomic idempotent `PlaceOrder` transaction, four
> independent order state dimensions, cancellation/fulfillment foundation, RBAC
> + audit + cache + realtime, and the isolated frontend `commerceApi`
> transport ([CART_ARCHITECTURE.md](./CART_ARCHITECTURE.md),
> [CHECKOUT_ARCHITECTURE.md](./CHECKOUT_ARCHITECTURE.md),
> [ORDER_ARCHITECTURE.md](./ORDER_ARCHITECTURE.md)). Payments, delivery
> promises, documents and RMA remain this phase's V7 remainder.

Order state machine, server-side quote parity with `adminQuoteOrder`, delivery
estimates matching `client/src/lib/delivery.ts`, payment status events, RMA
flow. Everything transactional, events after commit.

## Phase 6 — Procurement & Finance

Suppliers, purchases, receipts → stock + cost application, finance ledger and
reports using exact decimal/`Money` arithmetic (parity with
`client/src/lib/finance.ts`).

> **Status (2026-12-17):** **procurement shipped in V4** — supplier master data,
> supplier↔sellable mappings, the purchase-order lifecycle with a frozen
> commercial snapshot, goods receipts that post stock + moving weighted-average
> cost, supplier returns and replenishment planning
> ([PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md)).
>
> **V8.1 — finance / accounting core shipped.** One `FinanceEngine` (balanced
> double-entry, durable idempotency, fail-closed period enforcement, immutable
> append-only journal with compensating reversal), the chart of accounts,
> settlement accounts, financial periods and the admin finance API
> ([FINANCE_ARCHITECTURE.md](./FINANCE_ARCHITECTURE.md)). V8.1 posts only
> human-authorised `manual | adjustment | opening` entries.
>
> **V8.2 — domain integration (in progress).** Shipped so far: the durable
> transactional-outbox posting spine (`financial_posting_jobs` +
> `FinancialPostingCoordinator`) with the fail-closed configurable system→account
> map (§03); the confirmed-payment flow (Dr cash|bank / Cr customer advance); the
> customer revenue cycle — revenue recognition at the transfer-of-control boundary
> (Dr receivable / Cr sales + delivery + tax), historical-cost COGS (Dr COGS / Cr
> inventory, never zero-substituted), `customer_receivables` with advance settlement
> allocation, and read-only admin visibility of posting jobs and receivables; and
> **V8.2.3 — the supplier accounting cycle** — GRNI (`2020`) posted inside the
> goods-receipt transaction, supplier invoice lifecycle with 3-way match and
> `Dr GRNI + adjustment / Cr payable (2010)` recognition, `supplier_payables`,
> supplier payments split between `Dr payable / Cr cash|bank` (allocated) and
> `Dr supplier_advance (1120) / Cr cash|bank` (unallocated), advance-settlement
> allocation, supplier return recognition (`Dr payable | Dr GRNI / Cr inventory`),
> statements + GRNI reconciliation admin surfaces, and RBAC-gated audit + Reverb
> events. **Still a later phase (NOT shipped):** customer-side return & refund
> accounting, cash/bank registers, provider settlements, transfers, expenses,
> delivery-carrier postings, tax/FX revaluation, opening balances, backfill and
> cross-domain reconciliation flows, the remaining admin APIs, BI/report endpoints
> and the frontend finance integration. Backend V8 as a whole is **not** complete —
> V8.1 core is done, V8.2 has delivered the customer revenue cycle **and** the
> supplier accounting cycle; treasury, expenses and reconciliation are still open.

## Phase 7 — CMS, Media, Notifications, Support, Marketing, Analytics

Content versioning, media library on the `public` disk, notification templates
and fan-out over Redis queues, chat/callbacks/newsletter/reviews, merchandising
and analytics schedules.

> **V9 — content, media, notifications and support are shipped.**
> `content_records` + `media_assets` behind `ContentEngine`,
> `SiteContentAssembler` (one cached public aggregate) and `MediaLibrary`
> (master + WebP derivative, folders, privacy, usage-guarded delete);
> `chat_conversations` / `chat_messages` behind `ChatEngine` with binding-cookie
> ownership, unread counters and an order link; `in_app_notifications`,
> `notification_preferences`, `notification_templates` and `outbox_messages` behind
> `NotificationCenter` / `Outbox`, where a row is `sent` only because a real
> transport accepted it. The client's four transport selectors
> (`contentTransport`, `mediaTransport`, `chatTransport`, `notificationTransport`)
> are live, so the storefront reads admin-controlled content and never falls back
> to mock data in backend mode. Contracts:
> [../API_CONTRACT.md](../API_CONTRACT.md) §7 and
> [../CONTENT.md](../CONTENT.md) §12.
>
> **Still a later phase (NOT shipped):** callbacks, newsletter and review
> moderation queues; marketing analytics and the merchandising schedules
> (`bundles`, `offer_rotations`); product-catalogue image wiring (the client has
> no backend product transport yet, so the PDP gallery and the admin product-media
> upload still read the demo catalogue); and `server/docs/openapi.yaml`, which
> still documents only the health endpoints.

## Per-slice definition of done

1. Migration (reversible, string ids, `version`, explicit FK) — never
   `migrate:fresh` on shared environments.
2. Model + casts (enums from `app/Enums`, money through `App\Domain\Money`).
3. Policy + gate registration; no route without an explicit authorization
   decision.
4. Form Request → Action → Resource; controller stays thin.
5. `DomainEvent` subclass broadcast on the correct topic with public-safe
   hints only; `adminOnly` payloads stay on `admin`.
6. Stable error codes registered in
   [API_CONVENTIONS.md](API_CONVENTIONS.md) §4 and `server/docs/openapi.yaml`.
7. Feature tests against MySQL; demo mode verified to remain untouched.
8. Transport selector flipped for that slice only, after the contract matches.

## Open decisions carried from the foundation

| Decision | Where | Needs |
| --- | --- | --- |
| Which machine clients need the login `token` field | FRONTEND_CONTRACT_MAP.md §4.1 | Phase 1 |
| `customer:visitor:{visitorId}` authorization (signed visitor token vs public-safe-only) | `routes/channels.php` | Phase 1–2 |
| List filtering/sorting query grammar (no caller exercises it yet) | API_CONVENTIONS.md §8 | Phase 2 |
| Realtime replay window for `resync(topic, lastEventId)` | FRONTEND_CONTRACT_MAP.md §4.4 | Phase 4 |
| External payment provider integration | — | Phase 5 |
