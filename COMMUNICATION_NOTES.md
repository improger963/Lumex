# LUMEX — Communication Pack Notes

## 1. Overview & Architecture
All four customer communication channels run completely client-side on top of IndexedDB (`DB_VERSION = 6`, `CURRENT_SEED_VERSION = 10`) behind `src/services/apiClient.ts` -> `src/services/mockApi*.ts`. Switching any channel to real production backends or provider webhooks requires updating only `src/services/apiClient.ts` without modifying hooks or UI components (documented in `docs/API_CONTRACT.md`, Section F).

### Part 1 — Messenger Channels (Telegram / Viber / WhatsApp)
- **Settings & Schema**: Added `StoreSettings.communication` (channel toggles, username/phone inputs, bilingual `defaultGreeting`, and `businessHours` start/end/workDays/timezone) to `src/services/types.ts`, `src/services/seed.ts`, and `src/app/admin/SettingsPage.tsx`. Admin-only mutations enforce `['admin']` RBAC and write audit log entries.
- **Context-Aware Deep Link Builder (`src/lib/contact.ts`)**: Generates URL-encoded `https://t.me/<user>?text=...`, `viber://chat?number=...`, `https://wa.me/<digits>?text=...`, and `tel:+...` links using the active UI language (`hy`/`ru`), product name/SKU/URL on product pages, order ID on order pages, and default greeting elsewhere. Hidden automatically when a channel is disabled or empty. Desktop Viber clicks prevent external protocol crash, copy the normalized number to clipboard, and show a toast.
- **UI Entry Points**:
  - `FloatingContactWidget.tsx`: Expandable speed-dial + live chat launcher, dynamically measuring `MobileBottomNav`, sticky product/cart/checkout bars, `BackToTopButton`, and Cookie Consent banner via `ResizeObserver` so nothing overlaps across `320px`, `375px`, `768px`, and `1280px` viewports.
  - Inline `<MessengerLinks />` placements on `Footer.tsx`, `ContactPage.tsx`, `ProductPage.tsx` ("Ask about this product"), `OrderConfirmationPage.tsx`, `TrackOrderPage.tsx`, and `account/OrderDetailPage.tsx`.

### Part 2 — Email / SMS Mock Outbox & Bilingual Templates
- **Templates & Enqueueing**: Seeded 12 editable bilingual (`hy`/`ru`) templates (`order_new`, `order_confirmed`, `order_packed`, `order_shipped`, `order_delivered`, `order_cancelled`, `order_returned`, `payment_received`, `payment_refunded`, `back_in_stock`, `callback_received`, `password_reset`) with `{{customerName}}`, `{{orderId}}`, `{{total}}` (`֏` AMD), `{{orderStatus}}`, `{{trackingUrl}}`, `{{productName}}`, `{{sku}}`, `{{productUrl}}`.
- **Triggers & Preferences**: Automatically creates `queued -> sent` outbox rows (simulated 40ms async delivery) across order creation, status transitions, payment simulation/updates, callback requests, password resets, and back-in-stock restocks, honoring per-customer email/SMS preferences (`orders`, `payments`, `backInStock`, `callbacks`, `security`).
- **Admin `/admin/outbox` (`OutboxPage.tsx`)**: Channel/status/template/date/search filtering, message preview dialog, resend (`adminResendOutboxMessage`), full-dataset CSV export (`lumex-outbox-*.csv` via `api.adminExportOutbox`), and bilingual template editor with variable hints and live preview. Strictly enforces RBAC: managers can view/filter/export/resend outbox, while template editing is admin-only (`403 FORBIDDEN` on API + read-only notice UI).
- **Customer `/account/notifications` (`NotificationsPage.tsx`)**: Per-group email/SMS toggles, unread/read in-app notification feed, and personal Email/SMS message history.

### Part 3 — Simulated Live Chat Widget & Admin Chats
- **Storefront Widget (`LiveChatWidget.tsx`)**: 380px floating desktop panel and full-screen `100dvh` safe-area mobile sheet. RHF+Zod guest onboarding (`name` + `contact`), IndexedDB thread persistence (`chatConversations`, `chatMessages`), unread counter badges, working-hours-aware auto-reply + outside-hours messenger CTA, 4 bilingual quick-reply chips, scroll-to-latest, 2000-character limit, plain-text XSS-safe rendering (no `dangerouslySetInnerHTML`), and `10 messages/minute` rate limiting (`429 RATE_LIMITED`).
- **Admin `/admin/chats` (`ChatsPage.tsx`)**: Filterable (`all`/`open`/`closed` + search) conversation list, unread badges, staff reply box (also emits `chat_reply` in-app notification & cross-tab `BroadcastChannel('lumex_comm_channel')` event), manager assignment dropdown, internal notes, and close/reopen toggle with audit logging.

### Part 4 — Back-in-Stock Auto-Fulfill, Local Web Push & Bell Notification Center
- **Automatic Restock Fulfillment (`processBackInStockRestock`)**: Whenever product stock transitions `<= 0` -> `> 0` (via `adminAdjustStock`, `adminUpdateProduct`, order cancel/return stock restore, or CSV import), pending `backInStock` subscriptions are automatically fulfilled (`notified: true`, `fulfilledAt`), generating outbox Email/SMS rows + `InAppNotification` entries + audit log entries.
- **Graceful Local Web Push (`src/lib/notifications.ts`)**: Never prompts on initial load; shows an opt-in card right after a user subscribes to an out-of-stock product (`ProductPage.tsx`), handles `denied` and `unsupported` states gracefully, and delivers local `Notification` popups on restock when an app tab is open or next opened (via `BroadcastChannel` + `localStorage` deduplication).
- **Header Bell (`NotificationBell.tsx`) & Page Title**: Displays unread notification count badge, dropdown list with deep navigation (`linkUrl` or `#open-chat`), Mark Read / Mark All Read, and updates `document.title` `(N)` prefix cleanly via `useCommunicationSync`.

