# LUMEX Backend Architecture — V1 Foundation

Laravel modular monolith for the LUMEX e-commerce / ERP / CRM / CMS platform.
This document is the authoritative convention reference for Backend V2+.
It describes the architecture **as actually implemented in the V1 foundation
phase** — business modules are documented boundaries, not shipped code.

- Frontend (unchanged): `client/` — React + Vite SPA, IndexedDB demo mode.
- Backend: `server/` — Laravel 12, PHP 8.5, MySQL 8.4 LTS, Redis 7.4.
- API conventions: [API_CONVENTIONS.md](API_CONVENTIONS.md).
- Database conventions: [DATABASE_CONVENTIONS.md](DATABASE_CONVENTIONS.md).
- Domain boundaries and dependencies: [DOMAIN_MAP.md](DOMAIN_MAP.md).
- Frontend contract map: [FRONTEND_CONTRACT_MAP.md](FRONTEND_CONTRACT_MAP.md).
- Delivery order of work: [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md).
- OpenAPI (implemented endpoints only): `server/docs/openapi.yaml`,
  served at `GET /api/v1/openapi.yaml` in non-production environments.

## 1. Technology stack

| Concern            | Choice                                             |
| ------------------ | -------------------------------------------------- |
| Framework          | Laravel 12 (`laravel/framework ^12.0`)             |
| PHP                | 8.5 (composer floor 8.2), strict typing            |
| Database           | MySQL 8.4 LTS, InnoDB, utf8mb4, Eloquent ORM       |
| Cache / locks      | Redis 7.4 (phpredis), db 1 + `lumex-cache-` prefix |
| Sessions / queues  | Redis db 0, native `queue:work` (Laravel Scheduler)|
| SPA authentication | Laravel Sanctum (stateful cookie guard)            |
| Realtime           | Laravel Reverb (WebSocket, Pusher protocol)        |
| Mail (dev)         | Mailpit (SMTP :1025, UI :8025)                     |
| Dev environment    | Root `compose.yaml` + `make dev` (single stack)    |
| API style          | Versioned REST `/api/v1`, OpenAPI 3.1              |

No microservices, no Node.js backend, no second Docker stack, no repository
wrappers around Eloquent, no additional frameworks or dashboard packages.

## 2. Directory conventions (implemented)

```
server/app/
  Actions/                     # focused single-purpose business operations (V2)
  Console/Commands/            # PruneTemporaryFiles (lumex:prune-temp)
  Domain/                      # Money value object; pricing/promotion/stock
                               # services arrive with V2
  Enums/                       # Currency (backed); status/role enums with V2
  Events/                      # DomainEvent base (after-commit dispatch contract)
  Exceptions/                  # ApiException + ApiExceptionRenderer
  Http/
    Controllers/Api/V1/        # HealthController (thin HTTP coordination)
    Middleware/                # AssignRequestId, SecurityHeaders, LimitRequestSize,
                               # IssueCsrfCookie, VerifyCsrfDoubleSubmit, SetLocale
    Requests/                  # Form Request validation (V2)
    Resources/                 # PaginatedResource (list envelope); entity
                               # resources arrive with V2
  Jobs/                        # DomainJob base (after-commit, retries, backoff)
  Models/                      # User (framework default; RBAC lands in V2)
  Notifications/               # Laravel notifications (V2)
  Policies/                    # authorization policies (V2)
  Providers/                   # AppServiceProvider (rate limiters, strict models)
  Services/                    # cross-domain application services (V2)
  Support/                     # LogRedactor (Monolog processor)
```

Rules:

- Controllers stay thin: validate (Form Request) → call an Action or Domain
  service → serialize (API Resource). No business logic in controllers/routes.
- One Action = one business operation (`CreateOrder`, `AdjustStock`, …).
- Domain services hold rules shared by several actions (pricing engine,
  promotion engine, inventory math).
- Directories/classes are created when they have a real responsibility.
  The domain map below is a boundary plan, not a scaffolding checklist —
  empty placeholder modules are explicitly not generated.
- Strict PHP typing everywhere (parameter/return types are mandatory).

## 3. Domain boundaries (documented; implemented in Backend V2+)

Twenty bounded areas inside the single monolith. "Depends on" lists the
domains whose models/services a domain may call directly; everything else
goes through events.

