# LUMEX Design System v6.0 — Premium Industrial Luxury

## Status and scope
This document supersedes the v5 visual contracts. Source implementation covers the shared foundation, storefront, customer purchase surfaces, administration and CMS editors. Overall delivery remains **PARTIAL**: SKU-specific photography and representative rendered verification are outstanding. Historical workstream passes in `PROGRESS.md` and `FINAL_QA_LEDGER.md` are not evidence for this new visual tree.

## 1. Art direction
- Deep emerald identity, warm neutral backgrounds, restrained champagne details and graphite campaign/footer surfaces.
- Product-first photography, editorial hierarchy, architectural geometry and controlled negative space.
- Flat content sections and separators replace unnecessary nested cards and decorative icon containers. Operational tables remain light and efficient.
- Champagne is an accent for premium labels and thin rules, not body text on white or the primary purchase button.
- Never fabricate product photography, pricing, discounts, inventory, delivery promises or campaign content.

## 2. Semantic palette
Raw colors live in `src/index.css`. Its Tailwind v4 `@theme inline` registration and `tailwind.config.ts` expose the same tokens. `index.html` mirrors the page background and foreground before hydration and uses brand-900 for the theme color.

| Brand token | Hex | Typical use |
| --- | --- | --- |
| brand-950 | #032C23 | Deep campaign accent |
| brand-900 | #043D30 | Primary hover, brand identity |
| brand-800 | #05503D | Primary purchase actions, selected controls |
| brand-700 | #075C46 | Compatible emphasis |
| brand-600 | #087557 | Focus and semantic success |
| brand-500 | #15916C | Decorative emphasis |
| brand-400 | #40AA86 | Charts and decorative accents |
| brand-300 | #7AC7AB | Interactive borders |
| brand-200 | #AFE0CE | Tinted borders |
| brand-100 | #D4EDE3 | Selection tint |
| brand-50 | #EAF5EF | Subtle brand surface |

| Champagne token | Hex |
| --- | --- |
| champagne-700 | #806038 |
| champagne-600 | #9C7948 |
| champagne-500 | #C6A875 |
| champagne-400 | #D7BE92 |
| champagne-300 | #E5D3B4 |
| champagne-100 | #F5EDDF |
| champagne-50 | #FBF7F0 |

| Semantic token | Hex / alias | Use |
| --- | --- | --- |
| page / bg-page | #F8F8F5 | Page canvas |
| surface | #FFFFFF | Main surfaces |
| surface-soft / surface-muted | #F3F5F2 | Table headers and quiet surfaces |
| surface-sage | #EAF2EE | Selected operational states |
| surface-warm | #F5F2EC | Photo regions and order summaries |
| surface-dark | #101614 | Graphite footer and campaign base |
| surface-dark-elevated | #19221E | Elevated dark surface |
| ink / ink-primary | #151D19 | Body and headings |
| ink-secondary | #46544C | Supporting copy |
| ink-muted / ink-subtle | #606D65 | Metadata |
| ink-inverse | #FFFFFF | Dark-surface foreground |
| ink-inverse-secondary | #D8E1DC | Dark-surface supporting copy |
| border-subtle | #E7EBE6 | Quiet separation |
| border-default | #DDE4DE | Surface separation |
| border-strong | #BDC9C0 | Control boundaries |
| border-focus | brand-600 | Focus indication |
| status-success / success-soft | #087557 / #E8F5EE | Success |
| status-warning / warning-soft | #986111 / #FFF5E2 | Warning |
| status-danger / danger-soft | #B42332 / #FDEDEF | Error and destructive state |
| status-info / info-soft | #245CA6 / #EDF4FF | Information |
| lumex-error-on-dark | #F2A6A6 | Error copy on dark surfaces |

Compatibility: `emerald-*` aliases the corresponding brand step; `obsidian-900/800` alias the dark surfaces; existing `lumex-*`, Base UI and chart slots remain registered. Aliases preserve callers, not old v5 colors. Do not introduce raw color literals in components.

