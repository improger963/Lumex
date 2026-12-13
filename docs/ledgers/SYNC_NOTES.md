# LUMEX Sync & Connectivity — Notes

Companion to `SYNC_MATRIX.md` (mutation → consumer map) and `SYNC_LEDGER.md` (every finding, status, proof). This file explains *what was wrong*, *what changed*, *where*, and *what is deliberately still a demo limit*.

Scope respected: no visual/token changes, no breaking `apiClient`/`types` contracts (only additive), no router removals, no store-schema changes, no zod relaxations, no translation rewrites (hy/ru values only added).

---

## 1. What was wrong (root causes)

1. **One-way data flow.** Several mutations wrote to IndexedDB and invalidated only the acting tab. There was no single place that said "this event affects these query keys", so newsletter, outbox/templates, chat session, user role/block, customer profile/addresses/wishlist, backup restore and price-list imports silently desynced other open tabs.
2. **Ad-hoc query keys.** `ProductCard`, `PaymentSimulatorPage` and friends used `['product', slug]` / `['my-orders']`, which no invalidation map could ever match.
3. **Non-reactive views.** Order confirmation, invoice and the payment simulator fetched once into component state, so an admin status/promise change never reached an open customer tab.
4. **Visitors literally could not update some content.** `listMediaAssets` is staff-only, so public pages could not resolve media ids; the home hero therefore stayed hardcoded, home sections ignored their admin order/toggles, and banners/CTA/FAQ teaser were never rendered.
5. **Content that behaved like config lived in code.** Brand name/suffix, contact phone/email, pickup text, working hours, low-stock threshold, default markup, delivery transit days and the checkout shipping method were constants or template strings instead of settings/CMS reads.
6. **Dead or half-wired controls.** `splitShipments`, `siteInfo.taxId`, `megaMenuFeatured`, `bottomNav`, footer external URLs, `?low=1`, and page-status/TOC issues: saved, never consumed.
7. **Seed/route gaps.** Broken sitemap URLs, unreachable CMS pages (`about`, `warranty`, `payment-info`, `cookies`), empty legal TOC on CMS override, and `contact` ignoring its CMS page.
8. **Permission drift.** `canViewCostPrice('manager') === false` existed, but neither the API nor the UI called it — managers could see cost/markup/margin and CSV columns.
9. **Test blind spots.** No automated proof for cross-tab sync, no unit test for the invalidation map, and no test asserting that KPIs/counts/ratings equal their source rows.

---

## 2. What was fixed

### Sync plumbing (central, then per-mutation)

- `src/lib/queryKeys.ts`: `DOMAIN_INVALIDATION_MAP` is the single source of truth. Every domain event maps to explicit key prefixes; `moderationChanged` now includes `admin.newsletter`; `orderChanged` includes `trackOrder`, `inAppNotifications`, `myMessageHistory`, admin outbox; `userChanged` covers `me`, addresses, prefs, notifications; `contentChanged` covers `content.public`, records, media, sitemap; `backupRestored` clears everything.
- `src/providers.tsx`: `staleTime` 30 s, `refetchOnWindowFocus: true`, `visibilitychange` invalidation, `subscribeCrossTabDomainSync`, and `onDomainSync('userChanged' | 'backupRestored')` → re-run `me()` / logout + `queryClient.clear()`.
- `src/services/apiClient.ts`: every mutation publishes its typed realtime event **once after commit** and broadcasts the matching domain event (newsletter, outbox resend, template edit, chat start, user role/block/delete, customer profile/addresses/prefs/notifications, backup import, reviews, coupons, promo rules, orders).
- `src/store/wishlistStore.ts`: cross-tab sync via its own BroadcastChannel + `storage` listener.
- All consumers migrated to the `queryKeys` factory (guarded by `check-guards.mjs`, rule `raw-query-key`).

### CMS / content

- `PublicSiteContent.mediaUrls` public media map + `useMediaUrl`, so hero, banners and logo resolve admin media without staff auth.
- Home reads `useHeroContent`, `useSections`, `useBanners('home')`, `useCta()`, `useFaq()` — admin order/toggles/visibility are honoured, drafts never leak, scheduled records expire and return via `usePublicContentScheduleRefresh`.
- `/page/:slug` and `/legal/:slug` routes; `ContactPage` honours `page:contact`; legal pages derive their TOC from CMS headings.
- `seo.ts` + `brand.ts` + `useSiteBrand`: title template, `og:site_name`, Organization JSON-LD and invoice `legalName`/`taxId` come from CMS/settings; legacy `— LUMEX` suffixes are rewritten through `resolveBrandTitle` (byte-identical for the seeded brand).