| Domain | Responsibility | Depends on |
| --- | --- | --- |
| Identity & RBAC | Users, sessions, roles admin/manager/customer, permissions, blocked accounts | — |
| Catalog | Products, categories (tree, `MAX_DEPTH`), brands, attributes, variants, compatibility | Identity |
| Inventory | Warehouses, stock levels, movements, reservations, low-stock thresholds | Catalog |
| Customers | CRM profiles, pricing groups (wholesale/VIP), addresses, consent | Identity, Catalog (pricing groups) |
| Cart & Checkout | Cart state, quote calculation, checkout orchestration | Catalog, Inventory, Customers, Pricing, Promotions, Delivery |
| Orders | Order state machine, status history, receipts | Checkout, Catalog, Customers, Inventory, Payments |
| Payments | Payment records, statuses, refunds linkage | Orders |
| Promotions | Promo rules, coupons, scheduled activation/expiry | Catalog, Pricing |
| Pricing | Price resolution: base, markup, volume tiers, customer groups, promos | Catalog, Customers, Promotions |
| Delivery | Delivery zones, estimates, tariff rules (`docs/DELIVERY.md`) | Catalog, Customers |
| Finance | Ledger, adjustments, VAT, reports; exact decimals only | Orders, Payments, Purchases |
| Suppliers | Supplier directory, terms | Catalog (cost linkage) |
| Purchases | Purchase orders, receipts, receive→stock, cost application | Suppliers, Inventory, Finance |
| Returns | RMA eligibility, approve/reject/receive/refund flow | Orders, Inventory, Finance |
| Content & Media | CMS pages/banners, draft/publish/schedule/revert, media library | Identity |
| Communication | Newsletter, callbacks, in-app messaging | Customers |
| Notifications | Templates, preferences, delivery (mail/database; Mailpit dev) | Identity, Customers, Communication |
| Merchandising | Banners/sections, daily offer rotation, recommendations, bundles | Catalog, Promotions, Pricing |
| Analytics | Sales/traffic aggregates, admin dashboards | Orders, Catalog, Customers, Finance |
| Audit & Security | Append-only audit trail, security events, rate-limit incidents | Identity (read-only actor) |

Cross-domain reactions use events (e.g. `PurchaseReceived` → inventory +
finance + `product.changed` broadcast), never direct writes into another
domain's tables.

## 4. Layer responsibilities (Laravel-native)

| Layer | Mechanism |
| --- | --- |
| HTTP coordination | `Api/V1` controllers |
| Input validation | Form Requests → `422 VALIDATION_ERROR` |
| Serialization | API Resources (unwrapped entities, paged collections) |
| Business operations | Actions (single-purpose, transactional) |
| Business rules | `app/Domain` services |
| Persistence | Eloquent + migrations (MySQL authoritative) |
| Authorization | Policies + Gates (RBAC lands in V2) |
| Domain notifications | Events (`App\Events\DomainEvent`, after-commit) |
| Async work | Jobs (`App\Jobs\DomainJob`, Redis queues, after-commit) |

## 5. Centralized exception handling (implemented)

`bootstrap/app.php` registers one renderer: any `/api/*` or JSON-expecting
failure is converted by `App\Exceptions\ApiExceptionRenderer` into the
machine-readable contract consumed by `client/src/services/http/client.ts`:

```json
{ "statusCode": 409, "code": "VERSION_CONFLICT", "message": "…",
  "details": {}, "requestId": "uuid" }
```

- Validation → `422 VALIDATION_ERROR` (+ `details.errors`).
- Authentication → `401 UNAUTHENTICATED`; authorization → `403 FORBIDDEN`.
- Missing route/model → `404 NOT_FOUND`; conflicts → `409`.
- CSRF mismatch → `419 CSRF_TOKEN_MISMATCH`; oversized body → `413`.
- Rate limit → `429 RATE_LIMITED`; infra/unexpected → `500 INTERNAL_ERROR`
  (logged in full, answered generically).
- Stack traces, SQL statements and infrastructure details never appear in
  responses; they are logged under the same `request_id` instead.

Domain failures extend `App\Exceptions\ApiException` (status + stable code +
optional details). Full code list and shapes: [API_CONVENTIONS.md](API_CONVENTIONS.md).

