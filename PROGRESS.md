# LUMEX — Implementation progress

## Design System v6.0 — Premium Industrial Luxury (PARTIAL)

This section is the current visual-delivery status. The workstream entries below are historical snapshots; their v5 constraints, dimensions, screenshots and passing gates do not validate v6. `DESIGN_SYSTEM.md` now documents the implemented v6 contracts.

### Source delivered

- Foundation: exact deep-emerald/champagne/warm-neutral semantic palette; compatible old aliases; synchronized Tailwind v4, merge registry and guard allowlists; matching pre-hydration page colors. Fluid hy/ru/Latin typography, 6/8/10/16/20/24px geometry, flat plus five-level depth and centralized motion tokens.
- Shared UI: button/input/textarea/select/checkbox/radio/switch, badge/status, card/tabs/table, dialog/sheet/menu/tooltip, skeleton/empty/breadcrumb/pagination/stepper/quantity/price primitives consume v6. Armenian typography overrides now match each element's language and survive utility-layer typography.
- Storefront: solid 80/68px desktop header, stronger wordmark and cart; full-bleed carousel with adaptive content, alignment-aware neutral scrims, 700ms transitions and deferred slide images; 75/25 desktop hero/offer composition; warm Daily Offer; photo-first product cards, varied categories, flatter brand/benefit sections, warm PDP gallery/open purchase column and graphite footer.
- Customer journey: auth/account/notifications, wishlist/comparison, cart drawer/page, checkout, payment simulator, confirmation, tracking, invoice and support now have stronger hierarchy, warm summaries, flat item rows and solid sticky actions. Price/stock/finance calculations and payment/validation handlers were not rewritten.
- Administration: light sidebar with sage selection and brand rule, 1600px maximum, restrained table states and flat metrics. Metric cards retain a 152px floor matching dashboard skeletons; long-copy growth and actual CLS remain unmeasured.
- CMS/campaigns: preserved content ordering, visibility, localized fallback, dates, artwork, focal/alignment, links, publication/history and editor-shell permissions. Added optional `fallbackProductId` and shared storefront/editor offer selection. Scheduled explicit product selection enters manual mode without overriding hidden mode. The carousel editor now uses adaptive component sizing instead of the old fixed preview heights.
- Media: product editor retains upload/URL addition, six images, primary selection and drag/arrow reordering; adds position-preserving URL replacement with preview and SKU-accuracy guidance. Removed unrelated studio-photo selection. Category artwork preview/guidance and media filename/alt search with hy/ru alt warnings added. Existing media-library validation remains.
- Styleguide: `/dev/styleguide` has paired Armenian/Russian examples, palette/depth, button/badge variants, disabled/error form examples, default/line tabs, DataTable, four sheet directions, dialogs/menus/tooltips/toasts and commerce primitives.

### Old → new visual changes

| Area | Previous contract | v6 source |
| --- | --- | --- |
| Brand/canvas | SaaS sage with repeated green/glass surfaces | Deep emerald, warm neutrals, restrained champagne |
| Geometry/depth | 12/20/28px and three shadows | 10px controls, 16px cards, 20px categories, 24px campaigns/dialogs, five depth levels plus flat |
| Homepage | Repeated card compositions and fixed campaign previews | Full-bleed/adaptive campaigns, varied category scale, flat supporting sections |
| Products | Shared category stand-ins and generic image chooser | Truthful missing states, real-photo selection, warm contain-fit images and clear prices |
| Transactions/admin | Nested panels and decorative icon boxes | Separators, warm summaries, restrained metrics and operational density |

### Modified files by feature

Paths below are relative to `client/`.

- Foundation/docs: `DESIGN_SYSTEM.md`, `PROGRESS.md`, `index.html`, `tailwind.config.ts`, `scripts/check-guards.mjs`, `src/index.css`, `src/main.tsx`, `src/lib/{utils,motion,i18n,studioImages}.ts`.
- UI primitives: `src/components/ui/{badge,button,card,checkbox,dialog,dropdown-menu,input,radio-group,select,sheet,skeleton,switch,table,tabs,textarea,tooltip}.tsx`.
- Shared presentation: `src/components/common/{Breadcrumbs,EmptyState,LumexImage,Pagination,PriceBlock,QuantityStepper,SkeletonCard,Stepper}.tsx`.
- Storefront/merchandising: `src/app/public/{HomePage,ProductPage}.tsx`, `src/components/home/{HeroCarousel,DailyOfferCard,HomeBelowFold}.tsx`, `src/components/layout/{Header,Logo,Footer}.tsx`, `src/components/catalog/CatalogToolbar.tsx`, `src/components/product/{ProductCard,ProductGallery}.tsx`.
- Customer/transactions: `src/app/public/{CartPage,CheckoutPage,ComparePage,ContactPage,InvoicePage,LoginPage,OrderConfirmationPage,PaymentSimulatorPage,RegisterPage,TrackOrderPage,WishlistPage}.tsx`, `src/app/public/account/{AccountLayout,ProfilePage}.tsx`, `src/components/cart/CartDrawer.tsx`, `src/components/communication/NotificationBell.tsx`.
- Administration/media: `src/app/admin/{AdminLayout,CategoriesPage,MediaLibraryPage}.tsx`, `src/components/layout/AdminSidebar.tsx`, `src/components/admin/{DataTable,ImageUploader,StatsCard,StatusPill}.tsx`.
- CMS/styleguide: `src/components/admin/content/{DailyOfferEditor,HeroSlidesEditor}.tsx`, `src/app/public/StyleguidePage.tsx`, `src/hooks/useProducts.ts`, `src/services/{types,mockApiContent}.ts`. `src/services/seed.ts` has comment-only clarification; seed values/logic are unchanged.

### Photography blockers and exact management paths

- The seed baseline contains 300 placeholder-only products, **LX-1001–LX-1300**. `DESIGN_SYSTEM.md` §7 maps every SKU to its category using explicit +20 sequences. The live IndexedDB catalog has not been inventoried; administrator replacements must not be counted as missing without checking them.
- Six unique category photos and one hero photo are bundled. Thirteen category slugs lack bundled artwork; hand-tools and wrenches-pliers share one related photo. Distinct campaign/mobile and SKU-accurate photography still require owner assets. No images were fabricated, downloaded or reassigned.
- `LumexImage` now exposes missing photos instead of borrowing unrelated pictures. Product cards, galleries and the offer skip placeholder markers; other thumbnails honor the first stored primary image. Administrators should choose the intended real photo as primary.
- Banners: `/admin/content/banners`; carousel: `/admin/content/slider`; Daily Offer: `/admin/content/daily-offer`.
- Product images: `/admin/products` → product → Edit → Images, `/admin/products/:id/edit#sec-images`.
- Category artwork: `/admin/categories` → edit category. Homepage sections: `/admin/content/home`. Shared media/alt: `/admin/content/media`.