---

## 2. Database & Migration Summary
- **IndexedDB (`src/services/db.ts`)**: Bumped `DB_VERSION` to `6`; added object stores `outbox`, `notificationTemplates`, `notificationPreferences`, `inAppNotifications`, `chatConversations`, `chatMessages` with indexes (`by-created`, `by-channel`, `by-status`, `by-user`, `by-visitor`, `by-conversation`).
- **Seed (`src/services/seed.ts`)**: Bumped `CURRENT_SEED_VERSION` to `10`. Non-destructive migration backfills `StoreSettings.communication`, the 12 default `notificationTemplates`, sample outbox rows, sample notifications, and 2 demo chat conversations without clearing existing users, sessions, products, carts, or orders.

---

## 3. Browser-Demo Limitations & Production Swap Guide
- **Email / SMS Dispatch**: `scheduleSimulatedDelivery()` transitions `queued -> sent` locally after 40ms in IndexedDB. For production, point `enqueueOutboxNotifications` / `apiClient.ts` outbox methods to transactional backend APIs (e.g., SES/Postmark + Armenian SMS gateway).
- **Live Chat Transport**: Cross-browser-tab updates sync instantaneously via `BroadcastChannel('lumex_comm_channel')` + React Query invalidation on the same origin. In production, swap `startOrUpdateVisitorChat`, `sendVisitorChatMessage`, `getVisitorChatConversation`, and admin chat endpoints in `apiClient.ts` to REST + WebSocket/SSE endpoints.
- **Web Push Notifications**: Uses the browser `Notification` API locally while tabs are open or when revisited, because background push while all browser tabs are closed requires a Push Service + VAPID backend + Service Worker push handler.

---

## 4. Files Added / Updated
- **Added**: `src/lib/contact.ts`, `src/lib/notifications.ts`, `src/services/mockApiCommunication.ts`, `src/hooks/useCommunication.ts`, `src/components/communication/MessengerLinks.tsx`, `src/components/communication/NotificationBell.tsx`, `src/components/communication/LiveChatWidget.tsx`, `src/components/communication/FloatingContactWidget.tsx`, `src/app/public/account/NotificationsPage.tsx`, `src/app/admin/OutboxPage.tsx`, `src/app/admin/ChatsPage.tsx`, `src/lib/__tests__/contact.test.ts`, `src/services/__tests__/communication.test.ts`, `COMMUNICATION_NOTES.md`.
- **Updated**: `src/services/types.ts`, `src/services/db.ts`, `src/services/seed.ts`, `src/services/mockApi.ts`, `src/services/mockApiExtensions.ts`, `src/lib/validation.ts`, `src/lib/i18n.ts`, `src/lib/utils.ts`, `src/store/uiStore.ts`, `src/hooks/useStoreSettings.ts`, `src/hooks/useOrders.ts`, `src/hooks/useAdminOrders.ts`, `src/hooks/useAdminProducts.ts`, `src/features/admin/index.ts`, `src/components/admin/BilingualInput.tsx`, `src/components/layout/Header.tsx`, `src/components/layout/Footer.tsx`, `src/components/layout/AdminSidebar.tsx`, `src/app/public/PublicLayout.tsx`, `src/app/public/ContactPage.tsx`, `src/app/public/ProductPage.tsx`, `src/app/public/OrderConfirmationPage.tsx`, `src/app/public/TrackOrderPage.tsx`, `src/app/public/account/AccountLayout.tsx`, `src/app/public/account/OrderDetailPage.tsx`, `src/app/admin/SettingsPage.tsx`, `src/app/admin/AdminLayout.tsx`, `src/router.tsx`, `src/services/__tests__/mockApi.test.ts`, `docs/API_CONTRACT.md`, `scripts/run-e2e.mjs`.

---

## 5. Verification Results
- **TypeScript Check (`npm run lint` / `tsc --noEmit`)**: PASS (0 errors).
- **Production Build (`npm run build`)**: PASS (`dist/` compiled cleanly).
- **Unit & Integration Tests (`npm test`)**: PASS — 6 test files, 28 tests passed (`contact.test.ts` [7], `communication.test.ts` [4], `mockApi.test.ts` [8], `CartCoupon.test.tsx` [1], `search.test.ts` [4], `pricing.test.ts` [4]).
- **Playwright E2E Suite (`npm run test:e2e`)**: PASS across `320x568`, `375x812`, `768x1024`, and `1280x800` viewports (0 pageerrors, 0 console errors, 0 horizontal overflow, 0 floating dock collisions with cookie banner / mobile bottom nav / sticky buy bar / BackToTop).

**Summary: 12 PASS, 3 FIXED, 0 BLOCKED**
- *Fixed during verification*:
  1. Excluded `unreadChat` double-counting from `NotificationBell` badge so `Mark all read` clears the bell badge cleanly.
  2. Refined `FloatingContactWidget` width check against `CookieConsentBanner` so wide desktop/tablet docks never overlap at `1024px–1280px`.
  3. Aligned unit/E2E test selectors and `data-testid="account-message-history"` container so both empty and populated histories verify cleanly.
