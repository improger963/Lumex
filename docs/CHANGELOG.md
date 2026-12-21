# Changelog

Short, dated summary of every development phase of the LUMEX storefront and
admin console. The detailed per-phase note files (`PHASE*_NOTES.md`,
`*_NOTES.md`, audit and progress reports) were consolidated here during the
final repository cleanup on 2026-12-06.

## 2026-11-30 — Phase 1: Foundation

- React 19 + Vite + TypeScript + Tailwind v4 scaffold with the
  `app / components / hooks / services / store / lib` split.
- Bilingual i18n (`hy` default, `ru`) with persisted locale.
- IndexedDB (`idb`) schema, non-destructive seeding and demo catalog, brands,
  categories and users.
- Design tokens v1 and base UI primitives.

## 2026-12-01 — Phase 1.5 / 2: Brand retrofit & storefront

- Rebranded to LUMEX (SKU prefix `LX-`, legacy `PG-` rows migrated).
- Design System v1.5 tokens kept in sync across `index.css`,
  `tailwind.config.ts` and `DESIGN_SYSTEM.md`.
- Public storefront: home, catalog, category, product, search, wishlist,
  compare, FAQ, contact and auth pages.

## 2026-12-02 — Phase 3–7C: Commerce, admin, design v2/v3

- Cart → checkout → payment simulator → order confirmation → invoice →
  track-order flow.
- Admin panel with RBAC (`admin` / `manager`): products, categories, brands,
  orders, coupons, inventory, users, settings.
- Cost + markup pricing, discount and promo rules, internal product codes.
- Design System v2/v3 iterations and admin/account polish.

## 2026-12-03 — Design System v4/v5, E2E, catalog search

- Design System v5 "Sage Emerald": strict radii, 3-level shadows, semantic
  tokens; every primitive migrated.
- Catalog search moved to `/catalog?q=…`.
- Playwright E2E harness and additional admin features; cart stability fixes.

## 2026-12-04 — Responsive, communication pack, realtime, admin hardening

- Responsive design system across a 13-viewport matrix with mobile bottom
  navigation.
- Communication pack: live chat, context-aware messenger links
  (Telegram / WhatsApp / Viber), outbox, notification centre and back-in-stock
  alerts.
- Admin optimistic concurrency, audit log, CSV exports and saved views.
- Realtime sync framework: `BroadcastChannel` / localStorage transport, a
  WebSocket transport, typed events with topic RBAC and the dev relay
  (`npm run relay`).

## 2026-12-05 — Token refactor & admin polish

- Border-radius token refactor and simplified header/footer structure.
- Admin visual polish pass.

## 2026-12-06 — CMS content engine, admin master plan, UX polish

- CMS content engine: draft/publish/schedule/revert, version history, media
  library, sanitised rich-text AST and aggregated public site content.
- Admin Master plan: single permission matrix, domain invalidation map and
  measured operator jobs.
- UX/UI perfection pass: axe WCAG AA accessibility, CLS, contrast, touch
  targets and hy/ru key parity; responsive matrix re-verified.
- Functional hardening v2 (atomic stock ledger, cart validation, order
  idempotency) and a single delivery-estimate source.
- Final audit and repository cleanup (this changelog).

## 2026-12-11 — V10 interaction refinement pass

- Route progress bar: completion sweep (the indeterminate segment resolves into
  a single left-to-right fill, never a guessed percentage) and a 3px track on
  phones; delay threshold, reduced-motion fade and the single-bar contract are
  unchanged.
- Sticky chrome: new `useScrollThreshold` hook (one passive listener coalesced
  through rAF, enter/exit hysteresis). Header compacts at 72px and releases at
  24px, the admin topbar elevates at 24px and releases at 6px — no per-pixel
  rerenders and no shadow strobe on elastic scroll.
- Positioning copy: `index.html` and `metadata.json` describe LUMEX as a
  multidisciplinary platform (materials, plumbing, sanitary ceramics, bathroom
  furniture, tools) instead of a tool-only shop; the static `og:image` now
  points at a file that exists in the build (`/icon-512.png`) rather than a
  `/src/assets` path that 404s once bundled.
- Tests: `useScrollThreshold` hysteresis/cleanup coverage added.

## 2026-12-11 — V10 bilingual content pass

- Terminology: the Armenian UI now consistently uses «ապրանքանիշ» (declined
  -ներ / -ների / -ի / -ով / -ը) instead of the Russian calque «բրենդ»; Russian
  keeps «Бренд». 50 storefront and admin strings plus the CMS seed were aligned.
- Brand messaging: `brand.about`, the homepage SEO title/description and the
  document metadata lead with the multidisciplinary positioning (materials,
  plumbing, sanitary ceramics, bathroom furniture, engineering systems, tools)
  and the secondary line «Գաղափարից մինչև իրականացում» / «От идеи до реализации».
  Homepage titles no longer repeat the brand, because the shared title template
  already appends « — LUMEX».
- Recovery and auth copy: empty search/catalog and empty cart states now state
  the next action; login/register headings drop the «Մուտք համակարգ» calque and
  the malformed «Ձեր LUMEX հաշիվ պատվերներին հետևելու համար» construction.
- FAQ seed: `buildFaq()` was an empty placeholder, so `/faq` kept falling back
  to a static i18n list that contradicted the live checkout (it promised payment
  methods and delivery windows the settings no longer matched). The CMS record
  now seeds five categories and nineteen answers — order and payment (incl. the
  real method set), delivery and pickup, warranty and returns, selection and
  comparison, account and support — and `FaqPage` renders them grouped by
  category again. Answers state only behaviour that exists in the code and point
  at the page that owns owner-editable facts (delivery tariffs, warranty terms,
  return deadlines, opening hours). `CONTENT_SEED_VERSION` moves to 10 and the
  FAQ joins `REFRESHABLE_SYSTEM_KEYS`, so untouched installs pick the new copy
  up while an edited FAQ is never overwritten.
- `LUMEX_CONTENT_GLOSSARY.md` documents the messaging hierarchy, voice rules,
  the hy/ru term tables, the protected content (legal entity, interpolation) and
  a source-of-truth map for every string group, so future copy stays consistent
  and never creates a second competing content source.

## 2026-12-11 — V10 art direction & visual identity

- Campaign photography: six hero campaigns now ship original, art-directed
  artwork in two compositions each — a 2400×1100 desktop frame and an
  independently reframed 1024×1280 phone frame — instead of reusing a category
  tile in the hero. `brand-world`, `professional-tools`, `hand-tools`,
  `new-arrivals`, `selected-offers` and `materials` are declared in
  `HERO_CAMPAIGN_ARTWORK`; every frame keeps one third of empty composition for
  live copy, so nothing is baked into the pixels.
- Category photography: thirteen previously blank categories received editorial
  studio images, so `CATEGORY_IMAGE_MAP` now covers all twenty seeded slugs and
  the mega menu, home tiles and catalog surfaces stop falling back to an icon.
- Hero seed: `buildHeroSlides()` became a ten-campaign set with explicit
  publication eligibility. Five campaigns are live and point at populated
  destinations (`/catalog`, `?category=hand-tools`, `?sort=new`,
  `?discounted=true`, `/brands`, `/page/about`); `materials` ships finished
  artwork but stays unpublished because the catalog has no building-materials
  category, and renovation/plumbing/kitchen/bathroom remain drafts. Each slide
  carries desktop + mobile artwork, focal point, alignment, text theme and
  overlay intensity tuned to its own composition (light frames use graphite copy
  over a white scrim, dark frames white copy over an obsidian scrim).
  `CONTENT_SEED_VERSION` moves to 12.
- Portrait art direction: the phone frames were recomposed so the subject sits in
  the upper third and the lower two thirds stays empty — a pale surface for the
  graphite-on-light campaigns, a deep graphite field for the white-on-dark one.
  Measured against the live DOM the mobile hero is 358 × 477 px and its copy band
  spans ~74 % of the frame, so mid-frame subjects forced a scrim dense enough to
  erase the photograph. With the surface now reserved, `HeroCarousel` holds a
  dense plate through the copy band and clears the top of the frame (floor 0.92
  for graphite copy, a full-height veil at 0.80 for white copy), and the
  eyebrow gains its own chip where it reaches the untinted part of the frame.
- `professional-tools` was re-shot on both breakpoints: the desktop frame keeps
  its tools right of the 58 % mark so copy never crosses bare metal, and the
  overlay moved 56 → 70 because the bench behind the copy is mid-grey, not dark.
- Image pipeline: `scripts/generate-studio-images.mjs` now detects master MIME
  types, cover-crops each output to its declared aspect before scaling, supports
  per-output quality, reads full-resolution masters from the git-ignored
  `.artwork/` directory and skips absent masters with a warning. One run moved
  from 14 to 64 WebP derivatives (2 096 KB total) with payload inside the
  desktop-hero, mobile-hero and category-tile targets.
- Missing-image states: `LumexImage` accepts `missingKind` and now distinguishes
  a SKU without photography, a category without artwork, a campaign still in
  production and a genuine download failure, each with its own localized copy
  and icon.
- `LUMEX_VISUAL_ASSET_MANIFEST.md` records every asset (id, path, rights,
  purpose, dimensions, size, variants, integration point) plus the blocked
  dependencies that keep a campaign unpublished.
- `scripts/qa-hero-art.mjs` captures every live campaign slide at 1440 × 900 and
  390 × 844 into `docs/ux/art/`, so framing, copy placement and scrim contrast
  can be reviewed after any master or token change.

## 2026-12-11 — V10 commercial integrity: one merchandising engine

- Merchandising: `src/lib/merchandising.ts` is now the only place that maps a
  rail intent to a query and declares what its label may claim (`observed`,
  `descriptive`, `editorial`). `HomeProductRails` no longer branches on
  `rail.source`; it renders the plan the engine returns and shows a provenance
  chip (editorial selection / by sales data) where the wording is not
  self-evident.
- The homepage "popular" rail is finally popular. It reads
  `getBestSellerProducts()`, which ranks by units sold in non-reversed orders,
  instead of `sort: 'featured'` — a discount-depth sort that was being published
  under a popularity heading. When no sale exists the rail removes itself rather
  than relabelling the discount ladder, and it is also dropped from the tab
  strip, so the section can no longer be advertised without evidence. A rail
  whose CMS `productIds` are empty hides for the same reason.
- Recommendations: `src/lib/recommendations.ts` ranks deterministically on
  shared category, shared brand, shared spec values, shared spec dimensions and
  a ±35 % price band, with product-id tie-breaking so the rails are stable
  across renders. `getRelatedProducts` now uses it instead of the previous
  "same category first, then anything else" slice.
- Product page: the "frequently bought together" bundle was fed by the
  related-products list, so the heading asserted co-purchase the data could not
  support. It now reads `getFrequentlyBoughtTogether()`, which derives pairs from
  real baskets and requires two independent orders before it calls anything
  frequent. Below that bar the same block renders as a neutral «Լրացրեք
  ընտրությունը» / «Дополните выбор» panel with a category note, and the related
  rail below it excludes whatever the bundle already offered so one page never
  repeats a card.
- Query layer: `queryKeys.bestSellers` and `queryKeys.frequentlyBoughtTogether`
  join the central invalidation map for product, stock, price, discount, promo
  rule and order events, so a new or reversed order refreshes both feeds.
- Tests: 19 new cases cover the ranking weights, the co-purchase and units-sold
  aggregation, the rail plans and the claim taxonomy (356 total).
- `LUMEX_MERCHANDISING.md` documents the engine, the claim rules and the
  dependencies that block a richer rule set.

## 2026-12-11 — V10 brand identity: one identity across every surface

- `scripts/generate-brand-assets.mjs` (`npm run assets:brand`) now owns
  `public/favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`
  and a new 1200 × 630 `og-image.png`. It reads the palette from
  `src/index.css` and the wordmark/slogan from `src/lib/i18n.ts`, so the
  identity tile, the PWA icon and the share card cannot drift from the design
  system or the approved copy.
- Corrected off-palette browser surfaces: `favicon.svg` used `#6BAF6B` on
  `#1F1F1D` and `site.webmanifest` used `#6BAF6B` / `#FAFAF8`; none were
  registered tokens. They now resolve to `brand-800` / `champagne-300` and
  `brand-900` / `bg-page`, matching the in-app `Logo` badge and the
  pre-hydration `index.html` paint.
- `site.webmanifest` also gains `lang`/`dir`, an `apple-touch-icon` entry and
  the approved multidisciplinary description (previously a tool-only store
  description, contradicting the brand positioning).