### Contrast evidence and limits
The following opaque pairs were calculated using WCAG relative luminance during this implementation:

| Foreground / background | Ratio |
| --- | --- |
| white / brand-800 | 9.45:1 |
| white / brand-900 | 12.24:1 |
| ink-primary / page | 16.16:1 |
| ink-secondary / white | 7.98:1 |
| ink-muted / surface-warm | 4.85:1 |
| success / success-soft | 5.07:1 |
| warning / warning-soft | 4.79:1 |
| danger / danger-soft | 5.74:1 |
| info / info-soft | 6.01:1 |
| inverse-secondary / surface-dark | 13.71:1 |
| champagne-300 / surface-dark | 12.48:1 |

These calculations are not a rendered WCAG audit. Opacity, photography, CMS overlay strength, focus boundaries and inactive/conditional states require separate inspection. Do not assume an `/opacity` text modifier preserves these ratios.

### Brand surfaces outside the application
`src/components/brand/BrandMark.tsx` owns the mark geometry (`MARK`: 64 viewBox, plate radius 14/64, star radius 22/64, cubic control 0.6096) and is the only in-app renderer — `BrandTile` for the plate plus star, `BrandStar` for loading and editorial accents. `Logo`, `Spark` and `SparkSpinner` consume it, so the header badge, page loader and section accents are the same drawing as the generated files.

`scripts/generate-brand-assets.mjs` (`npm run assets:brand`) renders `public/favicon.svg`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png` and the 1200×630 `public/og-image.png` from the tokens above plus `brand.name` / `brand.tagline` in `src/lib/i18n.ts`. The identity tile is a `brand-800` plate (radius 14/64) holding a `champagne-300` four-point star (radius 22/64, astroid arc) — the same pair as the in-app `Logo` badge. `scripts/generate-social-templates.mjs` (`npm run assets:social`) writes the editable 1:1, 4:5 and 9:16 vector templates plus a usage README to `docs/brand/social/`, using the same geometry, tokens and approved copy; the campaign copy slot is intentionally empty. `site.webmanifest` uses `brand-900` for `theme_color` and `bg-page` for `background_color`; `index.html` repeats both values for the pre-hydration paint and points `og:image` at the generated card. `check:guards` validates all three surfaces against `src/index.css`, so a color change is made in the token and regenerated, never edited inside an asset.

Correction record: the previous `favicon.svg` used `#6BAF6B` on `#1F1F1D`, and the manifest used `#6BAF6B` / `#FAFAF8`. None of those were registered tokens. They now resolve to `brand-800` / `champagne-300` and `brand-900` / `bg-page`, the `Logo` fallback star uses `champagne-300` in both variants so the badge and the tile are the same mark, and the manifest description no longer positions LUMEX as a tool-only store.

## 3. Typography
Manrope is the primary UI face, Noto Sans Armenian supplies Armenian glyphs, and JetBrains Mono is reserved for technical identifiers. Existing font loading and metric-adjusted fallbacks are retained; this pass adds no font dependency or request.

| Utility | Fluid range / size | Line height | Weight |
| --- | --- | --- | --- |
| text-display / text-display-xl | 34–64px | 1.12 | 800 |
| text-hero | 30–54px | 1.18 | 800 |
| text-h1 | 26–40px | 1.22 | 700 |
| text-section | 22–34px | 1.25 | 700 |
| text-h2 | 24–34px | 1.25 | 700 |
| text-h3 | 20–24px | 1.3 | 600 |
| text-h4 | 18px | 1.35 | 700 |
| text-product | 15–17px | 1.45 | 600 |
| text-lead | 17px | 1.6 | 400 |
| text-body | 15px | 1.6 | 400 |
| text-small | 14px | 1.5 | 500 |
| text-caption | 13px | 1.45 | 500 |
| text-micro | 11px | 1.35 | inherited / caller |
| text-overline / text-eyebrow | 12px | 1.4 | 600 |
| text-price | 18–24px | 1.25 | 800 |
| text-price-lg | 22–26px | 1.25 | 800 |
| text-price-detail | 26–38px | 1.25 | 800 |
| text-metric | 24–34px | 1.2 | 800 |