## 5.1 Monetary precision (implemented)

`App\Domain\Money` is the single authority for money arithmetic: immutable,
integer minor units (AMD luma), `Currency`-aware scale, exact decimal-string
parsing (float input is rejected), and lossless `split()` / `percentOf()`.
Column and JSON conventions live in DATABASE_CONVENTIONS.md §5; no pricing,
cart or finance code may do arithmetic on raw amounts outside this type.

## 6. Application configuration (implemented)

- `config/lumex.php` holds business constants: display timezone
  (`Asia/Yerevan`), currency (`AMD`), supported locales (`hy`, `ru`),
  request-size limit, CSRF cookie/header names, temp-file TTL.
- Authoritative timestamps are UTC (`config/app.php` timezone via
  `APP_TIMEZONE`); the business timezone is display/scheduling only.
- Root `.env` owns Docker infrastructure credentials; `server/.env` owns
  the Laravel app config. `.env.example` files document every variable.
  Real secrets are never committed.

## 7. Security foundation (implemented)

- CORS: explicit origin allowlist (`CORS_ALLOWED_ORIGINS` / `FRONTEND_URL`),
  `supports_credentials: true`, `X-Request-Id` exposed; no wildcards.
- Sanctum `statefulApi()` for first-party SPA cookie auth
  (`SANCTUM_STATEFUL_DOMAINS`); HttpOnly `lumex_session` cookie; no
  credentials ever in browser localStorage; no auth bypasses.
- CSRF: Laravel session CSRF preserved for stateful routes, plus the
  readable `lumex_csrf` double-submit cookie (`IssueCsrfCookie`) verified
  against `x-csrf-token` (`VerifyCsrfDoubleSubmit`, alias `csrf.double`)
  — the exact contract the frontend transport already implements.
- Security headers on every response (`SecurityHeaders`): nosniff,
  DENY framing, no-referrer, restricted Permissions-Policy, COOP,
  HSTS when served over TLS.
- Request body cap `LUMEX_MAX_REQUEST_BYTES` (default 1 MiB) → `413`.
- Global rate limit `throttle:api` 60/min (user or IP); identity buckets
  (`login`, `register`, `password`, `verification`, `sensitive`) are
  configured in `config/lumex.php` and registered in `AppServiceProvider`
  with an IP+email compound key so rotating IPs does not bypass a
  per-account throttle. See
  [IDENTITY_AND_SECURITY.md §8](./IDENTITY_AND_SECURITY.md).
- Argon2id password hashing (`config/hashing.php`, memory 64 MiB, threads 2,
  time 4) with transparent rehashing on login.
- Sanctum stateful cookie auth, `Session::migrate()` on login, persistent
  `user_sessions` metadata for "sign out other devices"; revocation
  destroys the underlying Redis session id.
- Single authoritative permission resolver (`App\Support\RbacResolver`)
  cached in Redis, invalidated whenever a role/permission binding changes;
  no implicit super-admin bypass (`Gate::before` returns `null`).
- Append-only `audit_logs` (`App\Models\AuditLog::booted` refuses update /
  delete) populated via `IdentityEvent` → `RecordAuditEvent` with defensive
  credential stripping.
- Trusted proxies configurable via `TRUSTED_PROXIES` (disabled by default).
- Production error output stays safe (`APP_DEBUG=false`, generic 500 body).

Identity, authentication, RBAC, sessions, email verification, password
recovery, admin user management and rate limiting are implemented in
Backend V2; consult
[docs/backend/IDENTITY_AND_SECURITY.md](./IDENTITY_AND_SECURITY.md) for the
contract and operational runbook.

## 8. Request context & logging (implemented)

- `AssignRequestId` (prepended globally, so 404/405 are covered) assigns a
  UUID per request: echoed via `X-Request-Id` (CORS-exposed), stored on the
  request, shared into every log line via `Log::shareContext`
  (`request_id`, `method`, `path`, `locale`, and `actor_id` from the
  server-side authenticated user only), and reused by error bodies.
- API requests log an `api.request` line with status + `duration_ms`.
- `App\Support\LogRedactor` (Monolog processor) masks
  passwords/tokens/secrets/authorization/cookie/payment fields recursively.