- The `Logo` fallback mark now uses `champagne-300` for the star on both
  variants (previously `champagne-100` on light surfaces), so the header badge,
  the footer variant and the generated app icon carry the identical mark.
- `index.html` now declares `og:image` / `twitter:image` as the brand card with
  width, height and alt metadata, plus `og:locale` `hy_AM` (alternate `ru_RU`)
  and a dedicated `apple-touch-icon`. Per-page art direction in `src/lib/seo.ts`
  is unchanged.
- Three guard rules keep static identity files honest:
  `brand-surface-color` (no non-token hex in `favicon.svg`, `site.webmanifest`,
  `index.html`), `brand-surface-token` (manifest and document colors must equal
  `brand-900` / `bg-page`) and `brand-surface-asset` (the head may only reference
  files that exist in `public/`).
- `/dev/styleguide` gains a brand identity section built from the real `Logo`,
  `LumexImage` and i18n strings: identity tile at both manifest sizes, wordmark
  at `lg`/`md`/`sm` on light plus the `light` variant on graphite, and the brand
  voice copy. Five new `styleguide.brand*` keys in hy and ru.
- `LUMEX_BRAND_GUIDELINES.md` becomes the strategic brand reference (identity,
  positioning, logo governance, color discipline, typography, geometry, motion,
  voice, message hierarchy, storefront/admin standards, accessibility, external
  formats, governance and approval boundaries). `DESIGN_SYSTEM.md` remains the
  technical reference and now documents the brand surfaces and the correction
  record.
- Verified: `tsc --noEmit` clean, `check:guards` PASS (26 rules), full Vitest
  suite unchanged, production build succeeds.

## 2026-12-11 — V10 technical SEO: one metadata engine

- `src/lib/seoConfig.ts` is now the single source for the approved origin
  (`VITE_SITE_URL`, https only, `https://lumex.am` fallback), deployment
  classification (production / preview / development / local / test),
  canonical and hreflang builders, filter detection and route families. No page
  builds its own SEO URL any more.
- `usePageSeo()` was rewritten on top of it: one robots policy computed from
  environment × route family × requested directive × filters; canonicals are
  normalized onto the approved production origin and keep only `page` > 1 and
  `lang=ru`; hreflang is emitted only on `index,follow` pages; `og:locale` /
  `og:locale:alternate` follow the active language; the default 1200 × 630 card
  is absolute; JSON-LD is deduplicated by `@type`, serialized safely and
  re-written from scratch on every navigation.
- `crawlerImageUrl()` drops session-scoped `blob:` media (IndexedDB uploads)
  and inline `data:` payloads and absolutizes build/public assets, so
  structured data and Open Graph never publish unfetchable images.
- Bilingual URLs are crawlable: Armenian stays on the clean URL, Russian
  self-canonicalizes on `?lang=ru`. `useUiStore` and the i18n bootstrap prefer
  the URL over localStorage, `LanguageUrlSync` keeps the parameter in history
  across SPA navigation, and `LanguageSwitch` renders real anchors with
  `hreflang` and `aria-current` while still intercepting plain left clicks.
- Page metadata: product pages honor CMS `seo.title` / `seo.description`
  overrides and emit ProductGroup with one Offer per variant; brand, CMS, FAQ
  and contact pages gained WebPage/Breadcrumb/Brand JSON-LD; CMS canonicals
  derive from the real pathname (so `/legal/*` no longer canonicalizes to
  `/page/*`); wishlist and compare are `noindex,nofollow`; filtering is
  detected through `hasSeoFilterParams`, which ignores `utms` and the language
  switch.
- Sitemaps are an index (`/sitemap.xml`) plus typed children
  (`/sitemaps/{pages,categories,brands,products}.xml`), generated before every
  build with reciprocal `hy` / `ru` / `x-default` alternates and no fabricated
  `lastmod`. Only active products are emitted; account, commerce, auth,
  `/search`, `/wishlist` and `/compare` are excluded.
- `robots.txt` keeps `/search` crawlable so its `noindex` is discoverable and
  adds `/invoice`, `/payment-simulator` and `/dev/` to the private set.
- Preview indexing protection: `vercel.json` returns
  `X-Robots-Tag: noindex, nofollow` for every `*.vercel.app` host, alongside
  the runtime exclusion. `VITE_SITE_URL` and `VITE_GOOGLE_SITE_VERIFICATION`
  are documented in `.env.example`.
- Admin: the product SEO panel gained recommended-length hints (60 / 155) and
  non-blocking warnings when a field exceeds the engine's truncation point,
  with hy/ru strings.
- `index.html` now declares absolute Open Graph / Twitter image URLs; the
  approved multidisciplinary identity copy is unchanged.
- `LUMEX_SEO_GUIDELINES.md`, `LUMEX_SEO_KEYWORD_MAP.md` and
  `LUMEX_SEO_INDEXING_POLICY.md` document the engine, the published keyword
  map and the indexing matrix.
- Verified: `check:guards` PASS (27 rules), `tsc --noEmit` clean, all 356
  Vitest tests pass, production build succeeds with 334 sitemap URLs.

## 2026-12-16 — Backend V1 & V2: core architecture + identity

- **Backend V1 foundation** already on `main`: modular Laravel 12 skeleton,
  `/api/v1` versioned API, centralized `ApiExceptionRenderer` with
  machine-readable codes, `AssignRequestId` + `LogRedactor` +
  `SecurityHeaders` + `LimitRequestSize` middleware, health probes, Redis
  queue/cache/session defaults, Money VO, `PaginatedResource`, `SetLocale`
  promoted to global stack so unrouted 404/405 also localize. Added
  `lang/{hy,ru,en}/api.php` for error message localization.
- **Backend V2 — Identity, Authentication, Security & RBAC** (this session):
  - 6 additive migrations extend `users` and introduce `customer_profiles`,
    `roles`, `permissions`, `role_permission`, `user_role`, `user_sessions`,
    `audit_logs`, `identity_tokens`.
  - Argon2id hashing (`config/hashing.php`), transparent rehash on login.
  - Sanctum stateful cookie auth; `AuthSessionRecorder` mirrors session
    metadata and destroys Redis rows on revoke.
  - `RbacResolver` is the single authoritative permission source (Redis
    cached, invalidated on role / permission changes). 45 capability strings
    mirror `client/src/lib/permissions.ts` verbatim.
  - Actions: `RegisterCustomer`, `LoginUser`, `LogoutUser`,
    `LogoutAllDevices`, `ChangePassword`, `RequestPasswordReset`,
    `ResetPassword`, `VerifyEmailAction`, `RevokeSession`,
    `UpdateCustomerProfile`, `CreateStaffUser`, `UpdateUser`, `UpsertRole`.
  - Controllers under `Api/V1`: `AuthController`, `PasswordController`,
    `EmailVerificationController`, `SessionController`, `AccountController`
    plus `Api/V1/Admin/{UserController,RoleController,PermissionController,AuditLogController}`.
  - Policies (`UserPolicy`, `RolePolicy`, `PermissionPolicy`,
    `AuditLogPolicy`), `PermissionMiddleware` (route alias
    `can.permission:{name}`), `EnsureAccountActive` (`active`).
  - Notifications `ResetPasswordNotification`, `VerifyEmailNotification`
    (queued) + `lang/{hy,ru,en}/auth.php` catalogs.
  - `RolesAndPermissionsSeeder` (idempotent, no user creation),
    `php artisan lumex:admin:create` (no default credentials, refuses
    production unless `LUMEX_BOOTSTRAP_ADMIN=true`).
  - Reverb channels are permission-aware: `admin` requires staff, `chat`
    requires `chats` or `inbox`, `customer.{id}` extends to staff with
    `customers`.
  - New feature suite `IdentityContractTest` (9 scenarios) exercises the
    registration, enumeration defense, RBAC denial, last-admin guard,
    password change, audit immutability and forgot-password enumeration.
  - Documentation: `docs/backend/IDENTITY_AND_SECURITY.md`;
    `ARCHITECTURE.md §7` and `FRONTEND_CONTRACT_MAP.md` updated to reflect
    implemented state.
  - Verified: 27 phpunit tests / 83 assertions green, `pint --test` clean.

## 2026-12-16 — Backend V3: catalog & product management

- Authoritative catalog on the V1/V2 foundation: hierarchical categories, brands,
  products with hy/ru translations, dynamic typed attributes + options, variants,
  media, relationships, the public storefront read API and the full admin CRUD API,
  CSV/JSON import & export, Redis read caching (`CatalogCache` versioned families)
  and Reverb `CatalogEvent` broadcasts; a single `RecordsCatalogMutation` write
  concern centralizes audit + optimistic `version` concurrency + cache busting.
- Cost is defended at every layer and never leaks to public/cached/broadcast
  projections; no stock or campaign pricing is fabricated (deferred to V4/V5).
- Feature suite `CatalogContractTest`; design documented in
  `docs/backend/CATALOG_ARCHITECTURE.md`.

## 2026-12-16 — Backend V4: inventory, warehouses, suppliers & procurement

- **Inventory**: physical `warehouses` (single-default invariant, delete
  deactivates when history exists), per-warehouse `inventory_balances`, an
  append-only `inventory_movements` ledger (UUID PK) whose **only writer is
  `InventoryEngine`** (`run`/`apply`/`reverse`/`adjustIncoming`), reservations with a
  scheduled expiry job, manual adjustments, inter-warehouse transfers, cycle counts,
  opening-balance imports and server-derived public `AvailabilityService`
  (`available`/`out_of_stock`/`unknown`, never fabricated). Invariants: idempotency
  keys, deterministic row locking, non-negativity, moving weighted-average cost.
- **Procurement**: `suppliers` + contacts + `supplier_products` mappings (private,
  dedup on name-key/verified tax-id), the purchase-order lifecycle
  (`draft → pending_approval → approved → ordered → partially_received → received →
  closed`) with an exact frozen `PurchaseOrderMath` snapshot, goods receipts that
  post accepted-only stock + cost through the engine, supplier returns capped by
  eligible received quantity, and threshold-driven `ReplenishmentService` planning /
  low-stock monitoring. No payments or accounting entries (later phase).
- Typed after-commit events (`StockChangedEvent`, `InventoryChangedEvent`),
  post-commit cache invalidation, `inventory`/`suppliers`/`purchases`/
  `purchases.manage`/`returns` capabilities, and hy/ru/en parity via
  `lang/*/inventory.php` + `lang/*/procurement.php`.
- Frontend: real HTTP adapters (`inventoryApi`/`procurementApi` transports with
  explicit demo/backend modes and **no silent mock fallback on failure**), plus new
  admin Warehouses, Transfers and Counts screens wired to the server.
- Verified: `InventoryContractTest` (8) + `ProcurementContractTest` (7) — server
  suite 49 passed / 281 assertions, `pint --test` clean (367 files); client tsc 0,
  guards pass, vitest 366. Documented in
  `docs/backend/INVENTORY_ARCHITECTURE.md` and
  `docs/backend/PROCUREMENT_ARCHITECTURE.md`; surfaced four real fixes (balance
  `adjust` policy arity, ledger UUID key handling, missing movement `currency`
  column, count-approval posted-adjustment count).

## 2026-12-16 — Backend V5: pricing, promotions & commercial engine

- **One authoritative pricing core**: `App\Services\Pricing\PricingEngine` is the sole
  price authority, composing `PriceListResolver`, `PromotionEngine`, `CouponValidator`
  and `TaxResolver` behind `priceCatalog()`/`priceSellable()`/`quote()`. Every price is
  computed on the server in **integer AMD minor units** (`App\Domain\Money`) with the
  nearest-10-AMD lattice; no client value is ever trusted and no price is fabricated.
- **One promotion concept**: `PromotionEngine` runs a single `Promotion` aggregate with
  an explicit lifecycle (`draft → scheduled → active → paused → expired/archived`, one
  `effective()` window evaluation — scheduled jobs never gate pricing), multi-target
  resolution (product/variant/category/brand/customer_group, exclusion wins) and a
  strict **non-stacking** policy: one winning LINE benefit (lowest final, then priority/
  precedence/id), one CART benefit, line + cart combine only when neither is exclusive,
  and a coupon replaces a second cart monetary benefit (`coupon_conflict`). Guards
  reject zero/negative/non-discounting results.