Use tabular numerals for prices and financial data. Editable inputs retain a 16px floor through shared fields and customer/admin/coarse-pointer rules. Armenian heading tracking is normal; major headings have a 1.22 line height. Language overrides match the element's effective `:lang(hy)`, so a Russian example inside an Armenian page does not inherit the Armenian-specific override. Do not truncate essential purchase labels; let localized CTAs wrap.

The ramp is closed. Tailwind's default sizes (`text-xs`, `text-sm`, `text-lg`, `text-xl`, `text-2xl`…) and arbitrary sizes such as `text-[13px]` bypass the fluid scale and are rejected by `check:guards` (`off-scale-type`). `text-base` remains the single allowed Tailwind size: it is the 16px mobile control floor that prevents iOS from zooming a focused field. `/dev/styleguide` renders the whole ramp, including a real `Money` price row, as the visual reference.

## 4. Geometry, layout and depth
- `.lumex-container`: centered, 1440px maximum, `clamp(16px, 3vw, 48px)` side padding; 12px below 360px. Administration allows 1600px. Existing support-dock gutter calculation uses the same storefront maximum.
- Existing section rhythm remains approximately 32px mobile, 40px tablet and 56px desktop. Avoid compounded parent/child padding.
- Breakpoints: base 0–479px, sm 480px, md 768px, lg 1024px, xl 1280px, 2xl 1536px. Target support is 320–2560px; that range has not been revalidated for v6.
- Controls: at least 44px on coarse pointers; safe-area padding, `100dvh` sheets, keyboard suppression, fixed-layer coordination and intentional table scrolling remain in place.

| Radius | Value |
| --- | --- |
| rounded-checkbox | 6px |
| rounded-small | 8px |
| rounded-control | 10px |
| rounded-card | 16px |
| rounded-category | 20px |
| rounded-dialog / rounded-hero | 24px |
| rounded-full | Semantic pills / circular actions only |

| Depth | CSS shadow / purpose |
| --- | --- |
| shadow-0 | none; flat sections and metrics |
| shadow-1 | `0 2px 4px -2px rgba(21,29,25,.06)`; resting separation |
| shadow-2 | `0 6px 18px -8px rgba(21,29,25,.12)`; interactive/featured surfaces |
| shadow-3 | `0 14px 32px -12px rgba(21,29,25,.16)`; hovered cards |
| shadow-4 | `0 20px 48px -12px rgba(21,29,25,.18)`; menus/popovers |
| shadow-5 | `0 32px 80px -16px rgba(21,29,25,.22)`; dialogs/drawers |

`shadow-edge` remains available for sticky table columns. Compatible shadow/radius aliases remain registered. `src/lib/utils.ts` registers custom font sizes, `radius` names and shadows with tailwind-merge; register additions there as well as in the theme. The design guard allowlists include approved v6 geometry and depth, not unrestricted arbitrary styling.

## 5. Shared components and administration
- Buttons: default deep emerald, obsidian, secondary, outline, ghost and destructive; xs/sm/md/lg and icon sizes; loading, disabled, keyboard focus and reduced-motion states.
- Inputs, textarea and select use architectural control geometry, neutral surfaces and semantic validation. Checkbox, radio and switch use deep-brand selection.
- Cards, badges, status pills, tabs, tables, dialogs, sheets, tooltips, dropdowns, skeletons, empty states, breadcrumbs, pagination, steppers and prices consume the same tokens. Shared primitives own their defaults; avoid copying their implementation into pages.
- The administration shell is light, with a sage active navigation row and a left brand rule. Metrics are flat, use unboxed Lucide icons, tabular values and a 152px minimum matching the dashboard loading floor. Long content can still grow; CLS is unmeasured.
- DataTable retains compact/comfortable density, mobile cards, sorting, selection, virtualization and sticky-column edge shadows. Operational tables do not receive decorative photography.
- Customer pages use clearer headings, warm transaction summaries, flatter item rows and solid sticky action bars. Existing financial logic, validation and demo-payment messaging remain.
- `/dev/styleguide` is the internal brand and component showcase. Identity: the vector `BrandTile`, the generated app icon, wordmark variants on light and dark surfaces, a clear-space specimen and brand voice copy. Foundations: brand and champagne ramps, surfaces and ink samples, semantic status pairs, the full type ramp (with a real `Money` row), radius and depth specimens, and the motion durations with the easing curve — palette hexes resolve from CSS variables at runtime, so the page cannot drift from `src/index.css`. Components: all button and badge visual variants, form validation/disabled examples, default/line tabs, DataTable, all four sheet directions, dialog, tooltip, dropdown, toast and commerce examples. It is a manual inspection surface, not a claim that every state has been runtime tested.