### Verification performed and limits

- `npm run lint` (`tsc --noEmit`): PASS after the v6 source edits. No production build was run.
- Direct dictionary check through the existing TypeScript runtime: PASS, **2,325 hy keys / 2,325 ru keys**, identical sets. No duplicate-key TypeScript errors.
- Focused `npm test -- src/lib/__tests__/i18nKeys.test.ts`: BLOCKED/FAILED in shared setup before collecting tests. Vitest reports “failed to find the current suite” at `src/test/setup.ts:18` (`afterEach`). Test files, setup, runner configuration and dependencies were left unchanged; literal-key coverage is not claimed.
- Eleven opaque text/background pairs were calculated at 4.79:1–16.16:1 (full table in `DESIGN_SYSTEM.md`). This is not rendered accessibility approval, especially for photography, opacity modifiers or CMS-authored overlays.
- Final `git diff --check`: PASS. Three added trailing-space lines in `HomeBelowFold.tsx` and Markdown hard-break spaces in this status section were corrected before the passing check.
- Native browser capture remains blocked by `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE` (hidden/unattached viewport, 788×421; preview URL `http://127.0.0.1:3001/`). No completed v6 desktop/mobile screenshot inspection. The user was asked to reopen/focus the Browser view; no repeated workaround or screenshot matrix was used.
- Per fast mode: no comprehensive suite, full guard/audit script, production build, deployment, commit or push. Existing tests remain intact; guard allowlists were extended only for registered v6 tokens.

### Remaining work / resume point

1. Supply accurate SKU and missing category/campaign artwork; inspect existing live replacements before making an asset inventory claim.
2. Once Browser capture is available, inspect representative homepage, listing/PDP, styleguide and authorized CMS previews. Confirm actual hero/offer height, long hy/ru copy and image crops. The desktop target is 420–480px, not a verified measurement; adaptive content may exceed it.
3. Check 320px, phone, 788px tablet and desktop layout/fixed-layer clearance, populated saved-item/cart/checkout/order states, gallery/media replacement, keyboard/focus/reduced motion and invoice printing when expanded runtime verification is authorized. Device-width CMS frames are artwork/layout previews, not full media-query emulation.
4. Resolve the test-runner setup failure before relying on the existing i18n suite. Do not weaken assertions or treat direct key-set comparison as full usage coverage.
5. Keep QA issue **LX-1010 OPEN** (structural startup gate) separate from **LX-1011 historically FIXED in WS08** (query pooling). Neither was performance-revalidated here. LX-1015 photography, LX-1016 deployment-host verification and LX-1017 field CWV remain distinct.

Preserved: existing user changes/data, React/TypeScript, API/store/query/Zod contracts, pricing/finance/inventory, auth/RBAC, audit/invalidation/realtime and CMS fallback. No content was published, no database was reset or migrated, and no customer/admin business action was executed during this transformation. The only data-shape extension is the optional Daily Offer fallback product ID.

- **STOREFRONT:** source implemented; photography/rendered acceptance pending.
- **ADMIN:** source adapted; runtime acceptance pending.
- **CMS:** controls implemented/preserved; save/schedule/publish/history flows unverified.
- **CAMPAIGNS:** source implemented; final artwork, crop/contrast and panel sizing unverified.
- **FINAL STATUS: LUMEX DESIGN SYSTEM V6.0 — PARTIAL.**

---

# Historical record — Workstream 1 (storefront) progress

Scope: storefront + shared presentation components only. Backend swap boundary
(`src/services/apiClient.ts`), websocket URL, routes, store schemas, query keys,
Zod rules, mutations (RBAC/audit/invalidation/realtime) and checkout behaviour
are untouched.

## Protocol log

| Step | Value |
| --- | --- |
| Repository root | `d:\Develop\Lumex\client` (the workspace root is not a git repo) |
| Starting commit | `8a6afde` — "Finance Update" (`main`, tracks `origin/main`) |
| Working tree at start | clean (`git status --short` empty) |
| Checkpoint tag | `pre-storefront-ws1` (created before the first shared refactor) |
| Design source of truth | `DESIGN_SYSTEM.md` v5.0 (Sage Emerald, light surfaces, Manrope, JetBrains Mono for SKUs/codes/order IDs) |
| Missing docs | `AGENTS.md` and `PROGRESS.md` did not exist; this file is the created PROGRESS.md |

Gate baseline before any edit:

- `npx tsc --noEmit` → exit 0.
- `/` renders, 54 screenshots captured, **0** overflow, 0 console errors, 0 serious axe findings.
- Baseline screenshots: `docs/ux/ws1/before/` (`{route}-{locale}-{width}.png`).

Baseline flake recorded **before** any change (see `test:sync` below): the sync
harness probes a product page immediately after `networkidle`, while product data
(persisted store) resolves ~2 s later, so `main button:has(svg.lucide-cart)` can be
missing. Reproduced at HEAD with the same signature, so it is **not** a regression.

## Routes / widths / languages checked

- Routes: `/`, `/catalog`, `/search?q=ան`, `/product/:slug`, `/cart`, `/checkout`,
  `/wishlist`, `/compare`, `/track-order`, `/login`, `/dev/styleguide`.
- Widths: 320, 390, 768, 1024, 1440, 2560.
- Languages: `hy` and `ru` for every route/width combination.
- Page overflow measured as `documentElement.scrollWidth - clientWidth`:
  **0 px on all 132 combinations** (12 routes × 6 widths × 2 locales).
- Axe (wcag2a/2aa/21a/21aa) at 390 and 1440 on home, catalog, product, cart,
  checkout, search: **0 violations** after the fixes.

## Findings closed (Phase 1 — shared storefront UI)

| # | Status | Route / viewport / language | Finding | Fix |
| --- | --- | --- | --- | --- |
| 1 | FIXED | all mobile routes, hy+ru, 390 | `text-micro` was silently dropped by `cn()`: the registry in `src/lib/utils.ts` did not list the custom size tokens, so `text-micro font-semibold` → `text-emerald-800` removed the size and the bottom nav rendered 14 px / 24 px instead of 11 px / 14.85 px (`metric`, `radius-checkbox`, `shadow-edge` were dropped the same way) | Registered `micro`, `metric` in the `text` group, `checkbox` in `radius`, `edge` in `shadow` |
| 2 | FIXED | all routes, 390 | Back-to-top button was 40×40 at `bottom-5 z-30` while the mobile nav occupies y 779–844 → the control was fully hidden behind the nav and unreachable | 44×44 hit target, always stacked above the dock and the sticky bars (`bottom: 204px` on `/product/*`, `/cart`; `132px` elsewhere; `md:bottom-5`), `size-5` icon |
| 3 | FIXED | `/catalog`, 1024+ | Category, brand and spec lists had their own `max-h-60/56/64` scroll boxes inside an already scrolling sticky aside → rows were clipped mid-item and two scrollbars competed | `lg:max-h-none lg:overflow-visible` on the three nested lists |
| 4 | FIXED | `/product/*`, `/cart`, 390, hy | Footer content sat under the sticky action bar: the bar occupies 62–131 px from the bottom, the footer only reserved 96 px (`pb-24`), so the newsletter CTA was covered | Route-aware footer padding `pb-[calc(9.75rem+env(safe-area-inset-bottom))]`, `md:pb-[calc(5.5rem+…)]` on product/cart |
| 5 | FIXED | left/right sheets (mobile menu), any notched device | Drawer sides had `safe-bottom` but no top inset, so the header logo/close button could land under the status bar | `pt-[env(safe-area-inset-top,0px)]` on `data-[side=left\|right]` |
| 6 | FIXED | `/catalog`, 480–1023 coarse pointer | Filter button was 36 px (`sm:min-h-9`) and both toolbar selects were 36 px on tablets, below the 44 px coarse-pointer target | `min-h-11` filter button, `[@media(pointer:coarse)]:h-11` on both select triggers |