- **Coupons, tax, quotes & history**: transactional `CouponValidator` +
  `POST /coupons/reserve` (UUID reservation + idempotency, auth-only; consumption and
  the redemption ledger are deferred to V6), configured-only `TaxResolver` (VAT
  inclusive/exclusive, turnover — `configured:false` when unset), frozen price quotes
  with snapshots, immutable `price_history`, admin `previewPricing`, bulk
  preview→confirm and CSV/JSON price import/export on the existing job architecture.
- **21 tables** across 5 migrations (`price_lists` … `price_bulk_operation_items`);
  typed after-commit events + Reverb broadcasts (`pricingChanged`/`discountChanged`),
  Redis cache isolation with post-commit invalidation, and `priceLists`/`coupons`/
  `customerPricing`/`taxConfig`/`pricingHistory`/`bulkPrices`/`priceListImport`
  capabilities plus a `discounts` promotion policy; hy/ru/en parity via
  `lang/*/pricing.php` + `lang/*/promotions.php`.
- Frontend: real HTTP adapters (`pricingApi` transport in `pricing.ts` /
  `pricingTransport.ts` with explicit demo/backend modes and **no mock fallback** —
  public reads return `null` and admin writes reject `501` in demo), `usePricing`
  overlays the server price card onto the storefront (PDP/cards/daily offer) so demo
  rendering is byte-for-byte unchanged, and `useAdminPricing` + a mode-aware
  `PromotionsPage` project server promotions onto the unified read model.
- Verified: `PricingContractTest` (8) — server suite 57 passed / 349 assertions,
  `pint --test` clean; client tsc 0, vitest 366. Documented in
  `docs/backend/PRICING_ARCHITECTURE.md` and
  `docs/backend/PROMOTION_ARCHITECTURE.md`. Order placement and coupon
  consumption/redemption remain **V6** (§39).

## 2026-12-16 — Backend V6: cart, checkout & order management

- **Cart (one `CartEngine`)**: guest carts behind an opaque `X-Cart-Token`
  header / http-only `lumex_cart` cookie, authenticated carts, §07 guest-cart
  merging (adopt wholesale or sum-and-cap with `conflicts[]`, never delete),
  owner-scoped address book with a single default, engine-side per-unit
  integrality, decimal(14,3) quantities, soft availability issues — no cart
  write ever touches stock; every total is a live `PricingEngine` re-quote.
- **Checkout (one `CheckoutEngine`)**: uuid session lifecycle
  (`open → quoted → awaiting_confirmation → placed/expired`), selection changes
  invalidate stored quotes, config-driven delivery/payment validation, material
  change forces explicit confirmation (§14), honest boundaries kept: no
  fabricated delivery windows (§12) and no payment processing — online
  providers quote unavailable and placement refuses them (§13).
- **Placement (`PlaceOrder`, single atomic transaction)**: MySQL-backed
  idempotency (unique claim + request-stable fingerprint; replays return the
  original order *before* any live re-validation), immutable item/commercial/
  address snapshots, `ORD-` numbers, `InventoryEngine` reservations created
  COMMITTED under row locks (no overselling, no stock lapse after confirm),
  coupon reserve+consume against the V5 ledger, guests cannot redeem; audit +
  Reverb events only after commit.
- **Lifecycle**: four independent state dimensions (status/payment/fulfillment/
  delivery) with an enum edge table, `expectedVersion` optimistic locking,
  status history, cancellation with exactly-once restocking +
  `refund_obligation` seam, fulfillment foundation behind a separate
  `orders.fulfill` grant, amendments behind `PATCH` (totals stay immutable).
- **Surfaces**: public cart/checkout + guest order tracking (constant-time
  token), account orders/addresses, admin order console + cached status
  counters; RBAC grants `orders`, `orders.fulfill`, `orders.documents`, COGS
  still behind `products.costPrice`; `OrderCache` family-versioned reads with
  synchronous write busting; audited `OrderEvent` + broadcast-only
  `ShopperEvent` on private channels; en/hy/ru parity for `cart`, `checkout`
  and `orders` lang files; scheduled `ExpireCartsAndCheckouts` sweep.
- **Frontend**: new `commerceApi` transport (`services/http/orders.ts` +
  `ordersTransport.ts`) with strict demo/backend isolation and **no silent
  mock fallback**; account orders, addresses, guest tracking, cart and checkout
  primitives wired through `apiClient`; status vocab mapped server→client
  (`pending→new`, `preparing/ready_for_pickup→packed`, ...).
- **Fixes found by tests**: `decimal_places` rule (nonexistent in Laravel)
  replaced with `decimal:0,3`, placement replay no longer blocked by the
  already-placed session guard, first anonymous cart write passes ownership
  bootstrap.
- Verified: `OrderContractTest` (6 tests) — server suite **63 passed / 455
  assertions**, `pint` clean; client `tsc --noEmit` 0 errors. Documented in
  `docs/backend/CART_ARCHITECTURE.md`, `docs/backend/CHECKOUT_ARCHITECTURE.md`
  and `docs/backend/ORDER_ARCHITECTURE.md`. Payments, delivery promises,
  documents and RMA remain **V7**.

## 2026-12-17 — Backend V7: payments, delivery & returns/refunds

- **Payments (one `PaymentEngine`, §08-§17)**: money as integer minor units
  end-to-end; `PaymentIntent → PaymentAttempt → PaymentTransaction` with an
  **append-only ledger** (`payment_transactions`, no updates — corrections are
  compensating entries). Cash (`cash_on_delivery` / `cash_at_pickup`) and bank
  transfer are the only staff-confirmable methods; confirmation is staff-only,
  amount must match the attempt exactly, and evidence uploads are recorded per
  attempt. Idram adapter stubbed behind the provider contract — unconfigured
  providers never silently succeed. `ExpirePaymentAttempts` scheduled sweep;
  webhook ingress (`POST /payments/{provider}`) is signature-verified and
  replay-safe.
- **Delivery (one `DeliveryEngine`, §18-§24)**: methods → zones → rates from
  configured data only; authoritative checkout quotation
  (`POST /checkout/{session}/delivery-quote`) persists the quote snapshot and
  the fee is never client-submitted. Shipment tracking foundation with proof
  uploads; admin surface is read-only oversight (no fabricated windows).
- **Returns / RMAs (one `ReturnEngine`, §32-§43)**: explicit lifecycle
  `pending_review → awaiting_receipt → received → under_inspection →
  completed` (plus `rejected` / `cancelled`), eligibility window from merchant
  config (`LUMEX_RETURN_WINDOW_DAYS`), per-item approved quantities, immutable
  `return_status_history`, disposition recording (resellable is the only
  restock-eligible class). Customer self-service is ownership-scoped; guests
  via order token.
- **Refunds (one `RefundEngine`, §38-§40)**: a refund is an **obligation, not
  settlement** — create → approve → execute with an explicit ledger entry as
  the only proof of money movement; cumulative refunds never exceed eligible
  collected funds; sources (`cancellation`, `customer_return`, `correction`,
  `overcollection`, `failed_delivery`) and execution paths (`provider`,
  `manual_cash`, `manual_bank`) stay separate. Amounts derive exclusively from
  immutable order snapshots. Exchange foundation table ready (§43).
- **RBAC & surfaces**: grants `payments`, `delivery`, `returns`, and the
  admin-only money gate `returns.refund` (refund reads accept `payments` OR
  `returns.refund` in policy; every money verb is pinned to `returns.refund`).
  Customer endpoints: payment initiate/list/evidence, return eligibility, RMA
  create/list/show/cancel. Admin endpoints: payments console (methods,
  intents, transactions, cash/bank confirm, fail, reconcile, evidence),
  refunds (create/approve/execute/cancel), RMAs (authorize, receipt,
  inspection, dispositions, complete, cancel), delivery oversight.
- **Fixes found by tests**: `hasRole()` → `roleNames()` in both engines,
  append-only models (`PaymentTransaction`, `ReturnStatusHistory`,
  `PaymentEvidence`, `DeliveryProof`) given `$timestamps = false` (no
  `updated_at` column), `RefundEngine::settledIntent` made SQLite-safe
  (`CASE WHEN` instead of MySQL `FIELD()`), missing `$actor` closure binding
  in `RefundEngine::createObligation`, and PSR-7 `Request::getAttribute()`
  misuse in `PaymentMethodResource` / `DeliveryMethodResource` replaced with
  `app()->getLocale()`.
- Verified: `CommerceContractTest` (12 tests — payment/refund/return/delivery
  lifecycle through the real HTTP stack) — server suite **81 passed / 532
  assertions**, `pint` clean. en/hy/ru parity for `payments`, `delivery` and
  `returns` lang files.

## 2026-12-17 — Backend V8: finance & accounting core

- **One `FinanceEngine` (§06 / §09 / §10 / §32 / §34)**: the single choke point
  for every posting — it records the financial *consequences* of domain
  operations and never re-implements the payment/refund/inventory/pricing
  engines. Absolute invariants: **balanced double-entry** (Σ debit == Σ credit,
  both > 0, exact integer minor units — no float), **durable idempotency** on
  `(source_domain, source_event_id)` via a DB-backed `financial_posting_references`
  receipt (a replay returns the original entry, writes nothing), **fail-closed
  period enforcement** (a posting with no covering period or a closed period is
  refused, never silently bucketed), **posting eligibility** (only active,
  postable leaf accounts), and **immutability** enforced at the ORM layer —
  posted entries/lines can never be rewritten or deleted; corrections go through
  a compensating **reversal** (a NEW mirrored-direction entry; the original is
  only flagged `reversed`). Dry-run `preview()` runs the same validators without
  writing.
- **Schema (§08 / §22 / §34)**: `chart_of_accounts` (hierarchical, localized JSON
  names, `is_system`/`is_postable`, balances **derived** never stored),
  `financial_accounts` (cash/bank/provider-clearing settlement accounts;
  confidential `bank_reference`/`account_holder` stay off public projections),
  `financial_periods` (open/closing/closed, business-DATE boundaries in
  Asia/Yerevan semantics), `financial_journals`, `financial_journal_entries` +
  append-only `financial_journal_lines` + `financial_posting_references`.
- **Chart-of-accounts seeder (§08 / §34)**: seeds the default General Journal, a
  24-node operational chart (roll-ups non-postable, leaves postable) and an OPEN
  current-month period. Localized Armenian/Russian labels resolve from the
  verified `finance.php` dictionaries at runtime (never re-invented inline);
  idempotent on stable machine codes; sets `uuid`/`normal_balance` explicitly
  because the parent seeder mutes model events.
- **Admin finance API (§61)** — 20 endpoints under `/admin/finance/*`, every verb
  admin-only behind the dedicated `finance` capability (deny-by-default): chart of
  accounts CRUD (system accounts undeletable, `version` optimistic locking,
  in-use/has-children guards), settlement-account CRUD (delete deactivates when
  there is posted history), periods (create with overlap rejection, close,
  authorised reopen), and the journal (list / manual post returning a `replayed`
  flag / preview / show / reverse). Manual posts are restricted to
  `manual | adjustment | opening` source domains. Form Requests → engine →
  Resources; controllers stay thin.
- **Audit & realtime (§66 / §68)**: one `FinanceEvent` per mutation →
  append-only `AuditEvent` row + a **private `admin`-channel-only** Reverb
  envelope carrying ids/status tokens, never balances or PII.
- **Fixes found by tests**: a dead immutability guard (`getOriginal('status')`
  returns the cast enum under Laravel's enum casts and never `===` a string →
  switched to `getRawOriginal`), and an un-captured `$reason` in the reversal
  transaction closure.
- **Explicitly not shipped** (deferred, reported honestly): the
  domain-originated postings (receivables/payables, COGS and revenue recognition
  from order/payment/refund/procurement events), BI/report endpoints, foreign-
  currency revaluation, and the frontend finance transport selector — `client/`
  is untouched and its demo-mode management-estimate Finance page is unchanged.
- Verified: `FinanceContractTest` (11 tests through the real HTTP stack — balance
  enforcement, non-postable refusal, replay never double-posts, closed/missing
  period rejection, overlap rejection, posted-entry immutability + reversal
  mirroring, RBAC 403 for manager/customer, undeletable system account, operator
  create + relabel) — server suite **92 passed / 582 assertions**, `pint` clean,
  en/hy/ru parity for `finance.php`. Architecture documented in
  `docs/backend/FINANCE_ARCHITECTURE.md`.

## 2026-12-17 — Backend V8.2: financial domain integration (foundation slice)

Connects the V8.1 accounting core to the operational commerce domains through one
centralized, durable integration layer — it does **not** rebuild the engine.
V8.1 and V8.2 are marked separately; V8.2 is a **partial, in-progress** phase.