## 6. Storefront and campaigns
### Header and footer
The solid desktop header is 80px, compacting to 68px; mobile retains 60/56px and landscape suppression. Branding, flexible search, catalog, notifications, language, account and cart remain. The footer uses graphite, inverse supporting copy and a thin champagne rule without a rounded outer top. CMS contact/legal/navigation data and current-year substitution are preserved.

### Homepage and hero
- Desktop composition: 9/12 campaign and 3/12 offer, with a 24px gap (20px below lg). No eligible offer means a full-width campaign.
- Full-bleed photography, 24px geometry, shared 700ms transitions and horizontal progress indicators.
- Adaptive content has a 380px mobile / 460px desktop minimum. Grid-stacked slide content reserves the tallest copy, avoiding per-slide height jumps. Long translations, CMS copy or offer content can exceed the 420–480px desktop target; actual panel heights remain unmeasured.
- CMS artwork, mobile images, localized text, image-only mode, alignment, focal position, intensity, URLs, ordering, enable flags and schedules remain authoritative.
- A directional neutral/white scrim follows text alignment and uses configured intensity without an added opacity boost. Image-only slides have no copy scrim. Administrators must inspect legibility against actual artwork.
- Only the active/visited slides mount images. The first slide is priority-loaded; responsive bundled variants and reserved dimensions remain. Default autoplay is 6000ms, with pause on hover/focus/hidden document/manual pause and disabled autoplay under reduced motion. Keyboard and swipe controls remain.
- The editor reuses the adaptive carousel without old fixed-height overrides. Its narrow preview selects mobile artwork; it is not a substitute for a real device viewport test.
- Homepage categories combine featured and compact photography, regular 4:3 and featured 2:1 desktop regions. CMS ordering/visibility and product-rail selection remain; empty successful product rails are omitted. Benefits, brands and supporting sections use flatter compositions.

### Daily Offer
Warm champagne-50 merchandising surface, thin champagne border, large contain-fit photo, localized heading, real discount, price, optional genuine countdown and emerald purchase action. No CMS price is invented: `resolveProductPricing` remains the source.

`DailyOfferContent.fallbackProductId` is an optional compatible extension. Shared selection is:
- Manual: active selected product → active administrator fallback → automatic live-discount product.
- Auto: automatic live-discount product → active administrator fallback.
- Disabled/hidden: no offer. With no qualifying product, the storefront offer hides.
- Replacement products do not inherit the primary product's dedicated artwork.
- A scheduled explicit product selects manual mode, but cannot override hidden mode. Existing deterministic schedule conflict resolution remains.

Editor controls retain search/manual selection, artwork, dates/countdown, scheduled entries, order/duplicate/remove, publishing/history through the existing editor shell, and desktop/mobile width previews. Schedule/publication and cross-tab flows were not executed during v6.

### Product cards, listings and details
Product cards use white 16px surfaces, warm square contain-fit photography, 2px hover lift, up to 1.04 image zoom and crossfade only for a real alternate photo. Neutral photo actions become deep emerald when selected. Genuine discounts use restrained champagne labels. Two-line titles and aligned price/purchase areas replace nested merchandising boxes.