- Channels: dev `stack` → `storage/logs/laravel.log`; production
  `LOG_CHANNEL=structured` writes JSON lines to
  `storage/logs/lumex.jsonl` with redaction + shared request context.
- Logs are never publicly served; `storage/` stays outside the document root.

## 9. Health & observability (implemented)

- `GET /api/v1/health/live` — application availability only (200).
- `GET /api/v1/health/ready` — MySQL `SELECT 1` + Redis `PING`; `503` with
  `status: degraded` when either fails. Bounded timeouts: PDO connect 3 s,
  Redis connect/read 2 s (`DB_CONNECT_TIMEOUT`, `REDIS_CONNECT_TIMEOUT`,
  `REDIS_READ_TIMEOUT`). Responses never contain hosts or credentials
  (asserted by `HealthEndpointTest`).
- `/up` framework health route remains for the web server itself.

## 10. Redis, cache and locks

- Single Redis 7.4 instance from the root compose stack. Namespaces:
  db 0 = sessions, queues, locks (`lumex-database-` key prefix),
  db 1 = cache (`lumex-cache-` prefix).
- Cache invalidation strategy: explicit `Cache::forget`/tags-by-convention
  keyed by domain entities (query-key parity with
  `client/src/lib/queryKeys.ts` invalidation map). MySQL stays authoritative
  for all persistent business and financial records — cache is disposable.
- Distributed locks via Laravel's `DB::transaction` + `Cache::lock`
  (future stock/quote paths).

## 11. Queue architecture (native Redis queues)

- `QUEUE_CONNECTION=redis` with `after_commit: true` — jobs dispatch only
  after the surrounding transaction commits; `DomainJob` additionally
  implements `ShouldQueueAfterCommit`.
- Queue priorities (worker order): `notifications,default,imports,media`.
- Defaults on `DomainJob`: 3 tries, backoff 10/30/60 s, timeout 60 s
  (< `retry_after` 90 s). Failed jobs persist to `failed_jobs`
  (`queue:work --retry-…`, inspect with `queue:failed`).
- Jobs must be idempotent (operation ids / unique keys) — safe re-delivery.
- Prepared for future async work: product imports, media processing,
  notification fan-out, scheduled campaigns, inventory maintenance.
  No fake jobs exist in V1; external providers stay inactive (Mailpit).
- Worker runs through the existing Makefile stack (`make dev` starts
  `queue:listen`); no Horizon/Supervisor image is added.

## 12. Realtime architecture (Reverb)

- `BROADCAST_CONNECTION=reverb`; `php artisan reverb:start` on 127.0.0.1:8080
  (existing root compose/Makefile service — no new container).
- `App\Events\DomainEvent` base: after-commit dispatch (`$afterCommit` +
  `ShouldDispatchAfterCommit`); broadcasting subclasses implement
  `ShouldBroadcast` with stable dotted names (`product.changed`, …).
- Channel authorization (`routes/channels.php`) mirrors the frontend topics
  (`client/src/services/realtime/types.ts`): `public`, `admin`,
  `customer.{id}`, `chat.{id}` — deny-by-default; customers only their own
  topic; `admin`/`chat` stay closed until V2 RBAC/support.
- Public events carry public-safe hints only (ids, slug, active, stock
  flags). Financial, customer and auth payloads never broadcast publicly.
- The existing frontend realtime stack (BroadcastChannel/socket transports,
  dev relay) is untouched in V1; Reverb is prepared, not forced.

## 13. Storage architecture

Disks (`config/filesystems.php`):

- `public` → `storage/app/public` — product/category/brand/CMS media,
  served via `php artisan storage:link` (public by design).
- `private` → `storage/app/private` — invoices, import files, business
  documents; never symlinked, served only through authorized responses.
- `tmp` → `storage/app/tmp` — short-lived scratch, pruned by the scheduler.
- `s3` — prepared for future S3-compatible storage; inactive without
  real credentials (never enabled implicitly).

Path conventions: `products/{id}/…`, `categories/{id}/…`, `brands/{id}/…`,
`cms/banners/…`, `documents/…`, `imports/…`, `invoices/…`.

## 14. Scheduler

`routes/console.php` (run `php artisan schedule:work` in dev when needed;
cron in production — the existing `make dev` targets react, laravel, reverb
and the queue worker):