- **Durable posting outbox (§04)**: `financial_posting_jobs` (transactional outbox,
  unique on `(source_domain, source_event_id)`) records a posting intent **inside**
  the caller's domain transaction. `FinancialPostingCoordinator::enqueue()` is
  idempotent; `ProcessFinancialPostingJob` (queue `finance`, after-commit) resolves
  it; the scheduled `finance:process-postings` sweep (every 5 min, non-overlapping)
  re-claims pending and lease-expired rows so a committed intent is never lost.
  `available_at` doubles as the retry backoff gate and the crash lease. **A posting
  failure never propagates back into the committed domain operation** — it parks
  with exponential backoff and finally marks `failed` for reconciliation.
  `PostingJobStatus`: `pending → processing → posted | failed | ignored`.
- **Fail-closed system→account map (§03)**: `config('lumex.finance.account_map')`
  maps logical keys (cash, bank, customer_advance, receivable, inventory, payable,
  sales_revenue, cogs, …) to chart codes; `AccountResolver` raises `503`
  (`FINANCE_MAPPING_MISSING` / `FINANCE_ACCOUNT_UNPOSTABLE`) instead of guessing when
  a required account is unmapped, missing, inactive or non-postable.
- **One translation layer, not another engine (§02)**: `PostingRules::build()` turns
  an intent payload into a `JournalPosting` for the `FinanceEngine` to validate and
  record. `FinancialPostingType` has a case ONLY once its rule genuinely exists (the
  `match` has no default — an untaught flow fails loudly).
- **Payment receipt is a liability, not revenue (§05 / §07)**: `PaymentEngine::capturePayment`
  now enqueues a `payment_received` intent → `Dr cash | bank / Cr customer advance
  (2120)`. Confirming a payment never recognises revenue; that boundary is later
  V8.2 work. Exact integer minor units throughout.
- **Pending-posting visibility (§42)**: read-only `GET /admin/finance/posting-jobs`
  (+ `/{job}`) under the `finance` capability, with `FinancialPostingJobPolicy`
  (view/viewAny only) and `FinancialPostingJobResource`. No create/update/delete verb.
- **Additive only**: one new migration; no V8.1 schema or behaviour changed.
- **Explicitly NOT shipped (deferred, honest)**: revenue recognition at the
  transfer-of-control boundary, receivables/payables, COGS & inventory valuation,
  supplier/goods-receipt postings, refund/return accounting, cash/bank/transfer
  registers, tax/FX, opening balances, backfill and reconciliation, BI/report
  endpoints and the frontend finance integration. Backend V8 as a whole is **not**
  complete.
- Verified: `FinanceIntegrationContractTest` (11 tests — payment→Dr bank/Cr advance
  with no revenue line, cash lands in the till, enqueue idempotency, replay never
  double-posts, unmapped/unpostable accounts fail closed & park, uncovered period
  backs off then fails, the sweep resolves a due intent, a **real HTTP cash capture
  flows domain → outbox → balanced entry end to end**, RBAC 403 for
  manager/customer) — server suite **103 passed / 645 assertions**, `pint` clean.
  Documented in `docs/backend/FINANCE_ARCHITECTURE.md` §13.

## 2026-12-17 — Backend V8.2: customer revenue cycle (revenue, COGS, receivables)

Second V8.2 tranche on top of the outbox foundation: the customer-side revenue
cycle now posts for real at the correct accounting boundaries. V8.2 remains
**in progress** — the supplier/cost side and return/refund accounting are not
shipped yet.

- **Revenue recognition at transfer of control (§04/§05)**: `FulfillOrder` calls
  `ReceivableLedger::onFulfilled()` inside the fulfilment transaction — a
  cumulative high-water-mark delta per order, posted as
  `Dr receivable (1110) / Cr sales revenue (4010) + delivery revenue (4020) +
  tax payable (2110)`. Partial fulfilments recognise only the increment;
  delivery revenue is earned only when every line has fully shipped. Revenue is
  never recognised at order creation or payment capture, and replays never
  double-post (monotonic `source_event_id` `order:{id}:revenue:{total}`).
- **Historical-cost COGS (§08)**: issued cost is accumulated from
  `InventoryMovement.unit_cost_minor` during the actual consumption; posted as
  `Dr COGS (5000) / Cr inventory (1210)`. A zero-cost issue never fabricates a
  COGS posting (`FINANCE_COST_MISSING` guards the rule); InventoryEngine remains
  the sole stock writer.
- **Customer receivables + advance settlement (§06/§07)**: new additive
  `customer_receivables` table (per-order recognition/settlement marks,
  `ReceivableStatus: open → partially_settled → settled`). Confirmed payments
  raise `advanced_minor`; one `ReceivableLedger::allocate()` settles the
  outstanding obligation `Dr customer advance (2120) / Cr receivable (1110)`,
  capped at the outstanding amount — over-receipts stay as liability, and no
  allocation posts touch cash again.
- **Three new genuinely-built posting types** (`sale_revenue_recognized`,
  `cost_of_goods_sold_recognized`, `customer_advance_allocated`) with matching
  `PostingRules` arms and en-US labels; still no placeholder enum cases and no
  default rule. No new chart accounts or `account_map` keys were needed.
- **Admin visibility (§33/§42)**: read-only `GET /admin/finance/receivables`
  (+ `/{receivable}`) under the `finance` capability with
  `CustomerReceivablePolicy` (view/viewAny only) and
  `CustomerReceivableResource` (minor-unit marks + derived outstanding/available
  advance). Receivables move only through domain operations — no mutation verb.
- **Domain never breaks**: posting intents are enqueued inside the domain
  transaction; resolution failures park the intent for the sweep and never roll
  back fulfilment or payment capture.
- Verified: `RevenueRecognitionContractTest` (10 tests — boundary recognition
  with exact Dr/Cr lines, partial increment without double posting, delivery
  only at full shipment, zero-cost honesty, advance settlement without new
  cash, allocation cap, unmapped account parks the recognition fail-closed,
  no revenue at order creation, RBAC + read-only visibility) — server suite
  **113 passed / 706 assertions**, `pint` clean. Documented in
  `docs/backend/FINANCE_ARCHITECTURE.md` §14.

## 2026-12-17 — Backend V8.2.3: supplier & procurement accounting (GRNI, invoices, payables, payments, advances, returns)

Third V8.2 tranche: the supplier accounting cycle now posts for real at the correct
operational boundaries, mirroring the customer-side revenue cycle already shipped in
§14. V8.2 as a whole remains **in progress** — customer returns/refunds, treasury,
expenses, FX and reconciliation are still open.

- **Two new chart accounts**: `1120 supplier_advance` (asset, under `1100`) and
  `2020 grni` (liability, under `2000`); `config/lumex.php` account_map grew
  `supplier_advance` and `grni`. Every other posting reuses existing codes.
- **Eight additive tables** (`supplier_grni_balances`, `supplier_invoices`,
  `supplier_invoice_lines`, `supplier_payables`, `supplier_payments`,
  `supplier_payment_allocations`, `supplier_advances`, `supplier_credits`) with
  hard uniqueness guarantees (one GRNI per receipt, one payable per invoice, one
  advance per (supplier, currency), invoice number unique per (supplier, currency))
  so no duplicate liability can be created at the schema level.
- **Five new status enums** (`SupplierInvoiceStatus`, `SupplierPayableStatus`,
  `SupplierPaymentStatus`, `GrniStatus`, `SupplierCreditStatus`) with recognisable
  / postable / eligible guards; eight new Eloquent models with derived helpers
  (`outstandingMinor`, `availableMinor`, `refreshStatus`).
- **Six new genuinely-built posting types** —
  `goods_receipt_recognized`, `supplier_invoice_recognized`,
  `supplier_payment_confirmed`, `supplier_advance_recorded`,
  `supplier_advance_allocated`, `supplier_return_recognized` — each paired with a
  real `PostingRules` arm; `build()` still has no default case, so adding an enum
  entry without a rule fails closed at compile time.
- **GRNI at receipt (§05)**: `PostGoodsReceipt` accumulates
  `qty_accepted × unit_cost_minor` inside the receipt transaction and calls
  `SupplierLedger::onGoodsReceiptPosted()`; posts
  `Dr inventory (1210) / Cr GRNI (2020)`. Zero-cost receipts simply skip.
- **Invoice lifecycle (§07–§10)**:
  `PostSupplierInvoice → Submitted → approve → Approved → recognize → Recognized`
  with 3-way match (quantity and price mismatch recorded in `match_result`);
  recognition posts `Dr GRNI + inventory adjustment = Cr payable (2010)` and
  creates the sole `SupplierPayable` row. `grni_minor + cost_adjustment_minor`
  must equal `total_minor` or the rule throws `FINANCE_UNBALANCED_FACTS`.
- **Payments (§12 / §13)** split cleanly: allocated portion →
  `Dr payable / Cr cash|bank`; unallocated remainder →
  `Dr supplier_advance / Cr cash|bank`. Cash never moves twice.
  `settlementAccountKey(method_code)` chooses the credit side.
- **Advance allocation (§14)** is a settlement, not a new cash event:
  `Dr payable / Cr supplier_advance`, capped by both available advance and
  outstanding payable.
- **Supplier returns (§16)** keep the physical stock movement in
  `IssueSupplierReturn` and add only the financial mirror in
  `SupplierLedger::onReturnIssued()` — `Dr payable / Cr inventory` if the
  receipt is already invoiced, otherwise `Dr GRNI / Cr inventory`.
- **GRNI FIFO offset** walks eligible balances by ascending goods-receipt id,
  locks each and applies up to outstanding — never over-applies, never crosses
  suppliers.
- **Nine new `AuditEvent` cases** and `FinanceEvent` emissions on every
  supplier-mutation action; admin Reverb channel and audit trail see each
  transition.
- **Admin surface (§23)** under the existing `finance` capability: three new
  policies (`SupplierInvoicePolicy`, `SupplierPayablePolicy`,
  `SupplierPaymentPolicy`), three resources, four controllers and 17 routes —
  supplier-invoices (list/show/store/approve/recognize/cancel),
  supplier-payables (list/show), supplier-payments (list/show/store/confirm),
  supplier-grni, supplier-statement/{supplierId},
  supplier-advances/allocate.
- **Localization**: `lang/en/finance.php` grew the six new posting-type keys plus
  five status label groups; `lang/en/procurement.php` grew the six new V8.2.3
  error messages. `hy` / `ru` reuse English fallbacks per V8.2 convention —
  nothing invented.
- Verified: `SupplierAccountingContractTest` (14 tests — GRNI recognition,
  zero-cost honesty, replay safety, invoice offset + price-variance adjustment,
  allocated payment, unallocated advance, mixed payment without double cash,
  advance settlement, over-allocation guard, invoiced vs. uninvoiced return,
  admin visibility + non-finance 403) — server suite
  **127 passed / 797 assertions**, `pint` clean. Documented in
  `docs/backend/FINANCE_ARCHITECTURE.md` §15.

## 2026-12-17 — Backend V8.3.1: treasury essentials (income / expense / internal transfers)

- **Chart of accounts**: no new accounts added. Treasury rules reuse
  `cash` (1010), `bank` (1020), existing operating-expense leaves (6010, 6020),
  other-income (7000) and other-expense (8000). Every FinancialCategory must map
  to a real postable `chart_of_accounts` row — the resolver fails closed with
  `FINANCE_PAYLOAD_INVALID` when the mapping is missing.
- **New tables** (`2026_12_17_004700_create_treasury_and_crm_tables.php`):
  `financial_categories`, `financial_movements`, `financial_transfers`, plus
  the CRM scaffold `customer_notes`, `customer_tags`, `customer_tag_user`,
  `customer_followups`. All additive; no destructive operations.
- **New models**: `FinancialCategory`, `FinancialMovement`, `FinancialTransfer`,
  `CustomerNote`, `CustomerTag`, `CustomerFollowup`.
- **Enum**: `FinancialCategoryKind` (`income` / `expense`).
- **Posting types added** (`FinancialPostingType` +
  `PostingRules::build()` arms):
  - `income_recorded` — Dr settlement / Cr category ledger.
  - `expense_recorded` — Dr category ledger / Cr settlement.
  - `internal_transfer_executed` — Dr destination settlement / Cr source.
- **`TreasuryLedger` service**: sole write path for movements and transfers.
  `recordMovement` / `voidMovement` / `postTransfer` — idempotency by
  `(source_domain, source_event_id)` (`mov:<id>:income|expense|void`,
  `xfer:<id>:posted`); voiding books a compensating entry, never deletes the
  original; pending transfers never post until explicitly confirmed.