Catalog URL-backed filters, sorting, counts, mobile sheet and pagination remain. The PDP uses a large warm gallery, thumbnails/fullscreen/zoom and an open editorial purchase column. Cart, checkout, saved items, account, support, payment, order documents and tracking consume the v6 foundation without a change to transaction calculations.

## 7. Photography and management
All rendering continues through `LumexImage` / `studioImages.ts`. Seed `picsum.photos` markers resolve to an explicit missing-image state; they are not replaced with unrelated category photos. Stored URLs are unchanged. Product cards, galleries and the offer skip placeholder markers when a later real photo exists. Other thumbnail consumers retain the first stored primary image; use the editor's primary selection to make the intended real photograph first.

`LumexImage` handles fit, source variants, priority/lazy loading, decoding and missing/error display. It does **not** re-encode uploaded files. Existing media-library MIME, 2MB and reference-delete protections remain. The product editor retains its separate data-URL/upload and URL workflow, up to six photographs, primary selection and drag/arrow ordering; it now adds position-preserving URL replacement with preview. Generic studio photos are no longer offered as SKU photography.

| Asset | Recommended dimensions |
| --- | --- |
| Hero desktop | 2400×1100 |
| Hero mobile | 1080×1350 |
| Daily Offer / category | 1200×900 |
| Product | 1200×1200 |
| Promotional banner | 2400×800 |

Shared media search includes filename and localized alt text; missing hy or ru alt copy is flagged. Category editing includes guidance and preview. Product alt text still derives from localized product names; the product-image schema is unchanged.

### Missing asset inventory — seed baseline, not live IndexedDB
`seed.ts` creates LX-1001–LX-1300 with placeholder URLs, 15 products per category. In each row below, the SKU sequence increases by **20**, inclusive. This identifies every baseline SKU without claiming administrator replacements in the live database are missing.

| Category | Baseline SKU sequence (+20) | Bundled category artwork |
| --- | --- | --- |
| drills-drivers | LX-1001 … LX-1281 | Drills |
| hammer-drills | LX-1002 … LX-1282 | Hammer drill |
| angle-grinders | LX-1003 … LX-1283 | Grinder |
| cordless-screwdrivers | LX-1004 … LX-1284 | Missing |
| circular-saws | LX-1005 … LX-1285 | Saw |
| jigsaws | LX-1006 … LX-1286 | Missing |
| measuring-laser | LX-1007 … LX-1287 | Laser |
| hand-tools | LX-1008 … LX-1288 | Hand tools, shared |
| wrenches-pliers | LX-1009 … LX-1289 | Hand tools, shared |
| welding-equipment | LX-1010 … LX-1290 | Missing |
| air-compressors | LX-1011 … LX-1291 | Missing |
| pressure-washers | LX-1012 … LX-1292 | Missing |
| sanders-polishers | LX-1013 … LX-1293 | Missing |
| routers-planers | LX-1014 … LX-1294 | Missing |
| generators | LX-1015 … LX-1295 | Missing |
| ladders-scaffolding | LX-1016 … LX-1296 | Missing |
| safety-gear | LX-1017 … LX-1297 | Missing |
| tool-storage | LX-1018 … LX-1298 | Missing |
| garden-power-tools | LX-1019 … LX-1299 | Missing |
| consumables-bits | LX-1020 … LX-1300 | Missing |

There are six unique bundled category photographs and one hero photograph. Thirteen category slugs have no bundled match, and two share the related hand-tools image. Distinct campaign desktop/mobile artwork and accurate SKU photos must be supplied by the owner. No photographs were generated, downloaded or reassigned. Issue IDs such as LX-1010 in the QA ledger are separate from identically numbered product SKUs.