## Findings closed (Phase 2 — customer journey)

| # | Status | Route / viewport / language | Finding | Fix |
| --- | --- | --- | --- | --- |
| 7 | FIXED | `/cart`, 320/390, hy | Sticky bar CTA ("Գնալ պատվերի ձևակերպման", 292 px) squeezed the total block to 54 px, so "Ընդհանուր / 36 450 ֏" overflowed and sat underneath the button | Total block `shrink-0`, compact CTA string `cart.checkoutShort` (hy "Ձևակերպել", ru "Оформить"); measured bar `scrollWidth-clientWidth = 0`, 0 child collisions |
| 8 | FIXED | `/product/*`, 320/390, hy | Sticky bar price block collapsed to 10 px (invisible) because the qty + CTA group refused to shrink; at 320 the bar also overflowed by 46 px (hy) / 36 px (ru) | Price `shrink-0`, group `min-w-0`, compact CTA `product.addToCartShort` (hy "Ավելացնել"), qty stepper hidden below 360 px where the buy box keeps the same control; measured overflow 0 px |
| 9 | FIXED | `/cart`, 390, hy+ru | Axe `label-content-name-mismatch` (serious) introduced by an `aria-label` on the compact CTA: visible text was not part of the accessible name | Removed the overriding `aria-label`; visible label is the accessible name |
| 10 | PASS | `/`, 390 + 1440, hy | Hero CTA visible and clickable (y 403, 48 px tall), CMS fallback renders, no overflow | verified |
| 11 | PASS | `/catalog`, 390, hy | Mobile filter sheet opens, traps focus, exposes Apply + Clear, long lists scroll | verified |
| 12 | PASS | `/product/:slug`, 390 + 1440 | Gallery, price/discount, availability, delivery estimate, quantity and add-to-cart work; delivery chips are not truncated at 1440 (ru "Сегодня или завтра") | verified |
| 13 | PASS | `/cart` → `/checkout` → `/order-confirmation/:id`, 390 hy / 1440 ru | Totals, quantity change, delivery/payment selection, validation and confirmation (`ORD-10051`) work end-to-end | verified |
| 14 | PASS | `/checkout`, 390, hy | Invalid phone `+374` and invalid e-mail block the step, mark 2 fields `aria-invalid`, show localized errors, then recover; place-order is disabled until every step is complete; sticky bar never covers the fields, errors or totals | verified |
| 15 | PASS | all mobile routes | Mobile menu focus trap + `Escape`, visible focus ring (2 px emerald), skip link, safe-area offsets on nav/bars | verified |
| 16 | PASS | `/cart` drawer, 390, hy | Cart drawer (343×844) renders single-line item, quantity stepper, totals with VAT, free-shipping progress and full CTA; 8 buttons, smallest target 44 px; `Escape` closes it | verified (`docs/ux/ws1/after/flows/cart-drawer-hy-390.png`) |
| 17 | PASS | `/checkout`, 390, hy, keyboard only | `Tab` moves name → phone → e-mail with a visible ring, `Tab` reaches «Հաջորդ» and `Enter` advances to step 2 without a mouse | verified (`docs/ux/ws1/after/flows/drawer-keyboard.json`) |

## Evidence

Screenshot matrix (full page, both locales):

- Before: `docs/ux/ws1/before/{route}-{locale}-{390|768|1440}.png` (54 files)
- After: `docs/ux/ws1/after/{route}-{locale}-{390|768|1440}.png` (54 files)
- Flows: `docs/ux/ws1/after/flows/` (menu open, keyboard focus, cart bottom, checkout validation, confirmation)
- Sticky bars: `docs/ux/ws1/after/bars/{product|cart|checkout}-{locale}-{320|390}.png` + `report.json`
- Standard UX pack: `docs/ux/after/` (176 PNGs, produced by `scripts/verify-ux.mjs`)

Before/after pairs used for review (same route, data, language, viewport):

| Pair | Viewport | Language | What changed |
| --- | --- | --- | --- |
| `home-hy-390` | 390×844 | hy | Bottom nav labels now 11 px/14.85 px (were 14 px/24 px), back-to-top no longer hidden behind the nav, footer no longer clipped |
| `catalog-hy-1024` / `catalog-hy-1440` | 1024, 1440 | hy | Filter sidebar rows are no longer clipped by nested scroll boxes |
| `product-hy-390` | 390×844 | hy | Sticky bar shows the price (was collapsed to 10 px) and the compact "Ավելացնել" CTA, no horizontal overflow |
| `cart-hy-390` | 390×844 | hy | Sticky bar shows "Ընդհանուր / 36 450 ֏" next to "Ձևակերպել"; footer newsletter CTA is fully reachable |
| `checkout-hy-390` | 390×844 | hy | Validation marks both invalid fields, sticky bar stays clear of fields/errors/totals |

Scripts added for reproducibility: `scripts/ws1-probe.mjs` (overflow matrix, axe,
screenshots), `scripts/ws1-flows.mjs` (16 interaction checks), `scripts/ws1-drawer.mjs`
(cart drawer + keyboard-only checkout), `scripts/ws1-measure.mjs` (sticky-bar
overflow/collision audit), `scripts/ws1-shot.mjs` (single-shot metrics).

