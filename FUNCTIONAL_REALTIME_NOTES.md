# LUMEX — Functional Hardening & Realtime Layer Notes

## Summary of Phases A–D

### Phase A — Audit & Baseline Fixes
- Fixed `ProductPage` variant stock subtraction bug on repeated cart additions and inactive product 404 handling.
- Added idempotency key deduplication (`meta.idempotency:<key>`) and variant-level stock decrement/restore inside atomic IndexedDB order transactions (`src/services/mockApi.ts`).
- Fixed `useOrders` / `apiClient` invalidation gaps so catalog, product detail, cart, checkout, track-order, orders, chats, and dashboard stay in sync via `src/lib/queryKeys.ts`.

### Phase B — Realtime Layer & Dev WebSocket Relay
- Implemented transport-agnostic `RealtimeTransport` interface + `BroadcastChannelTransport` (with `localStorage` storage-event fallback) and `WebSocketTransport` (`VITE_WS_URL`, exponential backoff + jitter, ping/pong heartbeat, FIFO offline queue, 64 KB limit).
- Built `RealtimeClient` (`src/services/realtime/RealtimeClient.ts`) with typed discriminated-union event contracts (`src/services/realtime/types.ts`), 500-entry LRU dedupe, `tabId` echo suppression, per-topic `seq` ordering & gap resync, >20/200ms burst collapse, and 5-minute hidden-tab pause + visibilitychange resync.
- Built standalone Node WebSocket dev relay (`server/dev-relay.mjs`, `npm run relay`, `.env.example`) validating HMAC demo tokens, 64 KB message cap, 30 msg/s rate limit, and topic/role RBAC.

### Phase C — Live Realtime Features (Zero Visual Redesign)
- **Storefront**: Live updates for open Catalog, `ProductPage` ("only N left" notice + live unavailable banner on mid-session deactivation while direct URL loads render 404), `CartPage`, `CheckoutPage` (live price-change/unavailability notices), `TrackOrderPage`, `OrderDetailPage`, `NotificationsPage` / `NotificationBell`, and store settings propagation.
- **Admin**: Live dashboard KPI/counter updates, non-reflowing `new-orders-banner` ("N new — show") on `OrdersListPage`, live unread chat badges, live typing indicator (throttled + 4s auto-expire), read receipts, delivery state (`sending` / `sent` / `failed` with retry), `data-message-status="persisted"`, and multi-staff `useAdminPresence` (`ProductFormPage`, `OrderDetailPage`) combined with optimistic `expectedVersion` `ConflictDialog`.

### Phase D — Security, Reliability & Performance
- Added RBAC enforcement across all admin/manager endpoints (`requireAuthorizedSession`), URL guards (`RequireAdminRole`), and realtime topics/events (`permissions.ts` + `server/dev-relay.mjs`).
- Fixed `useWishlist` IDOR gap in `src/services/mockApiExtensions.ts` (`assertWishlistAccess` for `user:*` owner keys + `mergeWishlist` ownership verification).
- Fixed non-staff login cleanup in `src/app/admin/AdminLoginPage.tsx` to call `await api.logout()` so tokens are revoked in IndexedDB.
- Configured `gcTime: 10 * 60 * 1000` alongside `staleTime: 5 * 60 * 1000` in `src/providers.tsx` and verified `DataTable` virtualization (>50 rows via `@tanstack/react-virtual`) + memoized `ProductCard`.

## Verification Coverage
- **Unit & Integration Tests (`npm run test`)**:
  - `src/services/realtime/__tests__/realtime.test.ts` (offline queue, 64 KB frame limit, heartbeat reconnect, backoff + jitter, echo suppression, LRU dedupe, seq gap resync, >20/200ms burst collapse, 5-min visibility pause, role/topic RBAC)
  - `src/services/__tests__/mockApi.test.ts` (catalog, coupon, order lifecycle, variant stock, `idempotencyKey`, manager RBAC, login throttling, wishlist IDOR)
  - `src/services/__tests__/communication.test.ts`, `src/lib/__tests__/pricing.test.ts`, `src/lib/__tests__/search.test.ts`
- **Playwright E2E Suites**:
  - `npm run test:e2e`: Full storefront, checkout, invoice, track order, live chat persistence + XSS safety, admin/manager RBAC, CSV export, restock notifications, and 320/375/768/1280 responsive overlap checks.
  - `npm run test:realtime-e2e`: Dual-mode E2E testing across both **BroadcastChannel** and **WebSocket Relay (`server/dev-relay.mjs`)** covering direct WS RBAC, live stock/price/deactivation sync, non-reflowing orders banner, live order timeline tracking, `ru` live chat typing/read receipts, cross-context staff presence, manager URL guards, and 500-event burst stability.
