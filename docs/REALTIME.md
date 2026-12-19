# LUMEX Realtime Layer Architecture & Operations Guide

LUMEX uses a transport-agnostic realtime layer (`src/services/realtime/*`) wired directly into TanStack Query (`src/lib/queryKeys.ts`) and domain mutations (`src/services/apiClient.ts`). **Reverb** (Laravel's WebSocket server) is the only cross-device transport; when it is not configured the client falls back to same-browser `BroadcastChannel` synchronization. No React component or UI hook needs to change when either is active.

---

## 1. Architecture & Transport Abstraction

All realtime messaging goes through `RealtimeTransport` (`src/services/realtime/types.ts`):

```ts
export interface RealtimeTransport {
  readonly mode: 'broadcast' | 'websocket';
  readonly status$: RealtimeStatusObservable; // 'connecting' | 'online' | 'reconnecting' | 'offline'
  connect(): Promise<void>;
  disconnect(): void;
  publish(event: RealtimeEvent): Promise<void>;
  subscribe(topic: RealtimeTopic, handler: (event: RealtimeEvent) => void): () => void;
  resync?(topic: RealtimeTopic, lastEventId: string | null): Promise<void>;
}
```

### Transports
1. **`ReverbTransport` (`src/services/realtime/ReverbTransport.ts`)** — Laravel Reverb over
   the Pusher protocol; the only cross-device transport. Selected automatically when
   `VITE_REVERB_APP_KEY` (+ host) is configured; `buildTransport()` falls back to
   `BroadcastChannelTransport` rather than connecting a transport that can only report
   `offline` when the key is missing. Authentication uses the Sanctum session cookie
   against `POST /broadcasting/auth` (which reads `X-CSRF-TOKEN`, not the API group's
   `x-csrf-token` double-submit name — see `getCsrfToken()` in `services/http/client.ts`).
2. **`BroadcastChannelTransport` (`src/services/realtime/BroadcastChannelTransport.ts`)** —
   fallback when Reverb is not configured. Uses the browser
   `BroadcastChannel('lumex-realtime-v1')` API with an automatic `window.localStorage`
   `storage`-event fallback for browsers or embedded webviews without
   `BroadcastChannel`. It only synchronizes tabs of the same browser.

---

## 2. Typed Event Contract (`src/services/realtime/types.ts`)

Every event includes `{ id, type, topic, ts, actor: { id, role, name?, tabId? }, seq, serverSeq?, version? }`. Entity events carry compact invalidation hints (`entityIds`, `changedFields`, optional `hint` summary) rather than full records; chat, notification, and presence events carry typed payloads.

| Event `type` | Topic(s) | Carries | Triggered By |
|---|---|---|---|
| `product.changed` | `public`, `admin` | `entityIds`, `changedFields`, `hint.active` | Product create/update/toggle/delete/import/restore |
| `price.changed` | `public`, `admin` | `entityIds`, `hint.price`, `hint.originalPrice` | Inline price edit, product update, markup bulk edit |
| `stock.changed` | `public`, `admin` | `entityIds`, `changedFields`, `hint.stock`, `hint.variantId` | Stock adjustment, order create/cancel, bulk stock edit |
| `discount.changed` | `public`, `admin` | `entityIds` | Product discount or promo rule create/update/delete/toggle |
| `coupon.changed` | `public`, `admin` | `entityIds`, `hint.code` | Coupon create/update/delete |
| `category.changed` | `public`, `admin` | `entityIds` | Category create/update/delete/reorder |
| `brand.changed` | `public`, `admin` | `entityIds` | Brand create/update/delete |
| `settings.changed` | `public`, `admin` | `entityIds`, `changedFields` | Store settings update (secrets/markup redacted on `public`) |
| `order.created` | `admin`, `customer:<id>` / `customer:visitor:<visitorId>` | `entityIds` | `createOrder` |
| `order.status` | `admin`, `customer:<id>` / `customer:visitor:<visitorId>` | `entityIds`, `hint.status` | Admin status update/cancel, customer order cancel |
| `payment.status` | `admin`, `customer:<id>` / `customer:visitor:<visitorId>` | `entityIds`, `hint.paymentStatus` | Admin payment operations (capture/fail/refund) |
| `review.changed` | `public`, `admin` | `entityIds`, `hint.productId`, `hint.status` | Review submit / approve / reject |
| `user.changed` | `admin` | `entityIds`, `hint.adminOnly` | User role, block, note, delete, password/profile update |
| `notification.new` | `customer:<id>` / `customer:visitor:<visitorId>` | `payload.notification` | Order lifecycle, restock alerts, admin chat reply |
| `chat.message` | `admin`, `chat:<conversationId>` | `payload.conversationId`, `payload.message`, unread counts | Visitor message / staff reply |
| `chat.typing` | `admin`, `chat:<conversationId>` | `payload.conversationId`, `senderRole`, `isTyping` | Throttled typing status (auto-expires 4s) |
| `chat.read` | `admin`, `chat:<conversationId>` | `payload.conversationId`, `readerRole`, `readAt` | Visitor opens chat / staff views thread |
| `presence.update` | `admin` | `payload: { resourceType, resourceId, userId, userName, role, editing, lastSeenAt, left? }` | Staff editing/viewing `ProductFormPage` / `OrderDetailPage` |
| `supplier.changed` | `admin` | `entityIds` | Supplier create/update/toggle (Run B) |
| `purchase.changed` | `admin` | `entityIds`, `hint.status` | Purchase draft save, status transitions, receipt posting (Run B) |
| `inventory.changed` | `admin` | `entityIds`, `changedFields`, `hint.variantId` | Manual stock adjustment via inventory journal (Run B) |
| `return.changed` | `admin` | `entityIds`, `hint.status`, `hint.orderId` | Return create/approve/reject/receive/refund (Run B) |
| `customer.changed` | `admin` | `entityIds` | Customer profile save or group assignment (Run B) |

---

## 3. Delivery Guarantees (`RealtimeClient`)

Implemented in `src/services/realtime/RealtimeClient.ts`:
- **Own-echo suppression**: Events matching the tab's `actor.tabId` are ignored on inbound delivery; caller mutations invalidate locally once after commit.
- **LRU deduplication**: Bounded 500-entry `seenIds` `Map` guarantees repeated or replayed event IDs are never applied twice.
- **Per-topic & per-sender sequence ordering**: Out-of-order frames are buffered briefly (120ms timeout / max 32 buffer), and sequence gaps trigger topic resync (`resyncActiveTopics()`).
- **Reconnect resync**: Returning to `online` after a disconnect triggers transport `resync(topic, lastEventId)` (with `queryClient.invalidateQueries({ type: 'active' })` fallback).
- **Burst collapse**: More than `20` invalidation events arriving within `200ms` collapse into a single `queryClient.invalidateQueries({ type: 'active' })` flush without emitting feedback loops.
- **Visibility lifecycle**: When a tab remains hidden for `> 5` minutes (`300,000ms`), `RealtimeClient` disconnects cleanly and automatically reconnects + resyncs on `visibilitychange`.
- **Single shared connection per tab**: Managed via the singleton `getRealtimeClient()`, accessed by React UI through `useRealtimeStatus()`, `useRealtimeEvent(type, handler)`, `useTopic(topic)`, and `useAdminPresence(...)`.

---

## 4. Topic Access Control & Server-Side Rules (`permissions.ts`)

The client (`src/services/realtime/permissions.ts`) enforces the same topic rules it
expects from the server; on the server side the rules live in `routes/channels.php`
(Reverb channel authorization) and in the broadcast events themselves — the server only
ever publishes topics the subscriber is allowed to receive:

| Topic | Guest / Visitor | Customer | Manager | Admin |
|---|---|---|---|---|
| `public` | Read | Read | Read | Read |
| `customer:<userId>` | Denied | Own `userId` only | Read | Read |
| `customer:visitor:<visitorId>` | Own `visitorId` only | Own `visitorId` | Read | Read |
| `chat:<conversationId>` | Owned chat only | Owned chat only | Read/Write | Read/Write |
| `admin` | Denied | Denied | Read/Write *(filtered)* | Full Access |

**Strict Manager Exclusions on `admin` topic**:
- `user.changed` is **blocked** from both subscription delivery and publishing for non-admins.
- `settings.changed` with `topic: 'admin'` or `changedFields` containing `audit`, `backup`, `secrets`, or `defaultMarkupPercent` is **filtered out** for managers.
- Events marked `hint.adminOnly === true` are **never** delivered to managers.

---

## 5. Server-Side Fanout & Auth (Laravel)

- **Auth**: Laravel Reverb with Sanctum cookie sessions and `routes/channels.php`
  (`customer.{userId}`, `admin`, `chat.{conversationUuid}`). No client-side token is
  involved, and `customer:visitor:{visitorId}` stays closed on purpose — a guest's chat and
  notification rows are durable and reach the guest through the next fetch, so inventing a
  guest broadcast identity would be a weaker auth surface, not a stronger one.
- **Server fanout**: domain events (`ContentEvent`, `ChatEvent`, `NotificationEvent`,
  catalog/order/finance events) are broadcast after commit (`ShouldDispatchAfterCommit`),
  so a subscriber only ever sees state the database already holds. Chat carries a typed
  `payload` (not a hint) on `chat:{uuid}` **and** `admin`, which is what moves the inbox
  row and the badge with no thread open.
- **Topic mapping**: `reverbChannelForTopic` maps `public` → `public`, `admin` →
  `private-admin`, `customer:{userId}` → `private-customer.{userId}` and
  `chat:{conversationUuid}` → `private-chat.{conversationUuid}`; the visitor-scoped topic
  maps to `null` and stays a local, cross-tab concern. A topic the backend does not emit
  simply never arrives — the transport fabricates no traffic.
- **Local dev**: `make dev` starts Reverb on `:8080`; set `VITE_REVERB_APP_KEY` /
  `VITE_REVERB_HOST` / `VITE_REVERB_PORT` in `client/.env` (values from `server/.env`).
  Without them the client runs the BroadcastChannel fallback and cross-device events
  simply do not arrive — nothing is faked.