## Gates (actual output)

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` | exit 0 |
| `npx vitest run` | 25 files, 235 tests passed (260 s) |
| `npx vite build` | success (18.9 s; only the existing >500 kB chunk advisory) |
| `node scripts/check-guards.mjs` | `check:guards PASS — 23 hygiene & token rules clean across src/` |
| `npm run test:e2e` | PASS — storefront, orders, admin RBAC, communication, XSS, persistence, 320/375/768/1280 |
| `npm run test:sync` | FAIL — pre-existing flake (see below); latest run: hy 11/11 rows PASS, ru 8/11 |
| `npm run test:responsive` | PASS — 304 states, 0 overflows, 0 errors, 0 <16 px inputs, 0 <44 px touch targets |
| `node scripts/verify-ux.mjs` | PASS — 176 PNGs in `docs/ux/after` |

`npm run test:sync` detail: three runs on this branch failed the `split-shipments` row
(`hy` twice, `ru` once) and two `ru` runs additionally failed `order-status` and
`settings-free-shipping` with long click/`waitFor` timeouts. Diagnostics:
"Could not add a second distinct in-stock product to the cart (48 cards; /product/…: no
add button)". A product page renders its skeleton for ~2 s after `networkidle`
(persisted-store hydration: measured `main` innerHTML 713 B at 1 s, 82,984 B at 3 s),
and `run-sync-e2e.mjs#addSecondDistinctProduct` inspects
`main button:has(svg.lucide-shopping-cart)` immediately. Reproduced at the untouched
baseline commit (`git stash` → run → restore) as `ru:split-shipments` with the identical
diagnostics, therefore **not** caused by this workstream. No guard, test or assertion was
weakened.

## Blockers

1. `npm run test:sync` cannot be made green from the storefront: the failure is a
   timing assumption in `scripts/run-sync-e2e.mjs#addSecondDistinctProduct` that also
   fails at the starting commit. Fixing it requires changing the sync harness (out of
   the Workstream 1 scope) rather than the storefront.

Everything else in the exit criteria was executed and verified.

## Workstream 01 — Homepage & global navigation

Fast implementation pass over the storefront entry points. No build, tsc, test,
Playwright or audit script was executed in this workstream (deferred to the final
audit); no guard, test or assertion was touched.

Touched files: `src/index.css`, `src/components/common/Section.tsx`,
`src/app/public/HomePage.tsx`, `src/components/home/HomeBelowFold.tsx`,
`src/components/layout/Header.tsx`, `src/components/communication/NotificationBell.tsx`,
`src/components/product/ProductCard.tsx`, `src/components/product/ProductGrid.tsx`,
`src/lib/i18n.ts`, `src/services/contentSeed.ts`,
`src/components/common/LumexImage.tsx`, `DESIGN_SYSTEM.md`.

- Container `--lumex-container` 1280 → **1360 px** (doc updated); section rhythm
  `Section` `py-8 / md:py-10 / lg:py-14`.
- Hero rebuilt: full-bleed `LumexImage` background + directional emerald gradients
  (vertical under `md`, horizontal from 25 % to `emerald-900/10` above), single
  content column capped at 62–64 %, `min-h` 340/380, 48 px CTAs, one-line-ish
  Armenian headline «Պրոֆեսիոնալ գործիքներ», subtext «Գործիքներ և պարագաներ…
  Հայաստանում։», CTA «Անցնել կատալոգ» / «Դիտել զեղչերը» (+ ru). Hero 9/12,
  daily offer 3/12 with a matching-height card (image + discount badge overlay).
- Categories: compact heading (no subtitle), grid `2 / 3 / 4`, gaps 16 px,
  hover `-translate-y-0.5` + image `scale-[1.03]`, `duration-200`, reduce-motion
  guard kept; heading block `mb-6 lg:mb-7` everywhere.
- Header: 60/72 px (56/64 scrolled), catalog trigger + search field 44 px,
  search `max-w-3xl`, all header icons 20 px, `⌘K / Ctrl K` label per platform,
  desktop language switch at `xl`, 150–200 ms enter animations on the search
  suggestions, mega menu and mobile search sheet.
- Offer card height: the product `<img>` intrinsic portrait ratio inflated the
  grid row to 559 px (hero inherited it). Image slot is now `lg:aspect-[4/3]` +
  `min-h-0`, so hero/offer both measure **389 px** at 1366×768 (380 at 1280,
  340 at 768, 362 at 390) — inside the 340–400 px target.
- `LumexImage`: a cached image can decode before the `load` handler attaches, so
  the frame stayed transparent (measured `complete: true`, `opacity: 0`). Added a
  ref + `complete/naturalWidth` reconcile on every source change.
- Copy lives in `i18n.ts` (hy/ru parity) and as CMS **seed defaults** only;
  admin-authored hero content still wins via `tr(hero?.x, t(...))`.
- Measured after the edits (dev server, same-origin iframes): hero 389 / offer
  389 px at 1366×768, category image row starts at y 634 (134 px of photography
  in the fold), 0 px horizontal overflow, 0 console errors at 1366/768/390.
- Not done / deferrable: hero photography is still the single studio hero asset
  (no campaign crop); at 1366×768 only the top ~134 px of the category imagery
  is inside the fold (a full row fits from 768 px width); `docs/ux/after`
  screenshot pack predates these edits.

## Workstream 02 — Catalog & product experience

- Refined catalog/search/category/brand listings, toolbar, filters and mobile sheet; retained the 1360px container and URL-backed behavior.
- Unified product cards, price hierarchy, permanent cart actions and matching skeletons; refined product details, delivery disclosure, gallery zoom/focus return, information accordions and recommendations.
- Updated wishlist counts and comparison imagery, controls, sticky specification labels and contained table scrolling. Added matching Armenian/Russian strings.
- Pricing, inventory, cart stores, API contracts, schemas and image assignments were not changed. Dedicated photography remains missing for the user-reported 300-product / seven-original-image catalog.
- Quick native preview only at 788×687: catalog alignment and product purchase layout inspected; wishlist/compare were empty. Desktop resizing was unavailable. The tablet gallery height was subsequently capped; that adjustment was not visually rechecked.
- Remaining: floating contact/chat dock overlaps catalog card text at that viewport; the 1366×768 first-row target, populated saved-item layouts and comprehensive responsive/accessibility flows remain unverified.
- Automated tests: **DEFERRED TO FINAL AUDIT (Workstream 07)**. No TypeScript check, production build, Playwright/Vitest run or audit script was executed; tests and guards remain untouched.

## Workstream 01 — Homepage & navigation refinement

- Refined Header, Logo, LanguageSwitch, MobileBottomNav and FloatingContactWidget: matching 44px search/catalog actions, compact tablet language selection, keyboard-linked search suggestions, mobile loading/empty states, localized drawer controls and bounded scrolling. The tablet/desktop support dock now has a 44px-wide vertical footprint; existing safe-area/funnel behavior is retained.
- Refined HomePage and HomeBelowFold: compact hero typography and directional overlay, wrapping CTAs, contained offer imagery, simpler category/section headings, CMS product-rail titles, newsletter sizing, benefits and promotional surfaces. Added opt-in compact heading/embedded-recent presentation; separate CMS rail groups now maintain independent selections and queries.
- Preserved prior Workstream 02 edits, CMS-authored copy and ordering, routes, API contracts, stored data, pricing and stock logic. Added matching hy/ru back-action text and documented scoped typography tokens; container remains 1360px (12px side padding below 360px).
- Quick native preview at 789×687 only: homepage, catalog dropdown and `bo` search suggestions inspected; query cleared without submitting. Native resizing unavailable. No obvious header/hero/offer clipping observed; desktop category-fold target, mobile flows, long CMS content and all fixed-widget collisions still need final-audit confirmation.
- Photography gap remains: shared studio imagery can mismatch individual products (visible on the offer card). No new or reassigned images.
- Automated tests: **DEFERRED TO FINAL AUDIT**. No tests, TypeScript checks, builds, Playwright, audit scripts or screenshot matrices run; existing tests and guards unchanged.