- **Admin API surface** (routes under `admin/finance`, gated by
  `can.permission:finance` + `TreasuryPolicy`):
  - `GET/POST admin/finance/treasury/movements`,
    `GET admin/finance/treasury/movements/{id}`,
    `POST admin/finance/treasury/movements/{id}/void`.
  - `GET/POST admin/finance/treasury/transfers`,
    `POST admin/finance/treasury/transfers/{id}/post`,
    `POST admin/finance/treasury/transfers/{id}/cancel`.
  - `GET/POST admin/finance/treasury/categories`,
    `PATCH admin/finance/treasury/categories/{id}` (system categories keep
    their code stable).
- **Customer profile** extended with nullable `segment`, `lifecycle_stage`,
  `manager_id`, `last_contacted_at`; `CustomerProfile::SEGMENTS` /
  `LIFECYCLE_STAGES` constants.
- **Policies**: `TreasuryPolicy` (deny-by-default, `finance` gate),
  `CustomerCrmPolicy` (`customers` gate, author-only edits for notes).
  Registered in `AppServiceProvider::registerPolicies()`.
- **Localization**: `lang/en/finance.php` extended with the 3 new posting
  types. `lang/hy/finance.php` and `lang/ru/finance.php` now carry the full
  `posting_types` block covering **both V8.2.3 supplier cycle** and V8.3
  treasury keys, plus `supplier_invoice_statuses`, `supplier_payable_statuses`,
  `supplier_payment_statuses`, `grni_statuses`, `supplier_credit_statuses`.
  This closes the V8.2.3 hy/ru localization gap explicitly requested by the
  V8 spec §6.
- **Tests**: `TreasuryContractTest` — 8 new tests / 28 new assertions covering
  income Dr-bank / Cr-category, expense Dr-category / Cr-cash, idempotency-key
  replay, void books a compensating entry without deleting, transfer Dr-dest /
  Cr-source, pending transfer never posts, HTTP 201 record over admin gate,
  non-finance 403. **Full server suite: 135 passed / 825 assertions** (up from
  127 / 797).
- **Still open in V8.3**: customer return / refund accounting hooks into
  `ReturnEngine` + `RefundEngine`, `AdminReportController` aggregations,
  CRM HTTP surface (models + migration landed; controllers / policies wired
  but no routes yet), opening balances dedicated surface, reconciliation,
  admin-panel React page re-integration (§5), frontend mock removal (§6) and
  executive dashboard.

Documented in `docs/backend/FINANCE_ARCHITECTURE.md` §16.

## 2026-12-17 — Backend V8.3.2: refund/return accounting, CRM surface, reports

Continues the V8 "final ERP + finance" programme (§2 finance, §3 CRM, §4
reports). Builds only on landed systems — `RefundEngine`, `ReturnEngine`,
`InventoryEngine`, `FinanceEngine`, the posting outbox and RBAC — no engine
was forked or rebuilt.

### Customer refund accounting (§2)

- Two new posting types with real rules in `PostingRules`:
  - `customer_refund_issued` — Dr sales revenue (4010) / delivery revenue (4020)
    / tax payable (2110) / customer advance (2120) → Cr cash (1010) | bank
    (1020). The rule refuses unless the split is non-negative and sums exactly
    to the refund amount, so a refund can never half-post.
  - `customer_return_restocked` — Dr inventory (1210) / Cr COGS (5000) at the
    ORIGINAL issue cost. Zero/unknown cost posts nothing (§08).
- `ReceivableLedger::onRefundExecuted()` derives the reversal from the frozen
  receivable mix: only revenue that was actually recognized is reversed
  (capped by a new `customer_receivables.refunded_minor` high-water mark); the
  un-recognized remainder unwinds the advance liability. Settlement leaf comes
  from the execution method (`manual_cash` → cash, else bank).
- `RefundEngine::executeRefund()` now calls the ledger inside its own
  transaction — approval alone still never moves money (§39), and the source
  event id `refund:{id}:executed` makes replay idempotent.
- New `RestockReturnItems` action + `POST /admin/returns/{return}/restock`:
  the first explicit restock execution path. Moves stock only through
  `InventoryEngine` (`customer_return` movement at the order-item cost
  snapshot, idempotent per disposition row) and enqueues the COGS reversal.
  Resellable dispositions are marked `restocked_at` so they can never restock
  twice.

### Practical CRM (§3)

- `AdminCustomerCrmController` + `/api/v1/admin/crm/*` routes: customer notes
  (create / list / pin / delete, `last_contacted_at` refresh on contact),
  tags (create / list / assign / detach), follow-ups (create / list with
  overdue + status + assignee filters / update / complete / delete) and
  profile classification (segment, lifecycle stage, manager, company/tax id).
- New `customers.manage` capability (manager default) backing
  `CustomerCrmPolicy` — authors edit their own notes, managers edit any.

### Business reporting (§4)

- `AdminReportController` + `/api/v1/admin/finance/reports/*`, every figure
  aggregated from authoritative rows with inclusive `from`/`to` ranges:
  `sales` (daily/monthly), `profit` (revenue, tax, COGS, gross, recorded
  expenses/other income, net operating), `cash-flow` (recorded movements only),
  `customer-debts`, `supplier-debts`, `inventory-value` (weighted-average,
  unverified cost reports 0 rather than a guess), `best-sellers`,
  `product-profitability` (uncosted lines flagged), `customer-stats`.

### Localization (§6)

- `customer_refund_issued` / `customer_return_restocked` added to the en, hy
  and ru `finance.posting_types` bundles (Armenian/Russian written via code
  points and verified by read-back).

### Verification

- `CustomerRefundCrmContractTest` (9 tests): revenue/tax reversal split,
  advance-only reversal when nothing was recognized, cumulative cap so
  over-reversal is impossible, restock Dr/Cr at historical cost + unknown-cost
  skip, note + contact stamp, follow-up overdue/completion lifecycle, RBAC
  denial for customers on CRM and reports, profit and cash-flow report
  aggregates.
- Full server suite: **144 passed / 873 assertions**, pint clean.

### Still open in V8.3

- Cash-register sessions and bank-transaction import/Statement reconciliation
  UI (transfers + movements landed in V8.3.1; registers remain a boundary).
- Opening-balances dedicated surface (the `opening` source domain exists; no
  admin import flow yet).
- Actual delivery-expense capture per shipment (delivery cost is quoted at
  checkout; posting the real carrier bill remains manual via an expense
  movement).
- Admin-panel React re-integration (§5), frontend mock removal (§6) and the
  executive dashboard.

Documented in `docs/backend/FINANCE_ARCHITECTURE.md` §17.

## 2026-12-17 — Frontend V8.3.3: treasury, reporting and CRM admin surfaces

### Transport and money plumbing (§6)

- `services/http/finance.ts`, `services/http/crm.ts` and the
  `financeV83Transport` / `crmTransport` selectors expose the V8.3 surface on the
  `api` facade as `api.financeV83Api` / `api.crmApi`. Backend-native like the V7
  money domain: in demo transport every method rejects with
  `NOT_IMPLEMENTED … requires VITE_API_TRANSPORT=http` instead of reading
  IndexedDB, and in http transport a failure surfaces as an error state. There is
  no silent fall-back to mock money anywhere in this slice.
- `src/lib/minor.ts` is the single place minor units become displayable dram
  (`formatMinor`, `minorToMajor`, `majorToMinor`, `ratioPercent`, `asInt`). The UI
  converts for rendering only and never re-derives a server total; a missing
  figure renders `—`, never an invented `0֏`. Covered by
  `src/lib/__tests__/minor.test.ts` (9 tests).
- New query-key families (`treasury`, `financeReports`, `crmSurface`) with domain
  invalidation (`financeChanged` / `crmChanged`) in `lib/queryKeys.ts`, and hooks
  `useTreasury`, `useFinanceReports`, `useCustomerCrm` that stay disabled outside
  backend transport.

### Admin pages (§5)

- `/admin/finance/treasury` (`TreasuryPage`): movements (filter by direction,
  category, account, status, range; record income/expense; void with a reason),
  transfers (pending → posted / cancelled, from/to accounts, post-immediately),
  settlement accounts with the server's own operational position index and its
  explanatory note, and the income/expense category chart.
