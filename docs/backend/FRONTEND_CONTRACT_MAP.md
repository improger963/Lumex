# LUMEX Frontend → Backend Contract Mapping

> **Status update (real-backend migration).** The IndexedDB demo mode, the mock-API
> modules and the transport/auth mode selectors (`VITE_API_TRANSPORT`,
> `VITE_AUTH_MODE`) described below have been **removed**: the client is HTTP-only and
> every facade method round-trips the Laravel backend. This map is kept as the
> foundational reference for how the frontend surface maps onto backend domains;
> historical status notes ("V1 status", "demo", "transport selector") describe the
> state at the time each slice shipped.

Foundation-phase map of the React application
(`client/src/services/`) onto the Laravel backend.

## 1. Transport & auth plumbing (already wired in the frontend)

| Frontend module | Expectation from the backend |
| --- | --- |
| `services/http/client.ts` | Base URL `VITE_API_BASE_URL` + `/api/v1`; `credentials: include`; error body `{ statusCode, code, message, details?, requestId }`; `X-Request-Id` response header exposed via CORS; CSRF cookie `lumex_csrf` echoed as `x-csrf-token` on POST/PUT/PATCH/DELETE; 204 for empty deletes. V1 status: **fully implemented** (renderer, middleware, CORS). |
| `services/http/auth.ts` | `/auth/login`, `/auth/register`, `/auth/me`, `/auth/logout`, `/auth/logout-all`, `/auth/password/change`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/email/verify`, `/auth/email/resend`, `/auth/sessions`, `/auth/sessions/{id}` (DELETE), `/account/profile` (GET/PATCH). Codes: `SESSION_EXPIRED`, `USER_BLOCKED`, `INVALID_CREDENTIALS`, `EMAIL_TAKEN`, `WRONG_PASSWORD`, `TOKEN_INVALID`. V2 status: **fully implemented** (`App\Http\Controllers\Api\V1\{AuthController,PasswordController,EmailVerificationController,SessionController,AccountController}`, contract in [docs/backend/IDENTITY_AND_SECURITY.md](./IDENTITY_AND_SECURITY.md)). |
| `services/http/categories.ts` | `/categories` GET (bare array, public), POST, PATCH `/{id}`, DELETE `/{id}` (204), POST `/reorder` `{ parentId, orderedIds }`. Codes: `SLUG_TAKEN`, `MAX_DEPTH`, `CATEGORY_IN_USE`, `INVALID_PARENT`, `VERSION_CONFLICT`, `NOT_FOUND`. Server publishes `category.changed` when it answers (facade must not echo). V1 status: contract frozen; slice is first V2 candidate (selector already wired). |
| `services/http/adminUsers.ts` | `/admin/users` GET → `{ items, page, pageSize, total, totalPages }`; PATCH `/{id}` (`role` / `status` / `adminNote`); POST `/{id}/revoke-sessions` → `{ revoked }`. Role/status changes revoke all target sessions. V1 status: pagination shape adopted as the API convention and implemented as `App\Http\Resources\PaginatedResource`. V2 status: **fully implemented** (`Admin\UserController` + `UpdateUser` / `LogoutAllDevices` Actions; `LAST_ADMIN_PROTECTED` enforced server-side). |
| `services/apiClient.ts` | Facade over the HTTP transports; every method round-trips Laravel (the mock layer and mode selectors are removed). Backend-owned slices publish realtime events server-side after commit. |
| `services/http/content.ts` + `contentTransport.ts` | `GET /site/content` (one public aggregate: `siteInfo, navigation, home, banners, heroSlides, dailyOffer, announcement, benefits, cta, faq, consent, seo, pages, mediaUrls, nextScheduleChangeAt`); `GET /admin/content`, `/completeness`, `/preview`, `/{key}`, `/{key}/versions`; `PUT /{key}`, `POST /{key}/publish|unpublish|schedule|revert`; `POST /admin/content/pages`, `DELETE /admin/content/pages/{slug}`. Codes: `VERSION_CONFLICT`, `VERSION_NOT_FOUND`, `CONTENT_INVALID`, `CONTENT_EXISTS`, `CONTENT_NOT_DELETABLE`, `CONTENT_PUBLISHED`, `INVALID_STATUS`, `INVALID_DATE`, `NOT_FOUND`, `FORBIDDEN`. V9 status: **fully implemented** (`Admin\ContentController` + `Services\Content\ContentEngine`, contract in [CONTENT.md](../CONTENT.md) §12 and [API_CONTRACT.md](../API_CONTRACT.md) §7). |
| `services/http/media.ts` + `mediaTransport.ts` | `GET /admin/media`, `POST /admin/media` (multipart `file`, `filename`, `alt[hy]`, `alt[ru]`, `folder`, `visibility`), `POST /{uuid}/replace`, `PATCH /{uuid}`, `GET /{uuid}/usage`, `GET /{uuid}/download`, `DELETE /{uuid}`. Codes: `MEDIA_REQUIRED`, `MEDIA_MISSING`, `MEDIA_TOO_LARGE`, `MEDIA_IN_USE` (409); a non-image is refused by the `image` rule (`VALIDATION_ERROR`) and a private document additionally accepts `pdf`. The client transport adds `MEDIA_SOURCE_REQUIRED` (demo, no data URL) and `MEDIA_FILE_REQUIRED` (http, no bytes). V9 status: **fully implemented** (`Admin\MediaController` + `Services\Content\MediaLibrary` on the `public`/`private` disks). |
| `services/http/chat.ts` + `chatTransport.ts` | visitor: `GET|POST /chat/conversation`, `POST /chat/messages`, `POST /chat/read` (binding cookie, per-visitor budget). admin (`can.permission:chats`): `GET /admin/chat/conversations`, `/staff`, `GET|PATCH /admin/chat/conversations/{uuid}`, `POST …/messages`. Codes: `CHAT_ACCESS_DENIED`, `CHAT_PROFILE_REQUIRED`, `INVALID_CHAT_PROFILE`, `EMPTY_MESSAGE`, `MESSAGE_TOO_LONG`, `RATE_LIMITED`, `INVALID_MANAGER`, `INVALID_ORDER` (422), `VERSION_CONFLICT`. V9 status: **fully implemented** (`ChatController` / `Admin\ChatController` + `Services\Communication\ChatEngine`). |
| `services/http/notification.ts` + `notificationTransport.ts` | bell: `GET /notifications`, `POST /notifications/read-all`, `PATCH /notifications/{uuid}/read`; account: `GET|PUT /account/notification-preferences`; outbox (`can.permission:outbox`): `GET /admin/outbox`, `/export`, `POST /{uuid}/resend`; templates: `GET /admin/notification-templates` (outbox), `PUT /{key}` (settings). V9 status: **fully implemented** (`NotificationController`, `AccountNotificationController`, `Admin\OutboxController`, `Admin\NotificationTemplateController` + `Services\Communication\{NotificationCenter,Outbox,Preferences,TemplateRenderer}`). |

User projection (`BackendAuthUser`): `id, name, email, phone, role, roles[],
blocked, emailVerified, adminNote?, lastLoginAt, createdAt`. Roles:
`admin | manager | customer`.

## 2. Realtime contract (`services/realtime/types.ts`)

Topics: `public`, `admin`, `customer:{userId}`, `customer:visitor:{visitorId}`,
`chat:{conversationId}`. Event envelope: `{ id, type, topic, ts, actor, seq,
serverSeq?, version?, entityIds?, changedFields?, hint?, payload? }`.

Event types the backend must eventually emit (after commit, typed events):
`product.changed`, `price.changed`, `stock.changed`, `discount.changed`,
`coupon.changed`, `category.changed`, `brand.changed`, `settings.changed`,
`content.changed`, `order.created`, `order.status`, `payment.status`,
`return.changed`, `customer.changed`, `supplier.changed`, `purchase.changed`,
`user.changed`, `review.changed`, `notification.new`, `chat.message`,
`chat.read`.

Hints are public-safe only (`slug`, `active`, `price`, `stock`, …);
`adminOnly: true` hints stay on the admin topic. Max message 64 KiB.
V1 prepares Reverb + channel authorization (`routes/channels.php`,
`App\Events\DomainEvent`); it does not replace the frontend's existing
BroadcastChannel/socket transports.

**V9 status.** `content.changed`, `chat.message`, `chat.read` and `notification.new`
are emitted by `ContentEvent`, `ChatEvent` and `NotificationEvent` after commit
(`ShouldDispatchAfterCommit`), and `RealtimeClient` maps them onto the
`contentChanged` / chat / notification invalidation domains. Chat and notification
events carry a typed `payload`, not a hint. A thread broadcasts on `chat:{uuid}`
**and** `admin` (so the inbox badge moves with no thread open); a notification rides
`customer.{id}` and `admin` when staff are the audience. A guest with no server-side
session has no authorized channel — those rows stay durable and arrive on the next
bell fetch, so the broadcast is an optimization, never the record of delivery.
`ReverbTransport` (Pusher protocol) is selected when `VITE_REVERB_APP_KEY` is
configured; otherwise the client runs the BroadcastChannel fallback rather than
wiring a transport that can only report `offline` (see [REALTIME.md](../REALTIME.md)).

## 3. Domain map (IndexedDB store → future Laravel module)

| Frontend store / module | Laravel domain (V2+) | Notes |
| --- | --- | --- |
| `users`, `sessions`, `authApi` | Identity & RBAC | Sanctum cookie sessions; session list/revoke; password reset via notifications |
| `lib/permissions.ts` | Identity & RBAC | Policies + Gates; roles admin/manager/customer |
| `customers`, `mockApiCustomers` | Customers | Pricing groups, wholesale/VIP discounts |
| `products`, `productOperations` | Catalog | String ids preserved; `version` optimistic concurrency; soft delete + restore |
| `categories` | Catalog | Tree depth limit (`MAX_DEPTH`), reorder, in-use guard |
| `brands` | Catalog | Slug uniqueness |
| attributes/variants/compatibility (`types.ts`) | Catalog | Variant-level stock (`variantId` in stock events) |
| `stockMovements`, `mockApiInventory` | Inventory | Idempotent `operationId`, `expectedVersion`, row locks |
| `lib/pricing.ts` + `services/http/pricing.ts` / `pricingTransport.ts` | Pricing (V5) | Backend: authoritative card via `api.pricingApi` (`pricing.ts`/`pricingTransport.ts`, no mock fallback); `lib/pricing.ts` is demo-isolated only; `usePricing.ts` overlays server numbers |
| `promoRules`, `coupons`, `lib/promotions.ts` | Promotions (V5) | Backend: one `PromotionEngine` + `useAdminPricing.ts` unified admin; legacy `promoRules`/per-product discount are demo/legacy records only |
| cart/checkout (hooks + `mockApi`) | Cart & Checkout (V6) | Backend: `api.commerceApi` (`orders.ts`/`ordersTransport.ts`, no mock fallback) drives `/cart`, `/checkout`, guest `X-Cart-Token`; server quote is the only total source |
| `orders`, `orderTransactions`, `mockApiOrders` | Orders / Payments (V6 orders) | Backend: account orders/addresses + cancel via `commerceApi`; `ORD-` numbers, guest tracking token. Payment state is **not** a writable field against the backend: `adminUpdateOrderPaymentStatus` rejects with 501 and the order screen links to `/admin/payments` and `/admin/refunds` instead |
| `lib/delivery.ts` | Delivery | Delivery settings flow through `settings.changed` |
| `returns`, `mockApiReturns` | Returns (V7 §32–§43) | Demo: IndexedDB console. Backend: `api.commerceV7Api` → `RmaConsole.tsx` (`/admin/returns`, `/admin/returns/:id`) walks the real `ReturnEngine` lifecycle — authorize, receipt, inspection, dispositions, restock, complete, cancel. The two consoles are dispatched on transport; a backend session never writes the demo collection |
| payment intents / attempts / transactions, refund obligations | Payments & Refunds (V7 §08–§17, §38–§40) | Backend-only: `PaymentsPage.tsx` (`/admin/payments`) and `RefundsPage.tsx` (`/admin/refunds`). No demo counterpart, so demo transport renders a notice and every read rejects rather than fabricating money |
| `suppliers`, `purchases`, `purchaseReceipts` | Suppliers / Purchases | Receive → stock; cost application (`product.changed` cost hint, admin only) |
| `financialAdjustments`, `lib/finance.ts`, `mockApiFinance` | Finance | Frontend today: client-side management **estimates** (period P&L from frozen order cost snapshots). Backend V8 shipped the accounting **core** — `FinanceEngine` double-entry journal, chart of accounts, settlement accounts, periods, admin API ([FINANCE_ARCHITECTURE.md](./FINANCE_ARCHITECTURE.md)); not yet wired behind a transport selector |
| `content`, `mockApiContent` | Content & Media | **Done (V9 §1)** — `content_records` + `ContentEngine`; the client model, keys, lifecycle and fallback chain are unchanged, the server is now the authority. Draft/publish/schedule/revert versions; `content.changed`; one cached public aggregate per page view ([CONTENT.md](../CONTENT.md) §12) |
| `media` | Content & Media | **Done (V9 §2)** — `media_assets` on the `public`/`private` disks; master + WebP derivative, alt text, folders, usage-guarded delete, authorized download for private documents; `content.changed` kind=media |
| `reviews`, `callbacks`, `newsletter`, `backInStock` | Communication / Merchandising | Moderation queue events |
| `chatConversations`, `chatMessages` | Communication | **Done (V9 §3)** — `chat_conversations` / `chat_messages`, uuid-addressed, anonymous start that links to a user without losing history, optional `order_id` link, per-side unread counters, staff-only `internal_notes`, binding-cookie ownership, `throttle:chat` + a per-visitor budget. Private `chat:{uuid}` channels plus `admin` for the inbox badge ([API_CONTRACT.md](../API_CONTRACT.md) §7E) |
| `outbox`, `notificationTemplates`, `notificationPreferences`, `inAppNotifications` | Notifications | **Done (V9 §3)** — `outbox_messages` is both the delivery log and the queue (`status` becomes `sent` only because a transport accepted it), `notification_templates` (hy/ru per key, admin-editable), `notification_preferences` (five event groups × two channels, identity by user/email/phone so a guest is resolvable), `in_app_notifications` (the bell). `OutboxMail` through the configured SMTP transport (Mailpit in dev); `lumex:deliver-outbox` sweeps stranded rows |
| `settings` | Settings (per-domain) | Public-safe vs admin-only split (`publicSafe` / `adminOnly` hints) |
| `auditLogs` | Audit & Security | Append-only audit trail |
| `retailBackup.ts`, `adminImportDatabase` | Audit & Security / imports | Export/import commands; never demo-as-real data |
| `lib/merchandising.ts`, `lib/recommendations.ts`, `lib/offerSource.ts` | Merchandising / Analytics inputs | Daily offer rotation via Scheduler |
| `lib/queryKeys.ts` | — | Frontend cache invalidation map; backend events must keep the same domain keys |

## 4. Incomplete or conflicting contracts (identified, not silently changed)

1. **Login response `token`** — `services/http/auth.ts` documents that the
   SPA itself never stores a token (HttpOnly Sanctum cookie is the session
   source of truth); the response's raw `token` field exists "for machine
   clients". The backend must keep cookie auth authoritative and return the
   field only for non-browser clients — no localStorage credentials anywhere.
   Semantics preserved; which machine clients actually need it is a V2
   decision.
2. **`customer:visitor:{visitorId}` topic** — the frontend defines anonymous
   visitor realtime topics, but there is no server-side identity for
   visitors yet (no `visitorId` claim to authorize against).
   `routes/channels.php` intentionally does not open it; design (signed
   visitor tokens or public-safe-only payloads) is a V2 decision.
   **V9 leaves it closed on purpose**: a guest's notification and chat rows are
   durable and reach the guest through the next bell fetch / the binding cookie, and
   inventing a guest broadcast identity would be a weaker auth surface, not a
   stronger one. `visitorId` is generated with `Math.random()` in
   `client/src/lib/notifications.ts`, so it is an identifier, never a secret — the
   thread is authorized by the server-issued HttpOnly `lumex_chat_access` cookie, not
   by a value in the request body.
3. **Reorder + pagination semantics** — `categories.ts` sends whole-tree
   `orderedIds`; `adminUsers.ts` uses the paged shape. Both are accepted as
   conventions (bulk action vs list read), but sorting/filtering query
   parameters are not yet exercised by any frontend caller — the V2 list
   endpoints define them first, then the client adopts them.
4. **Realtime sequence model** — frontend events carry client-generated
   `id`/`seq` in mock mode; server events will use `serverSeq` after commit.
   The resync contract (`resync(topic, lastEventId)`) needs a server replay
   window per topic — bounded retention to be specified in V2.
5. **Demo ids vs backend ids** — IndexedDB ids are string ULID-like already;
   no conflict, but the backend must not assume UUID v4 format validation.

## 5. Implementation order recommended for V2

1. Auth + users + RBAC (client speaks backend auth only).
   **Done — see [IDENTITY_AND_SECURITY.md](./IDENTITY_AND_SECURITY.md).**
2. Categories (transport selector already wired, server-published events).
   **Done — V3 category tree, admin CRUD, reorder, per-category attributes.**
3. Admin users directory. **Done (V2 §10 — `Admin\UserController`).**
4. Products / brands / pricing / inventory (largest facade surface).
   **Products, brands, attributes, variants, media, relations, search, filters,
   import/export and the public/admin catalog APIs are Done (V3 — see
   [CATALOG_ARCHITECTURE.md](./CATALOG_ARCHITECTURE.md)).** Authoritative
   pricing, promotions, coupons, tax, quotes, bulk and import/export are Done
   (V5 — see [PRICING_ARCHITECTURE.md](./PRICING_ARCHITECTURE.md) and
   [PROMOTION_ARCHITECTURE.md](./PROMOTION_ARCHITECTURE.md)); the catalog still
   stores base price + cost, and every commercial number now flows through the
   single `PricingEngine` — the browser never re-derives an authoritative price.**
5. Orders / checkout / payments / delivery / returns.
6. **Inventory, warehouses, suppliers, purchases and goods receipts are Done
   (V4 — see [INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) and
   [PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md)): balances, the
   movement ledger, reservations, transfers, counts, opening imports,
   server-derived availability, supplier master data, the PO lifecycle, receipts
   (stock + moving cost) and replenishment. Finance ledger/reporting remain a
   later phase; V4 stores a frozen PO snapshot and per-movement cost but posts no
   payments or accounting entries.**
6b. **Finance / accounting core is Done (V8 — see
   [FINANCE_ARCHITECTURE.md](./FINANCE_ARCHITECTURE.md)): one `FinanceEngine`
   (balanced double-entry, durable idempotency, fail-closed period enforcement,
   immutable append-only journal + compensating reversal), the chart of accounts,
   settlement accounts, financial periods and the admin finance API. The
   domain-originated postings landed afterwards: receivables, revenue recognition
   and COGS (V8.2), supplier GRNI/invoices/payables/advances (V8.2.3), treasury
   income/expense/transfers plus refund execution and return restock (V8.3.1/2).
   The §4 report endpoints and the frontend finance/CRM transport selector are
   **Done as of V8.3.3** — `api.financeV83Api` / `api.crmApi`
   (`client/src/services/http/financeV83Transport.ts`) drive
   `/admin/finance/treasury`, `/admin/finance/reports`, `/admin/crm/followups`,
   the customer-record CRM panels and the dashboard executive snapshot. That
   surface is backend-only: in demo transport it rejects instead of reading
   IndexedDB, so no admin screen can render invented money.**
7. CMS / media / notifications / support / marketing / analytics.
   **CMS, the media library, the notification centre and the support inbox are Done
   (V9 — see [CONTENT.md](../CONTENT.md) §12 and
   [API_CONTRACT.md](../API_CONTRACT.md) §7):** `content_records` + `ContentEngine`
   behind `GET /site/content` and `/admin/content/**`, `media_assets` +
   `MediaLibrary` behind `/admin/media/**`, `chat_conversations` / `chat_messages` +
   `ChatEngine` behind `/chat/**` and `/admin/chat/**`, and
   `in_app_notifications` / `outbox_messages` / `notification_templates` /
   `notification_preferences` behind `/notifications`, `/account/notification-preferences`,
   `/admin/outbox` and `/admin/notification-templates`. Marketing analytics and the
   review / callback / newsletter moderation queue remain open.

Each slice: Form Requests → Actions/Domain services → Resources → policies →
after-commit events → OpenAPI update. Demo mode stays available throughout.