## Workstream 02 — Catalog & product refinement (PARTIAL)

- Refined catalog/search/category/brand headings, shared cards/list skeletons, toolbar, active chips, price range and filter sheet. Added wrapping delivery text, wishlist pending/error feedback and correctly linked filter labels. Counts now appear once near catalog headings; scoped tablet/standard-desktop gutters reserve room for support launchers without changing the 1360px container or global dock.
- Refined ProductPage, ProductGallery, PriceBlock, wishlist/comparison and related/recent sections: bounded fullscreen zoom, review navigation, purchase-control sizing, responsive comparison columns and unresolved saved-item notices. Added matching Armenian/Russian strings.
- Preserved Workstream 01, pricing/inventory/cart rules, stores, API contracts, schemas, query keys, user data and image assignments. Dedicated photography remains missing for the user-reported 300 products / seven originals; no images generated or reassigned.
- Quick native preview at 789×687: catalog grid/list and filter sheet, product gallery/zoom and empty saved-item pages inspected. Follow-up page snapshot confirmed one catalog count; screenshot capture was unavailable, so final gutter geometry was not visually rechecked.
- Remaining: 1366×768 first-row target, populated wishlist/comparison, narrow-mobile sticky controls, responsive/accessibility coverage and fixed-widget clearance need final-audit confirmation. An unresolved footer `{{year}}` appeared in the earlier snapshot and remains outside this pass.
- Automated tests: DEFERRED TO FINAL AUDIT. No tests, TypeScript checks, production builds, Playwright/Vitest, audit scripts or screenshot matrices run; tests and guards unchanged.

## Workstream 03 — Cart, checkout & order experience

- Refined CartDrawer/CartPage: full-width mobile / 440px desktop drawer, one close action, quantity counts, touch-friendly rows, compact empty states, expandable coupons with calculated savings, consistent totals and 340–380px sticky page summary.
- Refined CheckoutPage/FieldWrapper: retained the three-step flow; added 48px/16px controls, linked inline errors, invalid-step focus, delivery fees/estimates from existing helpers, disabled-method presentation, explicit demo payment copy and synchronous submission protection without changing idempotency keys or payloads.
- Refined confirmation, tracking, OrderTimeline, payment simulator and invoice: honest order/payment distinction, cancellation/return states, stored-event timestamps, product/totals summary, consistent SVG actions and contained/print-friendly invoice tables. Added matching hy/ru strings.
- Workstream 02 dock overlap: source fix implemented using shared measured navigation/purchase/cookie clearance, a container-aware support gutter, coordinated chat/back-to-top visibility and footer clearance. Replaced page-local gutter patches; chat now has Escape/focus return. Geometry across 740–1024px still needs visual confirmation.
- Quick preview attempt only: existing preview loaded at 788×687, but native visual capture was hidden/unattached; snapshot cart count was 0. No visual pass claimed. Populated cart/checkout/orders, desktop product position, populated wishlist/comparison, print and comprehensive responsive/accessibility checks remain unverified. Existing photography and footer `{{year}}` limitations remain; pre-existing drawer versus cart/checkout backorder eligibility differences were preserved for final-audit review.
- Preserved prior work, API/data boundaries, IndexedDB, schemas, Zod rules, query keys, pricing/delivery helpers, role checks, audit/invalidation/realtime paths, tests and guards. No deployment or commit.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts or screenshot matrices executed.

## Workstream 04 — Customer account & communication

- Refined login, registration, recovery, password controls and dialogs; unified the account shell, real-data overview/recent orders, profile, order history/details, addresses and password settings. Existing routes, validation, authentication, cancellation and persistence contracts are preserved.
- Refined notification dropdown/page and preference switches: typed icons, loading/error/empty states, read actions, chat links, explicit simulated email/SMS delivery and stable notification toast IDs. Existing realtime subscriptions, permissions and invalidation remain intact.
- Refined chat and contact dock: working-hours wording without operator-presence claims, loading/start feedback, timestamp-aware read receipts, wrapping messages, minimize/close, reduced-motion scrolling, visual-viewport keyboard clearance and coordinated overlay visibility. Consolidated messenger selection, outside/Escape dismissal, truthful clipboard feedback and existing callback access.
- Refined configured contact actions, callback form, FAQ accordion associations, shared support/legal reading layout and wishlist empty states. CMS content and legal/warranty/delivery/return policies are unchanged; matching hy/ru UI strings added.
- Quick preview availability check only: the browser contained only `about:blank`; no existing local preview was available. No server was started and no visual pass is claimed. Account flows, notification controls, chat keyboard behavior and responsive/accessibility coverage remain unverified.
- Deferred: 788px dock visual verification; populated wishlist/comparison and checkout verification; invoice print inspection; existing backorder inconsistency; missing product photography; footer limitations; production direct-route verification; complete automated validation.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts, screenshot matrices, deployment or commit. Existing tests and guards untouched.

## Workstream 05 — Administration refinement (IMPLEMENTED — source)