### Exact administration routes
| Action | Navigation / route |
| --- | --- |
| Banners | Admin → Content → Banners: `/admin/content/banners` |
| Carousel | Admin → Content → Slider: `/admin/content/slider` |
| Daily Offer | Admin → Content → Daily Offer: `/admin/content/daily-offer` |
| Product photographs | Admin → Products → select product → Edit → Images: `/admin/products/:id/edit#sec-images` |
| Category artwork | Admin → Categories → edit category: `/admin/categories` |
| Homepage order/visibility | Admin → Content → Home: `/admin/content/home` |
| Shared media and localized alt | Admin → Content → Media library: `/admin/content/media` |

## 8. Motion and preservation
`src/lib/motion.ts` owns duration values: instant 120ms; micro/button 160ms; hover 240ms; image 360ms; dialog/page/standard 260ms; drawer 300ms; hero 700ms. Easing is `[0.22, 1, 0.36, 1]`. `src/main.tsx` exports the values as CSS custom properties. Reduced-motion CSS and component behavior remain; avoid continuous decorative animation and heavy parallax.

Preserved boundaries: React/TypeScript, API access through `apiClient.ts`, routes, stores, IndexedDB data, pricing/finance/inventory, auth/RBAC, Zod rules, query keys, audit/invalidation/realtime and CMS localized fallback. System strings stay in `src/lib/i18n.ts` with hy/ru parity. Lucide supplies interface SVG; `RouteScrollManager` owns scrolling. No seed reset, publication, product save, account write, payment or deployment was executed for this transformation.

## 9. Verification and remaining work
- TypeScript (`npm run lint`, `tsc --noEmit`) passed after the v6 source edits.
- Direct dictionary comparison passed: 2,325 keys in each locale, identical sets. TypeScript found no duplicate object-key errors.
- The focused existing `i18nKeys.test.ts` run failed before collecting tests: Vitest could not find the current suite at `src/test/setup.ts:18` (`afterEach`). Tests/setup/configuration were not weakened or changed. Literal-key coverage from that suite remains unverified.
- Eleven opaque contrast pairs are calculated above. Photographic overlays and complete accessibility are unverified.
- Browser capture is blocked by `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`: the native preview was hidden/unattached at 788×421 on `http://127.0.0.1:3001/`. No completed v6 desktop/mobile screenshot inspection is claimed.
- Deferred: long hy/ru wrapping, hero/offer height and fold, 320–2560px geometry, 788px dock clearance, populated transaction/saved-item states, gallery/media/dialog interactions, print, keyboard/virtual keyboard, reduced motion, CMS scheduling/publication/history and realtime persistence.
- No production build, comprehensive suite, full guard/audit run, screenshot matrix, deployment, commit or push. Existing tests remain unchanged; guard allowlists changed only for the registered v6 tokens.
- Performance is unmeasured for this visual tree. QA issue LX-1010 remains OPEN (structural startup gate); LX-1011 remains separately recorded as historically FIXED in WS08, not revalidated here. Accurate photography (LX-1015), host verification (LX-1016) and field CWV (LX-1017) remain separate limitations.

### V10 identity consolidation — checks run
- `src/components/brand/BrandMark.tsx` added; `Logo`, `Spark` and `SparkSpinner` now draw the same star as the generated assets (three divergent star shapes before).
- Admin token drift removed: undefined `text-ink-mute` → `text-ink-muted`, off-scale `text-xs` → `text-caption` in four admin files.
- `npx tsc --noEmit` — passed.
- `npm run check:guards` — passed, 27 rules across `src/` (26 before; new `off-scale-type`), i18n parity included.
- `npx vitest run src/__tests__` — 2 files / 11 tests passed (`routeCoverage`, `interactions`).
- `npm run assets:social` — wrote four editable SVG templates and `docs/brand/social/README.md`; `npm run assets:brand` was not re-run, and its `MARK` values are unchanged.
- Headless captures of `/dev/styleguide` at 1440×1000 and 390×844 (Playwright, reduced motion) are stored in `docs/ux/ws1/v10-*.png` (local only — `docs/ux/` is git-ignored); the identity and foundations sections render with no horizontal overflow (`document.scrollWidth === innerWidth` at 390). No axe run, measured contrast pass or cross-browser check was performed on these new sections.