- `/admin/finance/reports` (`FinanceReportsPage`): eight tabs over the nine §4
  endpoints — sales (day/month granularity), profit, cash flow, customer debts,
  supplier debts, inventory valuation, products (best-sellers vs margin, uncosted
  lines rendered as `—` with the server's uncosted count) and customer
  statistics. Only the active tab mounts, so a report is fetched when it is
  looked at.
- `/admin/crm/followups` (`FollowUpsPage`): queue with status + overdue filters,
  paging, start/complete/cancel/delete and a create dialog whose customer picker
  reads the server directory (`GET /admin/crm/customers`, debounced) — never the
  IndexedDB customer list, because a follow-up is keyed to `users.id`.
- CRM panels inside `/admin/customers/:id`: notes (kind, pin, delete, author),
  tags (assign from the chart, create-then-assign, detach) and classification
  (segment, lifecycle stage, company, tax id, real order-count LTV). Rendered only
  for a customer backed by a numeric account id.
- Executive dashboard slice (`/admin` home): revenue + margin, net operating,
  cash net, inventory value, receivables, payables, buyers and top customer, all
  read from the current-month report responses, with deep links into treasury,
  reports and the follow-up queue. Renders nothing in demo transport rather than
  demo numbers.
- Router entries, sidebar items (`Landmark` under finance, `BarChart3` under
  customers) and `capabilityForPath` mapping (`crm → customers`).

### Localization

- New `adminV83` namespace with 289 leaf strings in each of the two dictionaries
  (hy, ru), verified by `i18nKeys.test.ts` key-parity plus a script-contamination
  scan.

### Server follow-up

- `GET /api/v1/admin/crm/customers` (customer grant): role-backed customer
  directory for the CRM pickers, so the UI can offer ids that exist server-side.
- `GET /api/v1/admin/crm/customers/{id}/profile` now returns `order_count` and
  `lifetime_value_minor` aggregated from real non-cancelled order rows.

### Verification

- `AdminV83Surfaces.test.tsx` (3 tests): all three pages show the backend-required
  notice with no table and no dram glyph in demo transport; the transports reject
  loudly instead of falling back; the follow-up queue renders from the server
  payload and sources its picker from the directory endpoint.
- `CustomerRefundCrmContractTest` extended (11 tests) with the customer-directory
  role rule and the profile aggregation (cancelled order excluded).
- Client: `tsc --noEmit` clean, **378 tests / 44 files** green,
  `check-guards` clean on 29 rules, production build code-splits the four new
  chunks. Server: **146 passed / 882 assertions**, pint clean.

### Still open in V8.3

- Cash-register sessions, bank-transaction import/reconciliation and an
  opening-balances admin flow (deferred, tracked in §17 of
  `FINANCE_ARCHITECTURE.md`).
- Storefront-side (`client/src/app/*` public) reads remain on the demo transport
  for the CRM-touched list; only the admin slice was migrated in this pass.

## 2026-12-17 — Frontend V8.3.4: payments, refunds and returns on the real backend (§01)

Backend V7 shipped the payment, refund and RMA engines; the admin console still
had screens that read the IndexedDB collections instead of them, and controls
that could only ever fail. This tranche closes that gap — no new domain engine,
no rebuild of an existing one, only the wiring §01 asks for.

### Transport and invalidation

- `services/http/commerce.ts` + `commerceTransport.ts` gained the missing V7
  verbs (`restock` on top of intents, attempts, transactions, reconcile,
  confirm-cash/bank, fail, refund lifecycle and the RMA steps). Every method is
  backend-native: in demo transport it rejects with
  `requires VITE_API_TRANSPORT=http` rather than returning IndexedDB rows, so no
  money screen can fabricate a figure.
- `ordersTransport.rawAdminOrder(id)` is a new additive read of the raw backend
  projection. `normalizeOrder()` rewrites `order.id` to the display number and
  collapses lines to `{productId, name, price, qty}`, which drops the
  `order_items.id` the RMA contract is keyed on and breaks the int-cast
  `?orderId=` list filters (`AdminReturnController`, `AdminPaymentController`).
  Rather than change the shared storefront shape, the screens that address
  server rows read the raw projection.
- New `hooks/admin/useCommerceOps.ts` (`usePaymentMethods`, `usePaymentIntents`,
  `usePaymentIntent`, `usePaymentTransactions`, `useRefunds`, `useRefund`,
  `useRmas`, `useOrderRmas`, `useRma`, `useCreateRma`,
  `useServerReturnEligibility`, `useBackendOrder`, plus one mutation per
  lifecycle verb), all `enabled: isBackend()` against a new `commerceOps`
  query-key family. `returnChanged` now invalidates `commerceOps.all`; it
  previously reached that cache only incidentally through `refundChanged`.
- `lib/permissions.ts` mirrors the server's `payments` and `delivery` grants,
  and `capabilityForPath` maps the new routes, so the sidebar and the routes
  enforce the same thing the policies do.

### Admin pages

- `/admin/payments` (`PaymentsPage`, new): intents with their attempts and
  ledger transactions, filtered by order/status/method; staff cash and bank
  confirmation (the amount must match the attempt exactly), marking an attempt
  failed, and reconciliation of a stuck intent. Reads the server's own state —
  no client-side derivation of `payment_status`.
- `/admin/refunds` (`RefundsPage`, new): the obligation queue, its detail
  projections with per-line allocations, and the create → approve → execute →
  cancel lifecycle, with `executionMethod`
  (`provider` | `manual_cash` | `manual_bank`). Approval never moves money; the
  executed ledger entry is the only proof of settlement. Amounts are typed in
  major units and converted once through `lib/minor.ts`; the create form refuses
  a non-numeric order id, because the server filters and stores it as an int.
- `/admin/returns` and `/admin/returns/:id` (`RmaConsole`, new): the real
  `ReturnEngine` pipeline — authorize with per-line approved quantities, record
  receipt, record inspection, record dispositions, restock, complete, cancel —
  plus the server's eligibility read and reason codes. `ReturnsPage` and
  `ReturnDetailPage` now dispatch on transport at the route boundary, so a
  backend session never initialises the demo console's hooks and the offline
  demo path is unchanged.
- `RmaConsole` also exports `rmaAffordances(status, restockable)`, one pure map
  of which verbs the engine will accept, derived from the guards in
  `ReturnEngine` / `RestockReturnItems` source rather than from the schema's
  state list. It removed three dead-end controls: **Cancel** was offered in
  `received`/`under_inspection` (the engine throws
  `invalid_state_for_cancellation`), **record receipt** was offered in
  `partially_approved` (throws `invalid_state_for_receipt`), and gating the
  action row on "not terminal" had hidden **restock** after completion, which
  the engine does accept (`under_inspection | completed`) — a closed RMA with
  un-restocked resellable rows is a real warehouse correction.
  `refund_pending` was dropped from the filter choices: it is in the schema but
  no server code path writes it, so the choice could only ever return an empty
  table.
- Order detail (`/admin/orders/:id`): the payment block no longer offers
  mark-paid / mark-refunded in backend mode — `adminUpdateOrderPaymentStatus`
  rejects with `501 NOT_IMPLEMENTED` because `payment_status` is derived from
  payment operations — and links to the two consoles with the **numeric** order
  id. The demo `ReturnsSection` (which wrote an IndexedDB collection the engine
  never sees) is replaced by `BackendOrderReturnsPanel`, a server RMA list plus a
  staff filing form. There is no admin create endpoint, so it files through the
  audited account route, which `OrderPolicy::view` grants to staff holding
  `orders`, and prefills the customer's contact details because the endpoint
  otherwise stamps the acting operator's own name and email. `returned` is no
  longer offered as a status choice in backend mode
  (`ordersTransport` refuses it with `TRANSITION_NOT_SUPPORTED`); when that
  empties the picker the screen says the return pipeline owns it.

### Server follow-ups

- `AdminReturnController::inspectionAction` shaped `overallNotes` into the
  `{"summary": …}` projection before handing it to `ReturnEngine`:
  `return_inspections.overall_notes` is a JSON column while the request takes a
  plain string, so the raw value was a TypeError — a 500 on a verb the console
  calls.
- `ReturnRequestResource` now projects `restockedAt` on dispositions, which is
  what `RestockReturnItems` uses to never restock a row twice; without it the
  form could not tell which rows had already moved.
- `RestockReturnItems` docblock corrected to the type it actually returns
  (`restocked` is a float), and the client's restock response type stopped
  claiming `restock_cost_minor` could be null. Because an uncosted order line
  contributes 0 rather than an unknown, the toast now quotes a cost only when
  it is positive instead of presenting `0֏` as a valuation.

### Localization

- New `adminV84` namespace with 234 leaf strings in each of the two dictionaries
  (hy, ru), verified by `i18nKeys.test.ts` key parity.

### Verification

- `AdminV84Surfaces.test.tsx` (10 tests): six pin the `rmaAffordances` map
  against the engine's guards (including the two states where schema and engine
  disagree); four pin the transport contract — V7 reads reject in demo
  transport, the payment-status write rejects with 501 in backend transport, the
  console renders from `commerceV7Api` and never calls the demo list, and the
  demo console still works untouched in demo transport.
- `queryKeys.test.ts` gained the `paymentChanged` / `refundChanged` events (the
  map entries existed; the hand-maintained event list did not) and five
  invalidation contracts.
- `CommerceContractTest` RMA lifecycle now round-trips `overallNotes` and asserts
  a fresh disposition has a null `restockedAt`, locking both server fixes.
- Client: `tsc --noEmit` clean, **388 tests / 45 files** green,
  `check-guards` clean on 29 rules, production build code-splits
  `PaymentsPage`, `RefundsPage` and `RmaConsole`. Server:
  **146 passed / 884 assertions**, pint clean (815 files).

### Still open after V8.3.4

- Restock has no HTTP-level test yet: `RestockReturnItems` resolves a warehouse
  with `firstOrFail()` and the commerce fixture seeds none, so an integration
  test needs a warehouse + sellable product fixture first.
- Provider webhooks are exercised only through the fake/ingress path; no live
  gateway contract test exists.
- Cash-register sessions, bank-statement import/reconciliation and the
  opening-balance import tool remain open (see `FINANCE_ARCHITECTURE.md` §17.9).
- Browser (Playwright) evidence for the three new routes still requires an
  installed Chromium build; it was not run in this environment.

## 2026-12-17 — V9: CMS, media library & communication on the real backend

The existing Workstream-2 CMS, the media library and the communication pack stop
being browser-only. The same client model, keys, lifecycle and fallback chain now sit
on top of a Laravel backend: one public aggregate read serves the whole storefront,
authoring and uploads are capability-gated, and the support inbox / notification
centre are real rows with real delivery. Nothing was rebuilt — the demo path, the
design system and every commerce, finance and CRM surface are untouched, and no V9
primitive falls back to mock data silently.

### Content management (§1)

- Two additive migrations: `content_records` (kind, key, status, window, `data`,
  `version`, `history`) and `media_assets`, plus `ContentKind` (13 kinds — the two
  the demo never had, `heroSlides` and `dailyOffer`, are included) and
  `ContentStatus::isEffective`, an exact mirror of `isPubliclyEffective`: `draft`
  never, `published` unless `unpublishAt` passed, `scheduled` only inside the
  half-open `[publishAt, unpublishAt)`.
- `ContentEngine` is the single write path: capability resolved **per kind** from the
  loaded record (`ContentKind::capability()` mirrors `KIND_CAPABILITY` in
  `client/src/lib/contentRules.ts`), `expectedVersion` → `409 VERSION_CONFLICT`, the
  previous data pushed into `history` (capped at 20), `revert` re-commits a snapshot
  as a new version, and every commit appends an `audit_logs` row through
  `RecordContentAudit` (synchronous, summary only — the payloads stay in `history`).
- `SiteContentAssembler` builds `GET /api/v1/site/content`: `siteInfo, navigation,
  home, banners, heroSlides, dailyOffer, announcement, benefits, cta, faq, consent,
  seo, pages, mediaUrls, nextScheduleChangeAt`. Drafts, out-of-window records,
  unpublished pages and private media are structurally absent, so a scheduled
  campaign cannot leak; the read is cached under one versioned key
  (`SiteContentCache`) that is bumped **after** the transaction commits.
- `ContentCompletenessChecker` ports the dashboard and adds the two codes the
  frontend declared but never emitted: `missing_alt` and `broken_link`.
- `ContentDefaultsSeeder` (over `server/database/seeders/data/`, produced by
  `client/scripts/export-content-seed.mts` and `export-notification-templates.mts`) is
  insert-if-missing: 21 records and 12 media assets on a fresh database, nothing
  overwritten on a re-run.
- **No second promotion system.** `dailyOffer` stores mode (`manual` / `auto` /
  `hidden`), product, fallback product, dedicated artwork, copy and the window — no
  price and no discount. The storefront card resolves money through the V5
  `PricingEngine` / `PromotionEngine` price card, and a banner linked to a promotion
  renders the live percentage instead of hand-written copy.

### Media library (§2)

- `MediaLibrary` writes to Laravel disks: the master upload is kept verbatim and a
  downscaled WebP derivative is written beside it (GD — no new dependency), the
  stored path is generated so a client filename can neither traverse nor collide, and
  `replace` swaps the bytes behind the same uuid so every reference keeps rendering.
- Privacy is carried by the projection: a `private` asset lives on the `private`
  disk, has `url: null` in the JSON, is absent from the public aggregate and leaves
  the app only through the authorized `/admin/media/{uuid}/download` route.
- Organization and safety: folders, alt text in both locales, `GET /{uuid}/usage`
  (which content keys point at it) and a delete refused with `409 MEDIA_IN_USE` while
  anything references it — the row is removed before the bytes, so a crash leaves dead
  bytes on disk rather than a broken storefront image.
- Uploads are real multipart posts (`throttle:sensitive`); the `image` rule inspects
  the file signature, so an executable renamed to `.png` is refused, and a private
  document may additionally be a `pdf`.

### Communication (§3)

- `chat_conversations` / `chat_messages` (uuid-addressed — a numeric id in an inbox
  URL would enumerate every other customer's conversation): an anonymous thread that
  links to a user when they sign in without losing history, an optional `order_id`
  link, per-side unread counters, staff-only `internal_notes`, a status/assignee
  workflow and a server-side per-visitor message budget behind `throttle:chat`.
- Ownership is not a route concern: `ChatEngine` resolves the thread from the
  server-issued HttpOnly `lumex_chat_access` binding cookie (or the session) and
  refuses a transcript belonging to somebody else. `visitorId` is generated with
  `Math.random()` on the client, so it is an identifier, never authorization.
- The order link validates the server's **numeric** order id (`/^\d{1,20}$/`,
  verified to exist, else `422 INVALID_ORDER`); `null` unlinks. The client's
  normalized `Order.id` is the display number, so the picker reads a new raw backend
  list (`ordersTransport.rawAdminListOrders`, cached under its own
  `admin.commerceOps.orderDirectory` key) instead of the storefront projection.
- Notification centre: `in_app_notifications` (the bell, hy/ru titles),
  `notification_preferences` (five event groups × two channels, identity by
  user/email/phone so a guest is resolvable by the contact they typed at checkout),
  `notification_templates` (13 seeded hy/ru keys) and `outbox_messages` — which is
  both the delivery log and the queue.
- **Delivery is recorded, never simulated.** `OutboxMail` goes through the configured
  SMTP transport; a row becomes `sent` only because the transport accepted it, a
  refusing transport retries on a doubling backoff and then parks `failed` carrying
  the provider's own words, SMS without a gateway fails instead of reporting a
  delivery, and a template with no copy is a recorded failure rather than an empty
  mail. `lumex:deliver-outbox` (every five minutes, `withoutOverlapping`) re-dispatches
  only rows whose lease elapsed and never touches a `sent` or `failed` row.
- Realtime: `ContentEvent` → `content.changed`; `ChatEvent` → `chat.message` /
  `chat.read` on `chat:{uuid}` **and** `admin`; `NotificationEvent` →
  `notification.new` on `customer.{id}` / `admin`. All after commit. A guest with no
  server-side session has no authorized channel — those rows stay durable and arrive
  on the next bell fetch, so the broadcast is an optimization, never the record of
  delivery.

### Admin panel (§4)

- Six screens, all backend-wired, no duplicate interface: `/admin/content` (hub —
  every kind with its status, window and completeness), `/admin/content/:kind`
  (editor — rich text, media picker, schedule, publish/unpublish, versions, revert),
  `/admin/content/pages` + `/admin/content/pages/:slug`, `/admin/content/media`
  (library — upload, preview, replace, alt, folder, usage, safe delete),
  `/admin/chats` (inbox, thread, reply, status, assignee, internal note, order link)
  and `/admin/outbox` (ledger, export, resend, template editor).