- Source refinement completed across the whole administration surface: shell/sidebar/topbar, shared tables/dialogs/feedback, dashboard and charts, orders and fulfillment, products/editor/inventory, categories/brands, finance overview/margins/reports/tools/settings, coupons/discounts/promotion rules, chat, moderation/callbacks, outbox/templates, CMS hub/editor/pages/media and shared fields, and the system pages (settings, users, audit, backup/restore).
- Finance keeps four primary KPIs plus twelve expandable indicators on unchanged calculations; daily revenue/contribution share a zero-inclusive scale that shows losses. `src/lib/finance.ts`, API signatures/types, Zod schemas, query keys, invalidation maps, typed realtime events and cross-tab sync are untouched.
- System pass specifics: SettingsSection now owns a saving-aware fieldset, wrapping navigation and denser padding; unnecessary `font-mono` on numeric/date/contact inputs replaced with tabular sans and language attributes added to hy/ru region/ETA fields; the redundant pristine fixed mobile save bar was removed in favor of the shared sticky/header save. Users gained a role-change confirmation (no more immediate write on select), honest order/LTV availability instead of fallback zeros, named/wrapping search and pending-safe actions. Audit localizes actor roles, fixes the export failure toast (error, not "empty") and uses shared loading. Backup separates the destructive restore path with a sensitive-operations notice, a two-stage review panel (selected file, version, exported date and real store counts from the payload) and confirmation before any import.
- Truthful feedback corrections retained: coupon clipboard/usage, chat timestamp-aware read receipts, moderation/newsletter error and loading states, outbox simulated-delivery notice, and CMS loading/error states no longer masquerade as empty/healthy data; publish/schedule require saving dirty edits and version restore requires confirmation.
- Shared admin CSS scoped via `.lumex-admin-surface`; added explicit min-height floors so `height:auto` no longer shrinks intentionally larger (h-12/h-14) buttons. `DESIGN_SYSTEM.md` page-header contract updated to match the `text-section`/stacking implementation.
- Permission-sensitive areas preserved: manager cost/profitability restrictions, administrator-only finance, route guards and API role checks, self-action and last-admin blocks, RBAC-driven navigation, audit trail. No operational mutations, messages, promotions, CMS content, settings writes, imports, restores or role changes were executed; no data seeded or overwritten.
- Earlier deferred items remain: 788px dock, populated wishlist/comparison/checkout, invoice print, backorder inconsistency, missing photography, footer limitations, production direct routes and comprehensive responsive/accessibility verification. CMS restore-confirmation dialog focus/busy-fieldset and settings fieldset-disable behavior are not yet runtime-checked.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts, screenshot matrices, deployment or commit. No local preview was available; source changes have not been runtime validated.

## Workstream 06 — Complete visual finalization (IMPLEMENTED — source)

- Resolved the long-standing footer interpolation defect: `Footer.tsx` now strips a literal `{{year}}` token from CMS-authored copyright (`contentSeed`/`siteInfo.copyright`) and substitutes the current year, so the bottom bar renders `© 2026 LUMEX …` instead of leaking the raw placeholder. The i18next `footer.copyright` path already interpolated `{ year }`; the admin-editable string and `new Date().getFullYear()` source are preserved.
- Added a pre-hydration page background/foreground (`index.html`) mirroring `--bg-page`/`--ink`, so the initial paint matches the app surface and there is no white flash before the bundled CSS loads (loading experience, section 09).
- Cross-platform consistency audit (source-level) confirmed Workstreams 01–05 already converged the shared surface: **0** hardcoded hex/rgb in `.tsx`, **0** default Tailwind palettes (gray/slate/zinc/neutral), **0** emoji-based interface controls (only the typographic `©` mark), `font-mono` confined to technical identifiers (SKU/code/order id/asset id/version/filename/template vars), and every hover-lift (`-translate-y-0.5`), image zoom (`scale-[1.03]`) and `transition-all` guarded by `motion-reduce` fallbacks. `src/lib/motion.ts` is a coherent reduced-motion-aware preset set; `overflow-x-hidden` appears only on contained popover/dropdown surfaces, never as a global page-overflow hack. No regressions were introduced by prior workstreams that required correction, and no already-refined code was rewritten to avoid unverified churn.
- Scope discipline: motion/global tokens and admin surfaces were reviewed and intentionally left as-is because they are consistent; changing shared durations or re-theming stable primitives without a running preview would be destabilizing scope expansion rather than a visible improvement.
- Permission-sensitive areas preserved: no business rules, financial calculations, pricing/inventory logic, RBAC/route guards, API contracts, schemas, query keys, IndexedDB data, tests or guards were touched; no data was seeded or overwritten; nothing committed or deployed.

### Consolidated deferred verification checklist (Workstreams 01–06 → final audit / Workstream 07)

- 788px (and 740–1024px) floating dock / chat / back-to-top / sticky-bar clearance and the footer clearance geometry — needs live visual confirmation.
- Populated wishlist, comparison, cart and checkout states; keyboard-only and validation-recovery flows.
- Invoice printing and print-surface layout.
- Documented backorder eligibility inconsistency (drawer vs. product/cart/checkout) — left unchanged by instruction.
- Missing dedicated product photography (shared studio imagery can mismatch individual products) — recorded for later asset replacement, no images invented or reassigned.
- Production direct-route 404/deep-link behavior.
- Mobile virtual-keyboard viewport clearance.
- Admin runtime specifics: CMS restore-confirmation dialog focus + busy-fieldset, settings fieldset-disable during save, and backup two-stage restore review.
- Full automated gate sweep: TypeScript check, production build, Vitest, Playwright e2e/realtime/sync, responsive matrix, axe/accessibility and screenshot matrices — all DEFERRED TO FINAL AUDIT (Workstream 07); tests and guards remain untouched.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts, screenshot matrices, deployment or commit were run for this workstream. No local preview was available; the two source changes above have not been runtime validated.

## Workstream 07 — Complete system validation (final audit + auto-fix)

- Baseline re-established at `21f77f5` before any edit: `tsc` 0 errors, `check-guards` 23 rules clean, production build ok, `vitest` 239 tests in 25 files, browser E2E, sync matrix 22/22, delivery E2E, realtime E2E, responsive sweep 305 states, 16-width × 27-route matrix 832 states, deferred-item flows 33/33, backorder policy 5/5. No test, guard, assertion or skip was added, removed or weakened; nothing was committed, pushed, deployed or deleted, and no user data was reset.
- Every item left on the WS01–06 deferred checklist was executed in a real browser against the production preview: 740–1024px floating dock / chat / back-to-top / cookie-banner clearance, populated wishlist / compare / cart / checkout / orders / notifications / admin tables, invoice print surface, footer year token, initial loading and CLS, admin runtime (CMS restore confirmation, focus and busy fieldset, settings save state, backup two-stage review, users role-change confirmation), and a simulated mobile virtual keyboard.
- Twelve defects were fixed at source and re-verified with the check that found them: backorder eligibility parity drawer → cart → checkout (LX-1001); atomic base+variant stock restore, no invented stock on a cancelled backorder, discontinued products refused (LX-1002–LX-1004); cart/checkout CLS 0.28–0.61 from a route fallback that collapsed to a short page (LX-1005); CSV formula injection in the three admin exports (LX-1006); floating-dock / cookie-banner clearance race at 740–1024px (LX-1007); LCP paint held behind `LumexImage`'s opacity gate plus lazy catalog hero images (LX-1008); admin KPI skeleton 128px against a 152px card (LX-1009); axe sampling the cart's busy checkout CTA (LX-1012); dishonest cold/warm performance sampling (LX-1013); SPA deep-link fallback via `vercel.json` (LX-1014).
- Regression coverage was added where the rules changed (cancel/restore, discontinued ordering, idempotency, CSV neutralisation) together with new harnesses `scripts/qa-matrix.mjs`, `qa-flows.mjs`, `qa-backorder.mjs`, `qa-perf.mjs`; `scripts/verify-ux.mjs` gained a bounded settle wait and the WCAG 1.4.3 inactive-control exemption. Guards still pass on the final source.
- Final gates on the final source: `tsc` 0, guards clean, build ok, `vitest` 239 passed, E2E PASS, `verify-ux --mode=after` PASS (176 states, 0 serious/critical axe), CLS and INP inside budget on all 28 measured states, LCP 23/28 (home 2088/1336 desktop and 1404/984 mobile).
- Recorded instead of papered over: first-load LCP is structurally gated by `SeedGate` (LX-1010 — the only LCP rows over budget are the two data-gated routes, catalog 2524–2568ms and product 3052–3076ms) and `/catalog` mounts three queries at once (LX-1011); shared studio photography remains (LX-1015). Blocked in this environment: host-side SPA verification (LX-1016, deployment is forbidden) and any field Core Web Vitals claim (LX-1017, the IndexedDB backend has no field data).
- Preservation: Sage Emerald v5.0 tokens, 1360px container, WS01–06 layout work, React + Zustand, IndexedDB schema, API contracts/routes/zod schemas, pricing/inventory/RBAC and audit rules, i18n-only strings with hy/ru parity, the `apiClient` boundary, `LumexImage` + `studioImages.ts`, Lucide icons and `RouteScrollManager` are unchanged. No `any`, `ts-ignore`, `eslint-disable`, skipped test, weakened assertion or bypassed guard was introduced.
- Deliverable: `FINAL_QA_LEDGER.md` — gates, every defect with repro/root cause/fix/revalidation, open and blocked items, performance before/after, section coverage §02–§22, security review, preservation audit and files touched. Evidence: `reval-*.log` in the project root, 176 screenshots in `docs/ux/after/`, matrix/flows/backorder JSON in `lumex-qa-ws7/`.

