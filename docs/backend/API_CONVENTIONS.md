# LUMEX API Conventions — `/api/v1`

Rules for every endpoint served by the Laravel backend. The V1 foundation
implements the plumbing (routing prefix, middleware stack, error contract,
health endpoints); business endpoints arrive in Backend V2 following exactly
these conventions. Client reference: `client/src/services/http/client.ts`.

## 1. Routing groups

- All API routes live in `server/routes/api.php` under the prefix
  `/api/v1` (set via `apiPrefix` in `bootstrap/app.php`).
- Three groups by audience:
  - **public** — no authentication (catalog reads, health).
  - **authenticated** — `auth:sanctum` cookie session (customer APIs).
  - **administrative** — `auth:sanctum` + role abilities/policies
    (`/admin/...` prefix, RBAC in V2).
- Versioning is URL-based (`v1`); breaking changes introduce `v2` — never
  mutate a shipped v1 response shape.
- Implemented in V1: `GET /health/live`, `GET /health/ready`,
  `GET /openapi.yaml` (non-production only). See `server/docs/openapi.yaml`.

## 2. Request conventions

- JSON request bodies (`Content-Type: application/json`), strict size limit
  `LUMEX_MAX_REQUEST_BYTES` (default 1 MiB) → `413 PAYLOAD_TOO_LARGE`.
- Query parameters: `page`, `pageSize` (capped by `config('lumex')` limits in
  V2), `filter[...]`, `sort=field,-other` (sortable fields declared per
  Resource), `locale=hy|ru`.
- Unsafe methods (POST/PUT/PATCH/DELETE) from the SPA carry the CSRF header
  `x-csrf-token` echoing the readable `lumex_csrf` cookie (double-submit),
  plus the HttpOnly session cookie (`credentials: include`).

## 3. Response conventions

- Entities are returned **unwrapped** (no `data` envelope).
- Collections: bare JSON arrays.
- Paginated admin lists:
  `{ "items": [...], "page": n, "pageSize": n, "total": n, "totalPages": n }`
  (matches `client/src/services/http/adminUsers.ts`; produced by
  `App\Http\Resources\PaginatedResource`, never hand-built in a controller).
- Serialization is always via `App\Http\Resources` — controllers never
  hand-build JSON.
- Timestamps are ISO-8601 UTC; consumers localize (business display timezone
  `Asia/Yerevan` is a frontend/report concern, `config('lumex.business_timezone')`).
- Monetary values are integers in minor units or fixed-precision decimal
  strings — never floating point.
- Empty deletes answer `204 No Content` (frontend already expects this).

### Status codes

| Situation | Code |
| --- | --- |
| Created | 201 |
| OK | 200 |
| Accepted (async job) | 202 |
| No content (delete) | 204 |
| Malformed input (non-validation) | 400 |
| Not authenticated | 401 |
| Forbidden (policy) | 403 |
| Not found | 404 |
| Method not allowed | 405 |
| State/idempotency conflict | 409 |
| Payload too large | 413 |
| Validation failed | 422 |
| Rate limited | 429 |
| CSRF mismatch | 419 |
| Server failure | 500 |
| Dependency unavailable (readiness) | 503 |

## 4. Error contract (implemented)

Every non-2xx `/api/v1` response is rendered centrally by
`App\Exceptions\ApiExceptionRenderer`:

```json
{
  "statusCode": 422,
  "code": "VALIDATION_ERROR",
  "message": "The given data was invalid.",
  "details": { "errors": { "field": ["…"] } },
  "requestId": "8b0a…"
}
```

- `code` is stable, SCREAMING_SNAKE_CASE, machine-readable; clients branch
  on it, never on `message`.
- `details` is present only when meaningful (validation errors, conflict
  context).
- Domain failures extend `App\Exceptions\ApiException(statusCode, errorCode,
  message, details)`.

### Registry of stable codes

Framework/plumbing (live since V1): `VALIDATION_ERROR`, `UNAUTHENTICATED`,
`FORBIDDEN`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `CONFLICT`,
`PAYLOAD_TOO_LARGE`, `CSRF_TOKEN_MISMATCH`, `RATE_LIMITED`,
`SERVICE_UNAVAILABLE`, `INTERNAL_ERROR`.