- The sidebar and router already had these entries; V9 connected them instead of
  adding parallel pages, and none of the six imports `mockApi` or IndexedDB.
- Customer side: `LiveChatWidget`, `FloatingContactWidget`, `NotificationBell` and
  `/admin/notifications` + the account notifications page all route through
  `hooks/useCommunication`.

### Storefront integration (§5)

- `contentTransport` is the only sanctioned read path in backend mode and documents
  the absence of a mock fallback; `asMissing()` maps a `404 NOT_FOUND` to `null`/`[]`
  so demo and server answer identically for an absent record.
- The homepage is block-driven (`groupHomeSections` over `home.blocks`), the hero
  carousel reads `heroSlides`, `HomeBelowFold` renders the enabled sections plus
  `useBanners('home')`, FAQ/legal/contact/static pages read their records, and
  `useMediaUrl` resolves a `mediaId` through the aggregate's `mediaUrls` map. SEO
  defaults, the title template and per-page metadata come from the `seo` record.
- Published content updates live: `content.changed` invalidates the aggregate, the
  content lists/records/versions/completeness, the media registry, the sitemap and the
  audit log; in backend mode the facade does not echo a local event, so one mutation
  produces exactly one invalidation.
- Armenian and Russian both work end to end: the resolver chain is unchanged
  (requested locale → the other locale → seed default → `''`), and a present `hy` with
  an empty `ru` is a warning on the completeness dashboard rather than a blank block.

### Server follow-ups

- `2026_12_17_005000` declared `$t->json('history')->default('[]')`. **MySQL rejects a
  column default on a JSON type** (SQLSTATE 42000 / 1101) while sqlite accepts it, so
  the migration passed the test suite and 500'd the dev database with
  `Table 'lumex.content_records' doesn't exist` → `1101`. The default is gone; the
  column stays NOT NULL because all three writers already pass `[]` and every reader
  uses `?? []`. An intermediate attempt added `protected $attributes = ['history' =>
  []]` to the model, which threw `TypeError: json_decode(): Argument #1 ($json) must
  be of type string, array given` — a raw attribute default bypasses the `array` cast —
  and was reverted, keeping the file identical to the schema that was already applied.
- Comment-only fix: 24 docblock comments wrote `(V9 1)` / `(V9 2)` where the section
  glyph was lost; they now read `(V9 §1)` / `(V9 §2)`.

### Localization

- Nine new `comm.chatsAdmin.*` keys for the order-link surface (link, unlink, toast,
  picker title/description/search/hint/empty) in **both** dictionaries; `i18nKeys.test.ts`
  keeps dictionary parity and usage coverage, so no language renders a partial set.

### Verification

- Server: `ContentContractTest` (10), `ChatContractTest` (9) and
  `NotificationContractTest` (24) — 43 tests / 687 assertions through the real HTTP
  stack, covering the seeder's insert-if-missing, draft/private exclusion, per-kind
  authorization, version conflicts, unsafe payloads and revert, lifecycle and page
  ordering, media upload → replace → usage → safe delete, non-image and capability
  refusal, completeness/preview guards, visitor binding and hijack refusal, auto-reply
  and unread counting, inbox bookkeeping and the order link, the per-visitor budget,
  thread rebinding, per-channel queuing, opt-outs, guest reachability, `sent`-only-on-
  acceptance, retry-then-park, SMS-without-a-gateway, empty-copy failure, bell
  ownership, read-all counting, preference scoping, outbox filtering/export/resend and
  template versioning. Full suite **189 passed / 1571 assertions**, pint clean.
- Client: `v9TransportIsolation.test.ts` (5 — demo mode refuses the order link, media
  folders/private documents/byte replacement and the raw order directory with
  `501 NOT_IMPLEMENTED`, and an upload with no source at all with
  `400 MEDIA_SOURCE_REQUIRED`) and `v9BackendMediaUpload.test.ts` (3 — the backend
  branch refuses a data URL posted as bytes and forwards a real `File`). The transport
  mode is mocked rather than `vi.stubEnv`-ed because `getApiTransport()` reads
  `import.meta.env`. Existing V9 suites: `communication.test.ts`, `content.test.ts`,
  `reverbTransport.test.ts`, `contentRules.test.ts`, `queryKeys.test.ts` — 67 tests
  together.
- Gates: `npx tsc --noEmit` clean, `node scripts/check-guards.mjs` PASS on 29 rules,
  `npx vitest run` **416 passed / 48 files**.
- Live against the dev MySQL database: both V9 migrations applied (additive only),
  `ContentDefaultsSeeder` (21 records, 12 media assets) and
  `NotificationTemplatesSeeder` (13 templates) run, `GET /api/v1/site/content` answers
  200 (90 KB, all 15 keys — 9 home blocks, 5 hero slides, 9 pages, 19 FAQ items in 5
  categories, 12 media URLs, `dailyOffer.enabled=true mode=auto`) and a served media
  file answers `200 image/webp`.

### Still open after V9

- **Product-catalogue images.** The client has no backend product transport (the
  `api` facade spreads the demo catalogue and only categories are overridden), so
  `AdminProductMediaController` uploads and the PDP gallery still read the demo
  catalogue. V9's library is authoritative for content, hero, banner and static-page
  media; wiring product images means migrating the V3 catalogue slice.
- The dev database still has the V8.3 finance/treasury migrations pending — additive
  and out of V9 scope, so they were not run here.
- The seeded banner set is empty (parity with the client demo seed, not a gap);
  operators author banners in `/admin/content/banners`.
- No browser (Playwright) evidence for the six admin routes in this environment, and
  `server/docs/openapi.yaml` still documents only the health endpoints — it was never
  extended by any phase.
- SMS delivery has no gateway configured, so that channel is exercised only by the
  test that proves it fails instead of claiming a delivery.

## 2026-12-18 — V10–V11: Intelligent commerce & full system integration

Goal: connect every remaining frontend surface to the authoritative Laravel backend
and retire the demo catalogue in HTTP mode — one operational LUMEX, no rebuild.

### Catalogue transport (the last V9 gap, now closed)

- `client/src/services/http/catalog.ts` + `catalogTransport.ts` map backend product,
  category, brand, media and availability payloads to the client `Product` shape. In
  `VITE_API_TRANSPORT=http` the `apiClient` facade reads and writes the server only —
  **no IndexedDB business authority, no fabricated products/stock/orders/payments, no
  silent mock fallback**. Local UI preferences and legitimate client state are kept.
- Storefront: products, detail, by-ids, related/complementary, brands, search, sitemap
  and best-sellers all served from real Laravel data (hy/ru). Popularity and sales
  history derive only from real orders — never invented.
- Admin: product CRUD, media upload, bulk ops and CSV import/export wired to the backend.

### Launch-chain integration fixes (found by live E2E, dev MySQL)

- **Schema drift**: additive idempotent migration
  `2026_12_18_008000_add_currency_to_inventory_movements.php` restores the
  `inventory_movements.currency` column the model/migration declared but the live DB
  lacked — stock adjustments were 500-ing.
- **Publish gate satisfiable**: `CatalogStructureSeeder` now seeds real `select`
  `attribute_options` (mounting_type, material, …) so required category attributes can
  be filled without fabricating specs; product publish then succeeds.
- **Order confirm 500**: added `OrderInventoryAllocation::warehouse()` relation that
  `AdminOrderController` eager-loads.
- **Staff payment recording**: new `POST /admin/payments/intents` (`{orderId,
  methodCode?}`) + client `adminCreatePaymentIntent()` so cash/bank can be recorded on a
  guest order without a customer-initiated intent.
- **Slug preservation**: partial product updates no longer silently regenerate the slug.
  `ProductRequest.slug` made `sometimes|nullable`; `UpsertProduct` preserves the existing
  slug when the key is absent and only regenerates on explicit null. Root cause of the
  storefront 404 during attribute-only PATCH.

### Local activation

- `client/.env` → `VITE_API_TRANSPORT=http` with backend + Reverb URLs; pending V8.3
  finance/treasury migrations applied additively (data preserved, no reset/reseed).

### Verification

- Live launch chain `server/.run/e2e.sh`: **23/23 PASS** — admin creates product, uploads
  image, receives stock, publishes, storefront serves it, guest orders, admin confirms,
  records cash payment, ships, fulfils, and financial reports show real revenue.
- Server: `pint --test` **900 files PASS**, `phpunit` **195 tests / 1613 assertions OK**.
- Client: `tsc --noEmit` clean, `check-guards.mjs` **29 rules PASS**, `vitest run`
  **416 tests / 48 files PASS**.

### Genuine launch blockers / still open

- No production payment gateway, SMS gateway or email provider credentials are
  configured; those integrations stay explicitly disabled (cash/bank are staff-recorded,
  not simulated).
- No browser (Playwright) rendered-control evidence for the admin routes in this
  environment.
- `server/docs/openapi.yaml` still documents only the health endpoints (never extended
  by any phase).

## 2026-12-18 — V12: Production readiness & launch package

Goal: make the completed V0–V11 platform installable on a production server once the
domain, server access and provider credentials are supplied. No rebuild, no new business
functionality, no actual deployment performed.

### Production infrastructure (new, containerized)

- `compose.prod.yaml` — full production stack kept separate from the dev `compose.yaml`:
  **nginx** edge, **app** (php-fpm Laravel), **reverb**, **queue** worker, **scheduler**,
  **mysql 8.4**, **redis 7.4**. Only nginx publishes ports (80/443); MySQL/Redis stay on
  the internal network. Named volumes (`lumex_mysql_data`, `lumex_redis_data`,
  `lumex_media_public`, `lumex_storage`, `lumex_bootstrap_cache`) persist data + media.
- `deploy/docker/Dockerfile.php` (PHP 8.5-FPM, `--no-dev`, opcache, pdo_mysql/redis/bcmath/
  gd/intl/zip), `Dockerfile.client` (multi-stage `vite build` → nginx), `entrypoint.sh`
  (waits for DB/Redis, `storage:link`, **additive** `migrate --force`, caches), `php.ini`.
- `deploy/nginx/lumex.conf` — HTTPS + HSTS, security headers + CSP, SPA history fallback,
  FastCGI → php-fpm for `/api` `/sanctum` `/up`, Reverb WebSocket proxy at `/app`, public
  `/storage` only (private disk never mapped). `client_max_body_size` matches the 16 MiB cap.
- `.dockerignore` (root) keeps secrets, `node_modules`, `vendor`, `.run`, dumps out of images.

### Security

- `deploy/server.prod.env.example` — `APP_ENV=production`, `APP_DEBUG=false`, secure
  HttpOnly/Secure/encrypted session cookies pinned to the domain, strict CORS allowlist,
  `TRUSTED_PROXIES=nginx`, structured+redacted logging at `warning`, `LUMEX_BOOTSTRAP_ADMIN=false`.
- The existing engine-level CSRF double-submit, Sanctum stateful auth, RBAC and rate
  limiting are unchanged; production only hardens transport/config. Existing app
  `SecurityHeaders` middleware + `ApiExceptionRenderer` (no trace leakage) are reused.

### Data protection & reliability

- `deploy/scripts/backup.sh` — `mysqldump --single-transaction` (gz) + media/private volume
  archives into git-ignored `backups/`, with day-based retention; read-only, never touches
  volumes. `deploy/scripts/restore.sh` — gated, destructive rollback. `deploy/scripts/deploy.sh`
  takes a pre-deploy backup before an additive migration (rollback point).
- `deploy/scripts/prod.sh` + new `make prod-*` targets (deploy/status/logs/stop/backup/
  restore/shell/artisan). Reuse the existing sudo-aware Docker detection.
- Automatic restart (`restart: unless-stopped`), queue `--max-time` cycling, `failed_jobs`
  table + `queue:retry`, `schedule:work` service, health/readiness via the existing
  `/up` + `/api/v1/health/{live,ready}`, `deploy/logrotate/lumex.conf`.

### Commercial launch readiness

- Production always builds the SPA with `VITE_API_TRANSPORT=http` + `VITE_AUTH_MODE=backend`
  (no silent mock fallback). Payment/SMS/email providers ship **explicitly disabled** with
  empty credential placeholders; cash and bank-transfer workflows remain operational.

### Verification