---

WORKSTREAM 07 — PARTIAL
13 PASS, 12 FIXED, 2 BLOCKED, 3 OPEN
P0/P1/P2/P3 remaining: 0 P0, 0 P1, 2 P2 (LX-1010 first-load LCP gate, LX-1016 deploy-host SPA fallback check), 3 P3 (LX-1011 catalog query pooling, LX-1015 product photography, LX-1017 field CWV not measurable)
FRONTEND STATUS: READY — every functional, responsive and accessibility gate passes; performance caveat documented (LX-1010)
ADMIN STATUS: READY — RBAC, finance, CMS and backup verified; admin CLS 0.13 → 0.08
DEMO STATUS: READY — client-only IndexedDB build is self-consistent and honest about simulated delivery
PRODUCTION STATUS: NOT READY — needs a real backend, the LX-1010 LCP decision and host-side deploy verification

---

## Workstream 08 — Performance & rendering architecture

- Started from the uncommitted WS07 tree and measured before changing anything. A new attribution harness (`scripts/qa-startup.mjs`) plus stage marks (`src/lib/perfStages.ts`, `markStage` in `seed.ts` and `providers.tsx`) turn one page load into an ordered account: FCP → `seed:start`/`seed:end` → `gate:open` (SeedGate) → `shell` → `cards` → `image` → LCP, with the LCP element, JS/image transfer bytes, long tasks and a count of whole-store IndexedDB scans. Five samples per row, every sample printed, slow runs never truncated or retried.
- The critical path is now measured, not guessed: 300-product seeding costs 278–1020 ms cold but only 6–61 ms warm; the aggregated content + store-settings round trip costs 483–810 ms on every row (it can only start after seeding, because the mock API serialises behind it); on data-gated routes the grid then adds 1.3–1.9 s before the largest element exists. Warm loads fetch 9–10 KiB of JS, cold loads 561–570 KiB.
- LX-1011 fixed at root cause: `/catalog`'s two 1000-row count pools were built from differently-shaped param objects, so TanStack hashed them to two keys and the store was scanned three times per screen. They now share one param literal, and a patched `IDBObjectStore.getAll` proves the change deterministically — 3 scans → 2, cold and warm.
- Query work removed rather than moved: `getProducts` and `adminGetProducts` paginated before projecting (they cloned and stripped all ~300 products, then sliced the page — a 1-card home rail projected 300 rows); `getStoreClock` is memoised per instant because `Intl.formatToParts` measured 28.34 ms per 300 calls inside the delivery sweep; search transliteration is memoised by input value so a keystroke no longer re-normalises the catalog (§09).
- Two interaction defects found by the gates and fixed: LX-1018 — `run-e2e`'s dock/banner overlap check compared rects from two different instants and failed on a layout that never existed on screen (frame sampling: 0 overlapped painted frames in 198 vs 1 in 16 montage reads); it now takes one atomic snapshot. LX-1019 — a fast sequence of delivery-filter clicks could be silently dropped because React Router commits the URL inside a transition and the rendered radio lagged it by 223–1191 ms; the radio now shows the pressed value until the URL catches up. LX-1019 reproduced identically on the untouched baseline build, so it is a pre-existing defect, not a WS08 regression.
- No bundle cost and no new dependency: `seed` 67.04 kB, `apiClient` 311.47 kB (identical hash), `index` 273.01 kB before and after. A `seedVerified` fast path was written, measured to grow the seed chunk 65 KiB → 75.5 kB on the critical path, and reverted.
- Final gates on the WS08 source: `tsc` 0, guards 23 rules clean, build 0, `vitest` 25 files / 239 tests, browser E2E PASS, sync 22/22, delivery E2E PASS (full cart → checkout → tracking → invoice → admin funnel), realtime E2E PASS.
- Recorded honestly: the three lab `qa-perf.mjs` runs of this session are printed in full and none is used to claim a speed-up, because the host was saturated (the operator's browser held ~2.2 of 4 cores; FCP reached 4.4 s at a 13 ms TTFB, single LCP samples 10–95 s). Wall-clock LCP is therefore not attributable here; the deterministic metrics are. LX-1010 stays OPEN (the gate is structural and the two levers that would close it are forbidden by the brief: removing `SeedGate` and altering the modelled latency); LX-1011 is FIXED. LX-1015/LX-1016/LX-1017 are untouched and still separate.
- Preservation: no visual, copy, routing, schema, pricing, stock, RBAC or API change. Strings stay in `src/lib/i18n.ts` with hy/ru parity, images stay behind `LumexImage`/`studioImages.ts`, no `any`, `ts-ignore`, `eslint-disable`, skipped test or weakened assertion, and nothing was committed, pushed or deployed. Full detail: `FINAL_QA_LEDGER.md` §10.

---

WORKSTREAM 08 — PARTIAL
LCP: 0/28 PASS measured this session (blocked by host contention — last trustworthy lab run remains WS07's 23/28)
CLS: 28/28 PASS (unchanged; no layout-affecting edit)
INTERACTION: 28/28 PASS in the WS07 reference run; WS08 added one fix for dropped filter clicks (LX-1019)
LX-1010: OPEN — structural (SeedGate + modelled latency), attribution measured, levers forbidden by the brief
LX-1011: FIXED — catalog product-store scans 3 → 2 (deterministic counter), pools share one request
REGRESSIONS: none — tsc 0, guards 23 clean, build 0, vitest 239/239, E2E PASS, sync 22/22, delivery PASS, realtime PASS, bundle byte-identical
REMAINING BLOCKERS: wall-clock LCP/INP not attributable on this host (operator browser ~2.2 of 4 cores); LX-1010 needs an architecture/product decision; LX-1016 host deploy check still forbidden
READY FOR WORKSTREAM 09 — yes, for everything except a trustworthy lab LCP table

---

## Workstream 08A — Visual transformation & CMS control

Implemented directly on top of the WS08 tree: no new dependency, no schema removal, no API contract
change, and no weakened gate. Two content kinds were added additively (`CONTENT_SEED_VERSION 1 → 2`).

### Shipped

- **Hero carousel — content kind `heroSlides`, singleton key `hero-slides`.** `HeroCarousel` renders N
  slides, each with desktop + mobile artwork, hy/ru label-heading-description, primary and optional
  secondary CTA (internal route or `https://`), alignment, text theme, overlay intensity, focal point,
  Asia/Yerevan start/end window, enable flag and explicit order. Image-only slides are valid.
  Behaviour: 6 s autoplay (`autoplayMs`, `0` disables), 600 ms crossfade or horizontal slide, prev/next,
  dot indicators with an active progress bar, touch swipe, `ArrowLeft/ArrowRight/Home/End`, pause on
  hover and focus, pause on `visibilitychange`, full bypass under `prefers-reduced-motion`, all controls
  hidden for a single slide, zero active slides → the existing static `HeroCarouselFallback` (never
  invents a campaign), first slide `priority`, every later slide lazy.
- **Daily offer — content kind `dailyOffer`, singleton key `daily-offer`.** `DailyOfferCard` keeps the
  premium photographic card: discount label, localized heading, live price + crossed-out previous price,
  real availability, CTA, and a H/M/S countdown that renders only when a genuine `endsAt` exists
  (`product.discount.endsAt` or the offer window). Modes: `manual` (admin-selected product), `auto`
  (highest live discount, one shared `AUTO_OFFER_PARAMS` in `src/lib/offerSource.ts` used by both the
  homepage and the admin preview), `hidden` (the carousel expands to 12/12). No price is ever stored in
  the CMS — the card always goes through `resolveProductPricing`.
- **Multiple scheduled offers, deterministic conflicts.** `DailyOfferContent.scheduled[]` entries are
  filtered by `enabled` + Yerevan window, then ordered by `priority` desc → later `startsAt` → list
  position; the winner is merged over the base record and still passes the base window and `hidden`
  checks (`resolveDailyOffer()` in `src/services/mockApiContent.ts`).
- **Admin editors reuse storefront components instead of duplicating them.** `HeroSlidesEditor` shows a
  live `HeroCarousel` preview (desktop/mobile toggle via the new `forceMobile` prop, autoplay off);
  `DailyOfferEditor` shows the real `DailyOfferCard`. Both mount inside the existing
  `ContentEditorShell`, so draft/save, schedule, publish, unpublish, versions and revert, audit logging,
  central query invalidation and cross-tab sync are inherited rather than re-implemented.
- **Reusable admin fields.** `SelectField`, `DateTimeField` (Yerevan UTC+4 round-trip + window
  validation), `MediaPickerField` (library search, 2 MB upload through `useCreateMediaAsset`,
  replace/clear), `ProductPickerField` (name/SKU search across `status:'all'` plus a rail of live
  discounted products for "select an existing valid promotion"), and `ItemShell` gained duplicate +
  confirm-before-remove.
- **Product card, category tiles, header.** Single restrained brand label, borderless card with a
  hairline ring, larger photographic mat, token discount pill, circular wishlist/compare controls,
  bottom-aligned price + 44 px ATC, 300 ms hover language; category tiles now use a softer token scrim,
  a larger title, a 36 px arrow affordance and an artwork-free fallback (Lucide `Wrench`) instead of
  borrowing another category's photo; header keeps its sticky elevation but moves to the deeper
  `emerald-800` catalog pill and a lighter search field. Full contract: `DESIGN_SYSTEM.md` §7.
- **Navigation to the new screens** (both under the existing `content.merchandising` capability):
  `Admin → Content → Merchandising → Slider` (`/admin/content/slider`) and
  `Admin → Content → Merchandising → Daily offer` (`/admin/content/daily-offer`); shared artwork lives in
  `Admin → Content → Media library` (`/admin/content/media`).
- **i18n.** All new admin and storefront strings are in `src/lib/i18n.ts` with hy/ru parity
  (`cms.hero.*`, `cms.offer.*`, `cms.mediaPicker.*`, `cms.productPicker.*`, `cms.option.*`,
  `home.carousel.*`, `home.offer.*`).

### Gates run this session

| Gate | Result |
| :--- | :--- |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `node scripts/check-guards.mjs` | PASS — 23 hygiene & token rules clean (two regressions it caught in the new code were fixed: a `rounded-pill` and interpolated `rgba()` scrims, now token gradients) |
| `npx vitest run` | 25 files / 239 tests passed (includes `i18nKeys` parity and `contentRules`) |

### Deferred verification (not run this session)

- Browser matrix: `scripts/verify-ux.mjs` (axe at 390/1440) and `scripts/test-responsive.mjs`
  (320–2560) were not re-run after the WS08A edits, so the new carousel, offer card, product card and
  category tiles have **no axe or overflow evidence yet**. Static review only: inactive slides are
  `aria-hidden` *and* removed from the tab order, every control is a real button with an accessible
  name, and no new `100vh`/arbitrary colour was introduced.
- Runtime E2E (`run-e2e`, `run-sync-e2e`, `run-delivery-e2e`, `run-realtime-e2e`) and a production build
  were not executed, per the workstream's execution mode.
- CMS walk-through of the two new editors (create → duplicate → reorder → schedule → publish → revert,
  in two tabs) is manual and still open.
- Real-network LCP for the carousel first slide and for the daily offer card is unmeasured; only the
  eager/lazy split is implemented.

### Remaining assets

- Hero slide photography: desktop `2400×1100`, separate mobile `1080×1350` — one distinct campaign
  image per slide. The CMS ships with no campaign slides, so the storefront currently renders the static
  fallback until an admin uploads artwork.
- Daily-offer photography: `1200×900` product-led studio shot (optional; the product image is used when
  empty).
- Category artwork: only six bundled studio photographs exist for fifteen category slugs, so several
  tiles still share a picture. Each category needs its own `1200×900` (`4:3`) image uploaded through the
  media library to satisfy "category-specific photography".

