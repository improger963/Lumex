# LUMEX Admin Master — WORKSTREAM 0 AUDIT (reuse inventory + CMS gap table)

Max-40-line report produced before coding. Grounded by reading the source, not guessing.

## A. REUSE INVENTORY (already exists — extend, do not duplicate)
| Capability | Where | State |
|---|---|---|
| IndexedDB layer (idempotent upgrade) | `src/services/db.ts` (DB_VERSION 7) | Reuse: add `content`+`contentVersions` stores → v8 |
| Single `api` object (add-only) | `src/services/apiClient.ts` | Reuse: append content functions |
| api-level RBAC | `requireAuthorizedSession(roles)` in `mockApiCore.ts` | Reuse for content mutations |
| Audit helper | `recordAuditLog(db,{actor,action,entityType,entityId,summary,before,after})` | Reuse on every content mutation |
| Optimistic concurrency | `nextVersion()`, `assertExpectedVersion()` (409 VERSION_CONFLICT) | Reuse as the versioned-entity core |
| Conflict dialog | `components/admin/ConflictDialog.tsx` | Reuse for stale-version UX |
| Central invalidation map | `DOMAIN_INVALIDATION_MAP` + `invalidateDomain()` in `lib/queryKeys.ts` | Add `contentChanged`, `importBatchChanged` |
| Cross-tab sync | `broadcastDomainEvent` + `subscribeCrossTabDomainSync` (BroadcastChannel + storage) | Reuse |
| Realtime (typed events, permissions) | `services/realtime/*` (Broadcast + WebSocket transports) | Add `content.changed` event |
| Presence ("X is editing") | `hooks/admin/useAdminPresence.ts` + realtime | Reuse |
| Command palette (Cmd/Ctrl+K) | `components/admin/GlobalSearchModal.tsx`, wired in `AdminLayout` | Extend with content pages + actions |
| Audit viewer | `app/admin/AuditLogPage.tsx` | Extend: CSV export, content filters |
| Backup/restore | `app/admin/BackupPage.tsx` + `DatabaseBackupPayload` | Extend to include content stores |
| Shared admin blocks | `AdminPage`, `AdminTable`/`DataTable` (virtualized+cards), `AdminFilters`, `AdminPageHeader`, `ConfirmDialog`, `StatusPill`, `EmptyStateAdmin`, `StickySaveBar`, `BilingualInput`, `ImageUploader` | Reuse/migrate; add `SidePanel`, `SavedViews`, `BulkBar` |
| Price-list import + pricing rules | `lib/pricing.ts`, `mockApiExtensions.ts` (CSV import) | Extend with diff preview + batch undo |
| Atomic stock/order txns | `mockApi.ts` (StockMovement ledger, cancel/return restore) | Reuse |
| SEO/JSON-LD | `lib/seo.ts` (`buildOrganizationJsonLd`, `buildWebSiteJsonLd`, `usePageSeo`) | Extend from content |
| Images | `components/common/LumexImage.tsx` + `lib/studioImages.ts` | Feed from media registry |
| i18n (system strings, hy+ru parity) | `lib/i18n.ts` (219 KB), parity guard in `check-guards.mjs` | Keep for UI; marketing → content |
| Legal content (seed source) | `lib/legalContent.ts` (privacy/terms/cookies/etc.) | Seed into content Pages |
| Contact/hours (settings) | `lib/contact.ts`, `StoreSettings` | Keep in Settings; content uses `{{phone}}` placeholders |
| Delivery model | `lib/delivery.ts`, `DELIVERY.md` | Unchanged (scope lock) |

## B. CMS GAP TABLE (visitor-visible text/asset still hardcoded or i18n-only → must be admin-managed)
| # | Surface | Current source | Target content entity |
|---|---|---|---|
| 1 | Hero headline/subtext/CTAs/image | `home.banner.*`, `home.hero.*` i18n + `STUDIO_HERO_IMAGE` | Home builder → Hero block |
| 2 | Benefits items | i18n | Home builder → Benefits (0–8) |
| 3 | Dark CTA band | i18n | Home builder → DarkCta |
| 4 | FAQ (page + teasers) | `app/public/FaqPage.tsx` i18n | FAQ (categories + Q/A rich text) |
| 5 | Delivery/Returns/Privacy/Terms/Cookies/Payment/About/Contact/Warranty | `lib/legalContent.ts` + i18n | Pages (slug/title/body/SEO/status) |
| 6 | Announcement bar | i18n | AnnouncementBar |
| 7 | Header / footer / bottom-nav links, mega-menu | `components/layout/*` hardcoded | Navigation (reorderable, hy/ru, validated URLs) |
| 8 | Homepage section order/titles, product rails, brands row, banners, newsletter, callback, testimonials | `HomePage`/`HomeBelowFold` i18n + fixed order | Home builder (ordered blocks) |
| 9 | Banners (home/catalog/category/cart/checkout) | none/hardcoded | Banners (image/title/text/link/placement/schedule/priority) |
| 10 | Cookie/consent texts | i18n | Consent content |
| 11 | Newsletter/callback/promo/404 texts | i18n | Content blocks + Pages(404) |
| 12 | SEO defaults/OG/hreflang, JSON-LD Organization/LocalBusiness/FAQPage | `lib/seo.ts` + settings | SEO defaults + generated JSON-LD |
| 13 | Invoice header | `app/public/InvoicePage.tsx` + settings | SiteInfo |
| 14 | Email/SMS signatures | notification templates | SiteInfo + templates |
| 15 | Company/brand, tagline, description, tax ID (ՀՎՀՀ), logo, favicon, OG, copyright | `StoreSettings.storeName/tagline`, hardcoded 'LUMEX' | SiteInfo |

Contacts/hours stay in Settings; content references them via `{{phone}}`, `{{email}}`, `{{address}}`, `{{hours}}`.
Fallback chain: empty `ru` → `hy` → seed default. Never a raw key, "undefined" or empty block.

## C. TASK-TIME BASELINE (WS0.3) — 10 jobs, desktop, Playwright
Jobs: (1) new order→shipped (2) change one price (3) stock for 20 products (4) answer chat
(5) find order by phone (6) add product (7) re-import price list (8) publish banner
(9) edit Hero text (10) add FAQ item. Jobs 8/9/10 require the CMS (WS2) to exist first, so the
baseline for those is captured against the CURRENT i18n/hardcoded flow where possible and marked
`n/a` where no admin path exists yet. Target: ≥ −40% clicks on jobs 1–8; no job slower than baseline.
Output: `docs/admin-master/baseline.json`.