Frontend-expected domain codes to implement in V2 (already consumed by
`client/src/services`): `SLUG_TAKEN`, `MAX_DEPTH`, `CATEGORY_IN_USE`,
`INVALID_PARENT`, `VERSION_CONFLICT`, `SESSION_EXPIRED`, `USER_BLOCKED`.

New codes are added here and in `server/docs/openapi.yaml` together with the
endpoint that emits them. Codes are never reused for different meanings.

## 5. Identifiers & headers

- Every response carries `X-Request-Id` (UUID, assigned by the
  `AssignRequestId` middleware before routing, exposed via CORS, mirrored in
  `requestId` of error bodies and shared into all log context).
- Resource identifiers are opaque strings (ULID/UUID-like) to preserve
  frontend IndexedDB ids during migration; `ETag`/`version` fields support
  optimistic concurrency (`VERSION_CONFLICT` on stale `expectedVersion`).

## 6. Rate limiting

- `throttle:api` — 60 requests/min per authenticated user (else per IP) on
  the whole API group.
- `throttle:auth` — 10/min per IP, reserved for V2 auth endpoints.
- Violations answer `429 RATE_LIMITED` through the shared error contract.

## 7. Validation

- Form Requests under `App\Http\Requests\Api\V1` per mutating endpoint;
  `authorize()` handles ability checks, `rules()` the payload.
- Failures always surface as `422 VALIDATION_ERROR` with `details.errors`
  keyed by field (dot notation for nested payloads).
- Messages render in the request locale (hy/ru, `SetLocale` middleware);
  clients rely on `code` + field keys, not message text.

## 8. Pagination, filtering, sorting (V2 rule set)

- Cursor or page pagination via Laravel's paginator, emitted through
  `App\Http\Resources\PaginatedResource` (the only place the envelope is
  built). Default page size and hard cap come from `config/lumex.php`
  (`pagination.per_page` 25, `pagination.max_per_page` 100) — clamp
  `pageSize` in the Form Request, never trust the client value.
- Filtering/sorting are allowlisted per Resource (`sortable`, `filterable`
  metadata); unknown fields are ignored, never passed to SQL.
- N+1 is prevented with eager loads; list responses include only fields the
  consuming screen needs.

## 9. What V1 deliberately does not expose

- No business endpoints, no auth endpoints, no admin endpoints yet.
- No token-in-localStorage flow anywhere (cookie session only).
- Error responses never contain stack traces, SQL, host names or secrets.

## 10. Catalog endpoints (V3 — now live)

The §9 "no business/admin endpoints yet" note is superseded for the catalog
domain. V3 ships:

- **Public** `/api/v1/catalog/*` (products, product, categories, category,
  brands, brand, search, filters, related) — no auth, published-only, projected
  through non-admin Resources so supplier/cost columns are structurally absent
  and stock is never fabricated.
- **Admin** `/api/v1/admin/catalog/*` — full CRUD + lifecycle + bulk for
  products/variants/media/relations/attributes/options and CRUD for
  categories/brands, plus import (`202`, queued) and export (file download).
  Gated by `auth:sanctum` + `active` + `can.permission:{products|categories|brands}`
  and Policy checks; every mutation is audited in its Action.

All follow the existing envelope (`PaginatedResource`), machine-code errors,
allowlisted sorts/filters and integer-minor-unit money rules above. Full details:
[CATALOG_ARCHITECTURE.md](./CATALOG_ARCHITECTURE.md).

### Inventory & procurement surfaces (V4 — added)

- **Inventory/warehouses** `/api/v1/admin/{warehouses,inventory}/*` under
  `can.permission:inventory` — overview, per-sellable picture, movements,
  adjustments (idempotent, `201`/`200 replayed`), reservations, transfers and
  counts with one endpoint per lifecycle verb, plus opening-balance imports.
- **Suppliers & purchasing** under `can.permission:suppliers` (master data),
  `purchases` (+ `purchases.manage` for approve/close/receipt-cancel) and the V2
  `returns` grant (supplier returns). PO/receipt/return numbers are
  server-derived; request bodies are camelCase except `UpsertSupplier` (documented
  snake_case columns).
- Supplier rows, purchase prices and moving cost never appear on a public route,
  cache projection or broadcast payload; cost detail on inventory responses
  requires `products.costPrice`. Full contracts:
  [INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) §12 and
  [PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md) §11.

### Pricing & promotion surfaces (V5 — added)