- `docker compose ... config` validates `compose.prod.yaml`; `bash -n` clean on all deploy
  scripts. Dev stack (`make dev`/`compose.yaml`), V0–V11 functionality and unrelated local
  changes are untouched. No secrets committed (`.gitignore` covers `deploy/server.prod.env`,
  `deploy/.env.prod`, `*.pem`, `*.key`, `backups/`).

### Genuine launch blockers

- TLS certificate + real domain are placeholders (`example.invalid`, empty `deploy/tls/`).
- No external provider accounts (payments/SMS/email) — intentionally disabled until supplied.
- Off-site backup destination, error tracker/APM and centralised log aggregation are not
  provisioned (local structured logs + rotation only).

## 2026-12-19 — Auth flow fix: reset & verification email links

### The mismatch

- `ResetPasswordNotification` / `VerifyEmailNotification` linked to
  `/account/reset-password` and `/account/verify-email`. Neither route exists in
  `client/src/router.tsx`, and `/account` is wrapped in `RequireAuth`, so an
  opened email link fell through to the catch-all `*` route and rendered the 404
  page — a signed-out customer could never finish a password reset.

### Fix

- Notifications now link to the public routes `/reset-password` and
  `/verify-email`, declared next to `forgot-password` (outside the guarded
  `/account` tree) and rendered by two new lazy pages
  `client/src/app/public/ResetPasswordPage.tsx` / `VerifyEmailPage.tsx`.
- The one-time token travels in the URL **fragment** (`#token=…`) — browsers
  never send a fragment to the server, so it cannot land in nginx/Laravel
  access logs, and it survives a browser refresh instead of being stripped.
  `lib/authEmailToken.ts` reads the fragment and keeps `?token=` as a fallback
  for links already sitting in inboxes. `robots.txt` disallows both routes and
  both pages render with `noindex,nofollow`.
- Wiring reuses the existing layers (no new auth system): `http/auth.ts` →
  `authApi.ts` → `apiClient.ts` → `useResetPassword` / `useVerifyEmail` /
  `useResendVerification`. `resetPasswordSchema` mirrors the server contract
  (48-char token, min 10 + mixed case + digit).
- Token states: expired / malformed / already-used all arrive as
  `TOKEN_INVALID` → invalid-link state with a "request a new link" CTA; policy
  `422` and throttle `429` surface the server's localized message. Successful
  reset clears the local identity (the server revokes every Sanctum session) and
  hands off to `/login?reset=1`, which shows a localized success banner.
- The verification page consumes the token once per distinct token and offers
  `POST /auth/email/resend` (enumeration-safe) when the link is missing or dead.
- hy/ru copy added for both flows (`auth.reset.*`, `auth.verify.*`,
  `auth.resetBanner`) — the i18n parity gate passes.

### Verification

- New `server/tests/Feature/AuthEmailLinkContractTest.php` asserts both link
  paths + fragment form and that the React router declares those routes;
  `client/src/lib/__tests__/authEmailToken.test.ts` covers token parsing.
- Server: 199 tests / 1624 assertions. Client: 49 files / 422 tests,
  `tsc --noEmit` and `check-guards` clean.
- Live dev stack (Mailpit + queue worker): register → forgot → emailed
  `/reset-password#token=…` → refresh keeps the form → weak password blocked
  client-side → reset 200 (hy copy) → replay/garbage 400 `TOKEN_INVALID` →
  short token 429 via `throttle:password` → old password 401, new password 200 →
  resend 202 → `/verify-email#token=…` consumed → replay refused. No token value
  appears in any `server/storage/logs` or `.run/logs` file.

## 2026-12-19 — Real-backend migration & repository cleanup

The client became **HTTP-only**: the mock API layer, the IndexedDB business
database (`db.ts`, seeds, `retailBackup.ts`), the demo realtime engine and the
dev WebSocket relay were deleted, along with every transport/auth mode
selector (`VITE_API_TRANSPORT`, `VITE_AUTH_MODE`, `VITE_WS_URL`,
`VITE_REALTIME_TRANSPORT`, `VITE_MOCK_ERRORS`). Reverb is the only cross-device
realtime transport; `BroadcastChannel` remains only as a same-browser fallback.

- **Facade gaps closed on the server**: reviews, callbacks, newsletter,
  back-in-stock, public settings, global search, account deletion, customer
  directory/overview/store/update/pricing-group, manual-order quote + place,
  and the finance profitability report (`FinanceReportService` over real MySQL).
- **Client rewired**: every remaining facade method round-trips Laravel; the
  payment simulator page/route/facade method was removed (the Idram provider is
  unconfigured — `purchase.demoLabel` copy stays as an accurate disclosure);
  `adminExportDatabase`/`adminImportDatabase` dropped (IndexedDB snapshots).
- **Tests rebased**: the mock-mode suites now mock the `apiClient` facade with
  fixtures — 38 files / 343 tests green without `fake-indexeddb`.
- **Cleanup**: 14 stale QA scripts, `devtools/dev-relay.mjs`, and deps
  `idb`, `socket.io-client`, `react-is`, `ws`, `@types/ws`, `fake-indexeddb`,
  `tsx` removed; guards pruned to 28 rules; living docs (README, REALTIME,
  API_CONTRACT, CONTENT, backend contract map/roadmap/identity) rewritten to
  the HTTP-only reality.
- **Live smoke fixes**: `GET /api/v1/auth/me` no longer 500s for non-JSON
  clients (guest redirect now answers the 401 contract); the normalized orphan
  `store_settings.id` is repaired to AUTO_INCREMENT via an additive migration
  (`2026_12_19_020000`) — no data touched.
- **Gates**: client `tsc` clean, vitest 343/343, guards 28 rules; server pint
  937 files, phpunit 246 tests / 2078 assertions; live smoke 200/401 as
  expected on health, catalog, categories, brands, site content, settings,
  auth.

## 2026-12-19 — Reverb CORS fix: private-channel authorization

The browser blocked every Reverb private-channel subscribe because the
`OPTIONS /broadcasting/auth` preflight (localhost:3000 → localhost:8000)
answered without `Access-Control-Allow-Origin`.

- **Root cause**: `config/cors.php` `paths` covered `api/*` and
  `sanctum/csrf-cookie` only, so `HandleCors` skipped the broadcasting
  route. `broadcasting/*` is now in the allowlist; origins stay the
  explicit `CORS_ALLOWED_ORIGINS` list (no wildcards) with
  `supports_credentials: true`, preserving the Sanctum session-cookie +
  `X-CSRF-TOKEN` round-trip.
- **Production**: `deploy/nginx/lumex.conf` gained a `location ^~
  /broadcasting/` FastCGI block — without it the request fell through to
  the SPA fallback and answered `index.html`.
- **Obsolete config removed**: the dead `VITE_REALTIME_URL` fallback is
  gone from `RealtimeClient.ts`, `client/.env` and `.env.example`; Reverb
  is the only realtime transport.
- **Regression coverage**: `BroadcastingAuthContractTest` (4 tests) pins
  the contract — staff/admin channel authorize, customer topic authorizes
  own-but-not-other, guests are denied (403), and the credentialed
  preflight carries the SPA origin. The suite switches the test app to the
  real `reverb` connection (local HMAC signing, no socket) because the
  null/log broadcasters have an empty `auth()`.
- **Gates**: server phpunit 250 tests / 2089 assertions, pint clean;
  client tsc clean, vitest green, guards 28 rules; live preflight verified
  204 with credentialed CORS headers, guest POST denied 403.

## 2026-12-22 — Safe project cleanup: unused artifacts removed

Repository-wide cleanup after the 2026-12-21 stabilization audit. Every removal
below was reference-checked (source imports, dynamic imports, route table,
Laravel discovery, scheduled commands, queue jobs, deploy scripts) before
deletion; nothing was removed on appearance alone.

- **Dead admin pages removed**: `DiscountsPage.tsx` and `PromoRulesPage.tsx`.
  Both routes had already become `<Navigate>` redirects to the central
  promotions page and no module imported either component. The redirects are
  unchanged and were re-verified live in the browser.
- **Stale duplicate removed**: `docs/ledgers/SYNC_MATRIX.md` — an older snapshot
  that still described delivery facets (`deliverySpeed`, `pickupToday`,
  `onOrder`, `freeShipping`) the catalog no longer has. `docs/SYNC_MATRIX.md`
  is the live matrix; `docs/README.md` updated accordingly.
- **Runtime artifacts cleared** (all gitignored): the 271 MB
  `server/storage/logs/laravel.log` was truncated in place — the running app
  holds the handle open, so unlinking the inode would not have reclaimed the
  space — plus the stale `server/.run/serve.log`, four `server/.run/tmp_*`
  debug scripts, the audit harness's 20 `.cookies-*` session caches (the
  harness re-authenticates on every run), the Python `__pycache__` directories
  and the 15 MB `client/dist` build output.
- **`.gitignore`**: added `__pycache__/`, `*.py[cod]`, `.pytest_cache/` so the
  audit harness's Python bytecode stops accumulating as untracked noise.
- **Retained deliberately**: `server/.run/e2e.sh` and `server/.run/audit/`
  (live regression harness), the other `docs/ledgers/*` and `docs/progress/*`
  (historical records), `server/bootstrap/cache/*.php` (working package
  discovery cache), `client/.evidence/` (browser evidence cited by
  `docs/FUNCTIONAL_ACCEPTANCE.md`), the documented operator commands
  `lumex:telegram-alert` / `lumex:telegram-webhook` (`docs/TELEGRAM.md`), and
  `client/src/components/delivery/ProductDeliveryBlock.tsx` (see the cleanup
  report for the open question around `npm run test:e2e:delivery`).
- **No dependency removed**: a per-dependency reference scan of
  `client/package.json` found every declared package in use; `@types/*` and
  `typescript` resolve implicitly and `shadcn` loads through
  `@import "shadcn/tailwind.css"`.
- **Gates after cleanup**: `tsc --noEmit` clean, `check-guards` 28 rules PASS,
  vitest 485/485 across 42 files, phpunit 347 tests / 3338 assertions, live
  stack healthy (`:3000` 200, catalog 200) and audit stage s1 24/24 PASS.

## 2026-12-22 — Final cleanup polish: bounded dev log rotation, obsolete delivery artifacts

Follow-up to the safe-project cleanup. Three scoped items, each verified
against the running stack; no business logic, migration or documentation
deliverable was touched.

- **Bounded daily development log rotation (7-day retention)** — `server/.env`
  and `server/.env.example` switch the dev stack from the unbounded `single`
  channel to the built-in `daily` channel (`LOG_STACK=daily`,
  `LOG_DAILY_DAYS=7`). Monolog's `RotatingFileHandler` then writes
  `laravel-YYYY-MM-DD.log` and prunes beyond 7 files. `LOG_LEVEL` stays at
  `debug`, so error and security records are still written and retained inside
  the window. Verified live: a dated file was created on the next request and
  the old single `laravel.log` stopped growing; `config('logging.channels.*')`
  resolves to `stack → daily`, `days=7`, `level=debug`. Resident `queue` /
  `reverb` workers adopt the rotation on their next restart (jobs persist, so a
  restart is safe whenever convenient); the web tier picks it up per request.
- **Obsolete delivery artifacts removed** — `ProductDeliveryBlock.tsx` had zero
  importers (the product page renders delivery inline through
  `useProductDeliveryEstimate` / `useDeliveryRangeLabel`, untouched), and
  `run-delivery-e2e.mjs` was outdated twice over: it drove the removed
  component plus a `pdp-delivery-panel` trigger that exists in no source file,
  and it read the deleted IndexedDB mock layer with demo credentials, so it
  cannot run against the real HTTP backend. Both plus the `test:e2e:delivery`
  npm script were removed. Working delivery (PDP estimate, catalog chips, cart /
  checkout promised dates, `lib/delivery`, `useDelivery`) is unchanged.
- **`client/metadata.json` removed** — an AI-scaffold descriptor
  (`requestFramePermissions`) with no reference anywhere in the repo, not served
  from `public/` and not read by Vite.
- **Audit credentials / session cookies** remain excluded from version control:
  they live under `server/.run/` (ignored by the root `.run/` rule) and no
  credential-bearing file is tracked.
- **Gates after the change**: `tsc --noEmit` clean, `check-guards` 28 rules PASS,
  vitest 485/485 across 42 files, live catalog 200 and the rotation probe
  confirmed. (The other Playwright scripts — `run-e2e.mjs`, `run-sync-e2e.mjs`,
  `test-responsive.mjs`, `verify-ux.mjs` — are similarly mock-era but were left
  untouched as out of scope.)