- `lumex:prune-temp` daily 03:30 (real tmp cleanup, overlap-protected).

Business schedules (promotion activation/expiry, reservation expiry, offer
rotation, notification processing) are registered in V2 when the operations
exist. No fake scheduled functionality.

## 15. Localization architecture (implemented)

- App locale `hy`, fallback `ru` (`config/app.php`); `SetLocale` middleware
  (prepended globally alongside `AssignRequestId`) resolves per request:
  `?locale=` → authenticated user preference (V2 hook) → `Accept-Language`
  → `config('lumex.default_locale')`; only `config('lumex.locales')` pass.
- API error bodies keep stable machine-readable `code` fields (contract);
  the `message` field is rendered from `lang/{hy,ru,en}/api.php` catalogs
  via `ApiExceptionRenderer::message()`. The frontend owns its own
  presentation copy — backend system strings are never reused as UI text.
- Future localized content (products, categories, CMS, notifications,
  validation, business errors) uses per-locale columns/tables — admin-
  authored content is preserved as authored, never auto-translated.

## 16. Frontend integration strategy

- The React facade (`client/src/services/apiClient.ts`) stays intact.
  Transport selectors (`VITE_API_TRANSPORT=http`, `VITE_AUTH_MODE=backend`)
  opt individual slices into HTTP; demo mode (IndexedDB) remains the default.
- V1 delivers the shared contract plumbing (error shape, request ids, CSRF
  cookie, CORS, pagination shape). V2 implements slices in the order the
  frontend already expects — see
  [FRONTEND_CONTRACT_MAP.md](FRONTEND_CONTRACT_MAP.md).
- IndexedDB, demo records and UI components are not modified or removed.

## 17. Development startup (existing workflow — preserved)

```bash
make setup          # env files + composer/npm deps + APP_KEY (idempotent)
make infra-up       # Docker MySQL :3306, Redis :6379, phpMyAdmin, Mailpit
make migrate        # php artisan migrate (never fresh/wipe)
make dev            # react :3000, laravel :8000, reverb :8080, queue worker
make status         # service + container status
make stop           # stop app services (Docker stays up)
```

Prerequisites: PHP 8.2+ (developed on 8.5) with `pdo_mysql`, `redis`,
`mbstring`, `intl`, `bcmath`, `pcntl`; Composer 2; Docker for the root
compose stack. Service addresses: frontend `localhost:3000`, backend
`localhost:8000`, Reverb `127.0.0.1:8080`, phpMyAdmin `localhost:8081`,
Mailpit `localhost:8025`.

## 18. Verification

`cd server && php artisan test` covers:

- `HealthEndpointTest` — live/ready semantics, fail-fast degradation,
  no credential leakage.
- `ApiErrorContractTest` — machine-readable 404, no stack traces,
  security headers, request-id/header parity, 413 size guard.
- `RequestContextTest` — request id propagation, hy/ru locale resolution,
  client-supplied actor headers ignored.
- `LogRedactorTest` — recursive sensitive-key redaction.
- Money semantics (integer minor units, lossless split, percentage rounding,
  currency and precision guards) were verified directly against
  `App\Domain\Money`; a permanent test suite for it lands with the pricing
  slice rather than as new V1 test infrastructure.

## 19. Catalog (V3 — implemented)

Backend V3 adds the authoritative **catalog & product management** domain on top
of this foundation: hierarchical categories, brands, products with AR/RU
translations, dynamic typed attributes, variants, media, relationships, the
public storefront read API, the full admin CRUD API, CSV/JSON import & export,
Redis read caching and Reverb catalog events — all reusing the V2 RBAC, audit,
request-context and localization plumbing and the conventions in this document.
It owns **no inventory** (V4) and **no campaign pricing** (V5). The complete
design, table map, layering and confidentiality model are specified in
[CATALOG_ARCHITECTURE.md](./CATALOG_ARCHITECTURE.md).

## 20. Inventory, Warehouses, Suppliers & Procurement (V4 — implemented)