- **Public** `/api/v1/{pricing,coupons}/*` (`pricing/price`, `pricing/daily-offer`,
  `pricing/quote`, `pricing/quotes/{publicId}` owner-only, `coupons/validate`,
  `coupons/reserve` authenticated) — camelCase bodies, `throttle:quote` /
  `throttle:coupon`; money renders as AMD **major** numbers, ids as strings.
- **Admin** `/api/v1/admin/pricing/*` — each capability-gated (`priceLists`,
  `coupons`, `customerPricing`, `taxConfig`, `pricingHistory`, `bulkPrices`,
  `priceListImport`), while promotions/daily-offers authorize through their policy
  (`discounts` \| `content.merchandising`). Writes carry `expectedVersion`, run in a
  transaction, append `price_history`, and answer `201`+`created:true` on store.
- **Every price comes from `PricingEngine`** — controllers and the browser never
  compute money; a missing price is `null` (not purchasable), never `0`. Bulk uses
  preview→confirm; export streams a raw file body (no JSON envelope). Full
  contracts: [PRICING_ARCHITECTURE.md](./PRICING_ARCHITECTURE.md) and
  [PROMOTION_ARCHITECTURE.md](./PROMOTION_ARCHITECTURE.md).

### Content, media & communication surfaces (V9 — added)

- **Public** `/api/v1/site/content` — the whole storefront CMS in one cached read
  (no auth, identical for every visitor, drafts and private media structurally
  absent); `/api/v1/chat/*` and `/api/v1/notifications/*` are public and
  guest-capable, with ownership resolved server-side from the session, the
  server-issued chat binding cookie or the caller's identity — never from an id in
  the URL or body.
- **Admin content** `/api/v1/admin/content/*` — list, read, versions, save,
  publish/unpublish/schedule/revert, completeness and preview. The route keeps the
  session; the **capability is per kind**, resolved inside `ContentEngine` from the
  loaded record (`ContentKind::capability()` mirrors `KIND_CAPABILITY` in
  `client/src/lib/contentRules.ts`), the same multi-capability precedent as
  `/admin/pricing/preview`. Page keys are `page:{slug}`, so `{key}` matches
  `[A-Za-z0-9:_\-]+` and static segments are registered first.
- **Admin media** `/api/v1/admin/media/*` under `can.permission:content.media` —
  real multipart uploads (`throttle:sensitive`), replacement, alt + folder, usage,
  an authorized download for private documents and a usage-guarded delete. Bytes
  live on a Laravel disk; the stored path is generated, so a client filename can
  neither traverse nor collide.
- **Admin support inbox** `/api/v1/admin/chat/*` under `can.permission:chats` —
  conversations, one thread, reply, and a patch carrying status, assignee,
  internal note and `orderId`. Threads are uuid-addressed: a numeric id in an inbox
  URL would enumerate every other customer's conversation. `orderId` is the
  server's **numeric** order id (`/^\d{1,20}$/`, verified to exist).
- **Outbox & templates** `/api/v1/admin/outbox/*` under `can.permission:outbox`
  (managers) and `/api/v1/admin/notification-templates` — reads behind `outbox`,
  the save behind `settings`, because rewriting the copy every future customer
  receives is not support work.
- **Stable codes added**: `CONTENT_INVALID`, `CONTENT_EXISTS`,
  `CONTENT_NOT_DELETABLE`, `CONTENT_PUBLISHED`, `INVALID_STATUS`, `INVALID_DATE`,
  `VERSION_NOT_FOUND` (alongside the existing `VERSION_CONFLICT`, `NOT_FOUND`,
  `FORBIDDEN`); `MEDIA_REQUIRED`, `MEDIA_MISSING`, `MEDIA_TOO_LARGE`,
  `MEDIA_IN_USE` (409); `CHAT_ACCESS_DENIED`, `CHAT_PROFILE_REQUIRED`,
  `INVALID_CHAT_PROFILE`, `EMPTY_MESSAGE`, `MESSAGE_TOO_LONG`, `RATE_LIMITED`,
  `INVALID_MANAGER`, `INVALID_ORDER` (422).
- **Delivery is never simulated**: an outbox row becomes `sent` only because a real
  transport accepted it; a refusal retries on a doubling backoff and then parks
  `failed` with the provider's own words. Full contracts:
  [../API_CONTRACT.md](../API_CONTRACT.md) §7 and
  [../CONTENT.md](../CONTENT.md) §12.