### Commerce correctness

- Price/stock/coupon changes revalidate an open cart and checkout (`cartValidation`, `hasBlockingIssues`, `order.subtotal !== subtotal` re-check before success).
- Orders snapshot history (`items[].price`, names, SKUs, `couponCode`, `discount`, address, promise dates, `vatRate`) and recompute live fields (stock, availability, estimates); cancel/return restores stock atomically with a `StockMovement` ledger row.
- Checkout purchasability uses the first enabled shipping method instead of `'yerevan_courier'` (SYNC-18).
- `splitShipments` renders a notice on cart + checkout only when purchasable lines have genuinely different promises.

### Admin correctness

- `canViewCostPrice` enforced at the API boundary (cost/markup/margin/avgMargin zeroed) and in UI (dashboard card, list columns, form, CSV).
- Every `toAdminProduct(...)` call site passes `promoRules`.
- `InventoryPage` honours `?low=1`; thresholds and default markup come from settings.
- Sitemap emits valid storefront routes only; `admin.globalSearch` invalidated with its domain.

### Guards

`scripts/check-guards.mjs` grew from 15 to **20 rules**, adding `hardcoded-contact`, `hardcoded-brand`, `dead-href`, `native-mockapi-ui`, `raw-query-key` (plus the earlier token/hygiene rules). Current run: *20 hygiene & token rules clean across src/*.

---

## 3. Files touched (audit-wide, grouped)

- **Sync core**: `src/lib/queryKeys.ts`, `src/providers.tsx`, `src/services/apiClient.ts`, `src/services/realtime/RealtimeClient.ts`, `src/store/wishlistStore.ts`, `src/hooks/useCommunication.ts`.
- **Content/brand**: `src/lib/brand.ts` (new), `src/lib/brandContext.tsx` (new), `src/lib/seo.ts`, `src/lib/contact.ts`, `src/lib/contentRules.ts`, `src/hooks/useContent.ts`, `src/services/mockApiContent.ts`, `src/services/contentSeed.ts`, `src/services/mockApiCommunication.ts`, `src/components/admin/content/ContentKindForm.tsx`.
- **Delivery/cart/checkout**: `src/lib/delivery.ts`, `src/app/public/CartPage.tsx`, `src/app/public/CheckoutPage.tsx`, `src/app/public/ProductPage.tsx`, `src/components/cart/CartDrawer.tsx`, `src/app/public/legal/DeliveryPage.tsx`.
- **Orders/account**: `src/app/public/InvoicePage.tsx`, `src/app/public/TrackOrderPage.tsx`, `src/app/public/PaymentSimulatorPage.tsx`, `src/app/public/account/*` (Orders, OrderDetail, Addresses, Notifications, Profile, Password).
- **Admin**: `src/app/admin/SettingsPage.tsx`, `src/app/admin/AdminLoginPage.tsx`, inventory/products/orders/moderation pages (via API + hooks), `src/services/mockApi.ts`, `src/services/mockApiExtensions.ts`.
- **Storefront shell/i18n**: `src/app/public/PublicLayout.tsx`, Header/Footer/Logo/MobileBottomNav, `src/lib/i18n.ts` (additive hy/ru keys), `src/services/types.ts` (optional fields only).
- **Tests/tooling**: `scripts/check-guards.mjs`, `scripts/run-sync-e2e.mjs`, `src/lib/__tests__/{brand,queryKeys,splitShipments,contact,contentRules,i18nKeys}.test.ts`, `src/services/__tests__/syncDerived.test.ts`, `src/app/public/__tests__/CartCoupon.test.tsx`.
- **Docs**: `SYNC_MATRIX.md` (+ mirror in `docs/`), `SYNC_LEDGER.md`, this file.

`git diff --shortstat` at the end of the audit: 45 tracked files changed (+1382/−944) plus 7 new files — no visual layer touched.

---

## 4. Test inventory & how to run

| Command | What it proves |
|---|---|
| `npx tsc --noEmit` | Type contracts intact (no `any`, no suppressions). |
| `npx vitest run` | `queryKeys.test.ts` (map completeness, consumer contracts, cross-tab consumption, no self-loop), `syncDerived.test.ts` (KPIs = tables, category/brand counts, rating averages, moderation recompute, threshold propagation), `mockApi.test.ts` (atomic stock, variant restore, coupon limits, RBAC, promo rules, 503-free), `delivery.test.ts`, `splitShipments.test.ts`, `contentRules.test.ts`, `content.test.ts`, `brand.test.ts`, `contact.test.ts`, `permissions.test.ts`, `csv.test.ts`, `realtime.test.ts`, `backup.test.ts`, `communication.test.ts`, `i18nKeys.test.ts`, `CartCoupon.test.tsx`. |
| `npx vite build` | Production build succeeds. |
| `node scripts/check-guards.mjs` | 20 rules: tokens, `!important`, suppressions, `any`, raw HTML, branding leftovers, hardcoded contact/brand, dead hrefs, direct `mockApi` import, inline query keys. |
| `npm run test:sync` | 22/22 rows: 11 mutations × hy + ru, two tabs, no reload within 2.5 s, reload persistence, zero console/page errors. Fresh production build in BroadcastChannel mode. |
| `npm run test:e2e` | Full guest → customer → manager → admin journeys, chat, outbox, responsive, 320/375/768 viewports. |
| `node scripts/run-delivery-e2e.mjs` | Delivery filter counts = results, live admin shipping/availability edits, order promise freeze. |
| `node scripts/run-realtime-e2e.mjs` | WebSocket relay path for the same events. |

### Harness implementation notes (why it is trustworthy)

- **Two real tabs, one context**: admin in one page, storefront in the other; the mutation is performed through the real admin UI, and the assertion reads `document.body.innerText`/DOM of the *other* page. No manual reload until the persistence step.
- **`confirmDialog()` scopes to `[data-slot="dialog-footer"]`**: the shared dialog renders a close (X) button *after* children, so "last button" closes without committing. This was the actual cause of a false order-status failure.
- **Base UI `Switch`**: `id` lands on a hidden sibling `<input>`, while the visible root is `<span role="switch">`. The harness toggles through `label[for=...]` (fallback: the input's `previousElementSibling`) and verifies `input.checked`.
- **CMS publish semantics**: `saveContentDraft` commits `status: 'draft'` (which unpublishes), so every CMS row saves **then publishes** and polls for the draft badge to disappear.
- **Price baseline**: the checkout row clears the cart and re-adds from the product page so `expectedPrice` is fresh before asserting "no banner yet".
- **Locale**: the language is set via `addInitScript` on `localStorage.lumex_lang`; both locales run the full 11 rows.
- **PowerShell quirk**: background runs with redirection can exit with a 0-byte log in this sandbox; run the harness in the foreground with a long timeout.

---

## 5. Remaining limits (documented, not defects)

- **SYNC-B1 — per-browser/per-device data.** Everything is IndexedDB-backed. Cross-*tab* sync is complete; cross-*profile* sync is impossible without a backend, so the harness deliberately does not assert it. Each locale runs in a fresh context to prove seeding, not shared state.
- **SYNC-B2 — real email/SMS/push.** The outbox renders and stores messages (templates, resend, auto-notify, preferences) but nothing is sent to a real provider.

### Steps to connect a real backend

1. Replace the `mock.*` calls inside `src/services/apiClient.ts` with HTTP calls; keep the facade signatures so UI/hooks are untouched.
2. On the server, after each committed mutation publish the same payload shape as `SyncBroadcastPayload` (`event`, `entityId`, `tabId`, `ts`) to a WebSocket topic (`public`, `admin`, `customer:<id>`).
3. Set `VITE_WS_URL`; `RealtimeClient` already maps the dotted types to domain events, and `applyDomainInvalidation` already knows which keys refresh.
4. Move auth to the server (`me`, tokens, roles); `canViewCostPrice` already gates both API and UI, so keep it server-side too.
5. Drain the outbox with a worker that renders the existing templates and marks `sent`/`failed`.
6. Seed once into the database instead of per-browser `ensureSeeded()`, then delete the seed guard for production.

---

## 6. Result

- Findings: **19 FIXED** (SYNC-01…SYNC-19), **2 BLOCKED** (SYNC-B1, SYNC-B2).
- Matrix: **34 mutation rows, 0 GAP cells**; harness proves 11 of them × 2 locales = 22/22.
- Every StoreSettings field and CMS navigation/site-info field was traced to at least one consumer; nothing is saved-but-unused.
- Zero raw query keys, zero `#` links, zero hardcoded contact/brand strings in `src` (guards + test:sync), zero console/page errors in the production-preview harness.