Backend V4 turns the catalogue into a stocked, buyable one on the same
foundation. **Inventory** adds physical warehouses, per-warehouse balances, an
append-only movement ledger (the single writer is `InventoryEngine`),
reservations, manual adjustments, inter-warehouse transfers, cycle counts,
opening-balance imports and server-derived public availability. **Procurement**
adds supplier master data, supplier↔sellable mappings, the purchase-order
lifecycle with an exact frozen commercial snapshot, goods receipts that post real
stock + moving weighted-average cost, supplier returns, and threshold-driven
replenishment — with no payments or accounting entries (a later phase).

Both slices reuse the V2 RBAC/audit/request-context/localization stack and the V3
catalog patterns (thin controllers → Actions → Resources, after-commit audited
broadcasts, versioned cache invalidation, integer minor-unit money, hy/ru/en
parity). Supplier data, purchase prices and cost are strictly confidential and
never reach a public, cached or broadcast projection. The full designs are
specified in [INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) and
[PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md).

## 21. Pricing, Promotions & Commercial Engine (V5 — implemented)

Backend V5 adds the authoritative **commercial pricing** domain. A single
`PricingEngine` is the only source of every price the platform emits — catalog
cards, PDP prices, cart validation, admin previews and (from V6) checkout quotes.
It composes four collaborators: `PriceListResolver` (retail/wholesale/VIP/customer
price lists with deterministic eligibility), `PromotionEngine` (the one promotion
concept — discounts, campaigns, promo rules, daily offers, coupon-triggered deals —
with a documented non-stacking precedence policy), `CouponValidator` (pure benefit
math plus a transactional, idempotent reservation boundary ready for V6 checkout),
and `TaxResolver` (configured-only tax, never a hardcoded rate). Money stays integer
minor units (AMD luma) with the nearest-10-AMD price lattice; a sellable without a
valid price is never purchasable and never zero-priced. The slice reuses the V2
RBAC/audit/localization stack and the V3/V4 patterns (thin controllers → Actions →
Resources, after-commit audited broadcasts, Redis read caching isolated per
customer/group, versioned writes) and adds public/admin pricing APIs, bulk
preview→confirm price management, and price import/export on the existing queue.
In `http` mode the frontend never re-derives or overrides an authoritative server
quote. **Order placement and coupon consumption remain V6.** The full designs are
specified in [PRICING_ARCHITECTURE.md](./PRICING_ARCHITECTURE.md) and
[PROMOTION_ARCHITECTURE.md](./PROMOTION_ARCHITECTURE.md).

## 22. Cart, Checkout & Orders (V6 — implemented)

Backend V6 ships the authoritative commerce core on top of V5 pricing. One
`CartEngine` owns guest + customer carts (opaque `X-Cart-Token`/cookie identity,
guest-cart merging on login, owner-scoped address book) and never stores price
truth — every cart read re-quotes through `PricingEngine` and no cart item ever
reserves stock. One `CheckoutEngine` owns session-scoped checkout (opaque uuid,
config-driven delivery/payment validation, authoritative re-quotation with a
material-change confirmation gate) while honoring two hard boundaries: no
delivery date or fee is fabricated (V7 delivery) and no payment is processed
(V7 payments). `PlaceOrder` is the single atomic, MySQL-transactional placement
Action: database-backed idempotent replay (claim first, request-stable
fingerprint), immutable item/commercial/address snapshots, `InventoryEngine`
reservations created COMMITTED so confirmed orders never lose stock and
concurrent placements cannot oversell, and the coupon reserve+consume pair
against the V5 redemption ledger (guests cannot redeem). Orders carry four
independent state dimensions (status / payment / fulfillment / delivery) with
an enum edge table, `expectedVersion` optimistic locking, history rows, RBAC
grants `orders` / `orders.fulfill` / `orders.documents`, cancellation with
exactly-once restocking, and after-commit audit + Reverb broadcasts
(`OrderEvent` audited; broadcast-only `ShopperEvent` for cart/checkout signals;
`OrderCache` family-versioned reads). The frontend gains an isolated
`commerceApi` transport (`orders.ts` / `ordersTransport.ts`) with strict
demo/backend separation — no silent mock fallback. Full designs:
[CART_ARCHITECTURE.md](./CART_ARCHITECTURE.md),
[CHECKOUT_ARCHITECTURE.md](./CHECKOUT_ARCHITECTURE.md) and
[ORDER_ARCHITECTURE.md](./ORDER_ARCHITECTURE.md). Payments, delivery promises,
documents and RMA remain V7.
