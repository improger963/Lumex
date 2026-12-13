# LUMEX Design System v13.0 — Lime Green × Graphite

## Status and scope
This document supersedes the v6 emerald/champagne contracts and the intermediate brand passes. Source implementation covers the shared foundation, storefront, customer purchase surfaces, administration and CMS editors. Overall delivery remains **PARTIAL**: SKU-specific photography and representative rendered verification are outstanding. Historical workstream passes in `PROGRESS.md` and `FINAL_QA_LEDGER.md` are not evidence for this new visual tree.

## 1. Art direction
- Bright lime identity over a graphite type system: modern, energetic, architectural, commercially professional.
- Lime is an **interaction colour**: primary actions, selected states, active navigation, progress, focus rings and small emphasis rules. It is not a page background and not body copy.
- Graphite carries typography and the premium/dark chrome: footer, campaign blocks, dark hero text panels and the administration sidebar.
- Almost every storefront surface is white or light grey (`#F5F5F5` page, `#FFFFFF` surface). Dark surfaces are deliberate sections, not the default.
- Architectural geometry, controlled negative space, flat content sections and separators instead of nested cards. Operational tables remain light and efficient.
- Restrained gradients only where they add depth (chart area fills, hero scrims). No neon glow, no coloured drop shadows; depth is graphite-neutral.
- Never fabricate product photography, pricing, discounts, inventory, delivery promises or campaign content.

## 2. Semantic palette
Raw hexadecimal values live only in `:root` inside `src/index.css`. Its Tailwind v4 `@theme inline` registration and `tailwind.config.ts` expose the same tokens. `index.html` and `public/site.webmanifest` mirror `bg-page` for the pre-hydration paint and `graphite-900` for the theme colour.

### Lime ramp
| Token | Hex | Typical use |
| --- | --- | --- |
| lime-950 | #1A2E05 | Reserved, dark decorative only |
| lime-900 | #365314 | Reserved |
| lime-800 | #3F6212 | Soft-accent label text (`action-soft-foreground`) |
| lime-700 | #4D7C0F | Lime copy on white, icons, links (4.99:1) |
| lime-600 | #65A30D | Deep lime: focus/border on light, thin indicators, checked switch, chart strokes (3.09:1 non-text) |
| lime-500 | #84CC16 | Primary hover, chart series, progress fills |
| lime-400 | #A3E635 | **Primary lime**: buttons, selected pills, badges, active nav rule |
| lime-300 | #BEF264 | Tinted rules on dark surfaces |
| lime-200 | #D9F99D | Section tint borders |
| lime-100 | #ECFCCB | Soft lime surface, selected row, badge plate |
| lime-50 | #F7FEE7 | Quietest lime wash (daily offer, hover wash) |

### Graphite ramp
| Token | Hex | Typical use |
| --- | --- | --- |
| graphite-950 | #09090B | Reserved |
| graphite-900 | #18181B | **Graphite**: headings, body, primary dark chrome, button label on lime |
| graphite-800 | #27272A | Secondary graphite: elevated dark surface, hover on dark chrome |
| graphite-700 | #3F3F46 | Chart slot, strong dark border |
| graphite-600 | #52525B | Supporting copy and metadata (`ink-secondary`, `ink-muted`, 7.73:1 on white) |
| graphite-500 | #71717A | `ink-subtle`: icon strokes and placeholders on `surface` (4.83:1) |
| graphite-400 | #A1A1AA | Control boundary (`border-strong`), icons on dark (6.91:1) |
| graphite-300 | #D4D4D8 | Default border, inverse supporting copy (11.99:1 on graphite) |
| graphite-200 | #E4E4E7 | **Border**: quiet separation, table rules |
| graphite-100 | #F4F4F5 | Muted surface: table headers, toolbars, chips |
| graphite-50 | #FAFAFA | Soft surface |

### Semantic tokens
| Semantic token | Value | Use |
| --- | --- | --- |
| bg-page / page | #F5F5F5 | Page canvas |
| surface | #FFFFFF | Main surfaces |
| surface-soft | #FAFAFA | Quiet inset surface |
| surface-muted | graphite-100 | Table headers, segmented tracks, skeletons |
| surface-select | lime-100 | Selected operational state |
| surface-dark | graphite-900 | Footer, dark hero, admin sidebar |
| surface-dark-elevated | graphite-800 | Elevated dark surface, dark hover |
| ink / ink-primary | graphite-900 | Headings and body |
| ink-secondary | graphite-600 | Supporting copy |
| ink-muted | graphite-600 | Metadata — shares the secondary step so it clears AA on the page canvas too |
| ink-inverse | #FFFFFF | Dark-surface foreground |
| ink-inverse-secondary | graphite-300 | Dark-surface supporting copy |
| border-subtle | graphite-200 | Quiet separation |
| border-default | graphite-300 | Surface separation |
| border-strong | graphite-400 | Control boundaries |
| border-focus | lime-600 | Focus indication |
| status-success / success-soft | #15803D / #F0FDF4 | Success |
| status-warning / warning-soft | #92400E / #FFFBEB | Warning |
| status-danger / danger-soft | #B91C1C / #FEF2F2 | Error and destructive state |
| status-info / info-soft | #1D4ED8 / #EFF6FF | Information |
| lumex-error-on-dark | #FCA5A5 | Error copy on dark surfaces |

### Action slots
| Slot | Value | Rule |
| --- | --- | --- |
| action | lime-400 | Bright lime surface |
| action-hover | lime-500 | Hover of a primary action |
| action-foreground | graphite-900 | **Only** text colour allowed on `action` |
| action-soft | lime-100 | Soft lime wash behind lime-800 copy |
| action-soft-foreground | lime-800 | Copy on soft lime |

`--primary`, `--primary-foreground`, `--accent`, `--accent-foreground`, `--ring`, `--input`, `--sidebar-*` and `--chart-*` map onto these slots so Base UI/shadcn primitives inherit the palette without per-component overrides.

### Retired vocabulary
`brand-*`, `champagne-*`, `emerald-*`, `obsidian-*`, `surface-sage`, `surface-warm` and `lumex-mint*` are removed from the theme, `tailwind.config.ts` and every call site; `shadow-emerald`, `bg-obsidian` and the `obsidian` button variant (now `graphite`) are gone. `check:guards` additionally rejects `emerald|green|teal|brand|champagne|obsidian` utilities so a retired class can never silently fall back to a stock Tailwind ramp. Do not introduce raw colour literals in components.

### Contrast evidence and limits
Opaque pairs calculated with WCAG relative luminance during this pass:

| Foreground / background | Ratio | Verdict |
| --- | --- | --- |
| graphite-900 / lime-400 (primary button label) | 11.75:1 | AAA |
| graphite-900 / bg-page | 16.25:1 | AAA |
| white / graphite-900 | 17.72:1 | AAA |
| graphite-600 / surface | 7.73:1 | AAA |
| lime-800 / lime-50 | 6.84:1 | AA+ |
| lime-700 / surface | 4.99:1 | AA |
| graphite-500 / surface | 4.83:1 | AA — placeholders and icon strokes only; on bg-page it drops to 4.43:1 |
| graphite-600 / bg-page | 7.09:1 | AAA (metadata on the page canvas) |
| graphite-400 / graphite-900 | 6.91:1 | AA (dark chrome icons) |
| graphite-300 / graphite-900 | 11.99:1 | AAA |
| success / success-soft | 4.79:1 | AA |
| warning / warning-soft | 6.89:1 | AA (survives the 10-15% amber tints used by admin alert rows) |
| danger / danger-soft | 5.91:1 | AA |
| info / info-soft | 6.16:1 | AA |
| lime-600 / surface | 3.09:1 | Non-text only (3:1) |
| white / lime-400 | 1.51:1 | **Forbidden** |
| graphite-500 / bg-page | 4.43:1 | Marginal — see limits |

Limits: these calculations are not a rendered WCAG audit. Opacity modifiers, photography, CMS scrim strength, focus boundaries and inactive/conditional states require separate inspection, and an `/opacity` text modifier does not preserve a ratio. Two deliberate constraints follow from the table: (a) bright lime never carries white text — buttons, pills, segmented thumbs, badges and nav pills pair lime-400 with graphite-900; (b) `ink-muted` on the bare page canvas measures 4.43:1, so long secondary copy on `bg-page` uses `ink-secondary` (7.73:1), while `ink-muted` is reserved for short metadata on white surfaces. Thin indicators (tab underlines, progress fills, hairlines, timeline dots, presence dots) use lime-600 or `status-*`, never lime-400 on white.

### Brand surfaces outside the application
`src/components/brand/BrandMark.tsx` owns the mark geometry (`MARK`: 64 viewBox, plate radius 14/64, star radius 22/64, cubic control 0.6096) and is the only in-app renderer — `BrandTile` for the plate plus star, `BrandStar` for loading and editorial accents. `Logo`, `Spark` and `SparkSpinner` consume it, so the header badge, page loader and section accents are the same drawing as the generated files. The v13 mark is a **lime-400 plate holding a graphite-900 star** — one mark across light and dark surfaces, the header badge, the footer and the app icon.

`scripts/generate-brand-assets.mjs` (`npm run assets:brand`) renders `public/favicon.svg`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png` and the 1200×630 `public/og-image.png` from the tokens above plus `brand.name` / `brand.tagline` in `src/lib/i18n.ts`. `scripts/generate-social-templates.mjs` (`npm run assets:social`) writes the editable 1:1, 4:5 and 9:16 vector templates plus a usage README to `docs/brand/social/`; dark templates use the lime plate with a graphite star and lime accents, light templates use lime-700 accents on white. `site.webmanifest` uses `graphite-900` for `theme_color` and `bg-page` for `background_color`; `index.html` repeats both values for the pre-hydration paint, sets the pre-hydration `background-color`/`color` to `#f5f5f5`/`#18181b` and points `og:image` at the generated card. `check:guards` validates all three surfaces against `src/index.css`, so a colour change is made in the token and regenerated, never edited inside an asset.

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
- Breakpoints: base 0–479px, sm 480px, md 768px, lg 1024px, xl 1280px, 2xl 1536px. Target support is 320–2560px; that range has not been revalidated for v13.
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
| shadow-1 | `0 2px 4px -2px rgba(24,24,27,.06)`; resting separation |
| shadow-2 | `0 6px 18px -8px rgba(24,24,27,.12)`; interactive/featured surfaces |
| shadow-3 | `0 14px 32px -12px rgba(24,24,27,.16)`; hovered cards |
| shadow-4 | `0 20px 48px -12px rgba(24,24,27,.18)`; menus/popovers |
| shadow-5 | `0 32px 80px -16px rgba(24,24,27,.22)`; dialogs/drawers |

Shadows are graphite-tinted rather than brand-tinted, so elevation never reads as a coloured glow. `shadow-edge` remains available for sticky table columns. `src/lib/utils.ts` registers custom font sizes, `radius` names and shadows with tailwind-merge; register additions there as well as in the theme. The design guard allowlists include approved geometry and depth, not unrestricted arbitrary styling.

## 5. Shared components and administration
- Buttons: `default` (lime-400 surface, graphite-900 label, lime-500 hover), `graphite` (dark secondary action), `secondary`, `outline`, `ghost` and `destructive`; xs/sm/md/lg and icon sizes; loading, disabled, keyboard focus (`ring-lime-600`) and reduced-motion states.
- Inputs, textarea and select use architectural control geometry, white surfaces, graphite-400 boundaries and semantic validation. Checkbox and radio use a lime-400 plate with a graphite glyph; switch uses a lime-600 checked track so the 20×40px control keeps 3:1 against the page. Segmented controls animate a lime-400 thumb under a graphite-900 label.
- Cards, badges, status pills, tabs, tables, dialogs, sheets, tooltips, dropdowns, skeletons, empty states, breadcrumbs, pagination, steppers and prices consume the same tokens. Skeletons use the neutral `lumex-shimmer` gradient (surface-muted ↔ border-subtle) — no lime skeleton. Shared primitives own their defaults; avoid copying their implementation into pages.
- Status pills use semantic tones: `lime` (new/selected work), `success`, `warning`, `danger`, `info`, `neutral`; the dot is one step deeper than the tint so it stays visible on white.
- The administration shell has a **graphite sidebar** (`surface-dark`, graphite-800 rules, graphite-300 labels) with a lime-400 left rule plus graphite-800 pill for the active row, a white top bar with graphite borders and a `bg-page` content canvas. Metrics are flat, use unboxed Lucide icons, tabular values and a 152px minimum matching the dashboard loading floor. Long content can still grow; CLS is unmeasured. Lime appears only on primary actions, active navigation, badges and genuine positive telemetry; status colours stay semantic.
- DataTable retains compact/comfortable density, mobile cards, sorting, selection, virtualization and sticky-column edge shadows. Operational tables do not receive decorative photography.
- Customer pages use clearer headings, white transaction summaries, flatter item rows and solid sticky action bars. Existing financial logic, validation and demo-payment messaging remain.
- `/dev/styleguide` is the internal brand and component showcase. Identity: the vector `BrandTile`, the generated app icon, wordmark variants on light and dark surfaces, a clear-space specimen and brand voice copy. Foundations: the lime and graphite ramps, surfaces and ink samples, semantic status pairs, the full type ramp (with a real `Money` row), radius and depth specimens, and the motion durations with the easing curve — palette hexes resolve from CSS variables at runtime, so the page cannot drift from `src/index.css`. Components: all button and badge visual variants, form validation/disabled examples, default/line tabs, DataTable, all four sheet directions, dialog, tooltip, dropdown, toast and commerce examples. It is a manual inspection surface, not a claim that every state has been runtime tested.

## 6. Storefront and campaigns
### Header and footer
The solid desktop header is 80px, compacting to 68px; mobile retains 60/56px and landscape suppression. Branding, flexible search, catalog, notifications, language, account and cart remain. The cart action is a lime-400 pill with a graphite label and a graphite count badge; its hover deepens to lime-500. Search chips and mega-menu selections use a lime-50 wash with lime-700 copy; the active nav item is graphite. The footer uses graphite, inverse supporting copy, a lime-400 heading accent and a thin lime rule without a rounded outer top. CMS contact/legal/navigation data and current-year substitution are preserved.

### Homepage and hero
- Desktop composition: 9/12 campaign and 3/12 offer, with a 24px gap (20px below lg). No eligible offer means a full-width campaign.
- Full-bleed photography, 24px geometry, shared 700ms transitions and horizontal progress indicators.
- Adaptive content has a 380px mobile / 460px desktop minimum. Grid-stacked slide content reserves the tallest copy, avoiding per-slide height jumps. Long translations, CMS copy or offer content can exceed the 420–480px desktop target; actual panel heights remain unmeasured.
- CMS artwork, mobile images, localized text, image-only mode, alignment, focal position, intensity, URLs, ordering, enable flags and schedules remain authoritative.
- A directional neutral/white scrim follows text alignment and uses configured intensity without an added opacity boost. Image-only slides have no copy scrim. Administrators must inspect legibility against actual artwork. Slide CTAs are lime-400 pills with graphite-900 labels.
- Only the active/visited slides mount images. The first slide is priority-loaded; responsive bundled variants and reserved dimensions remain. Default autoplay is 6000ms, with pause on hover/focus/hidden document/manual pause and disabled autoplay under reduced motion. Keyboard and swipe controls remain.
- The editor reuses the adaptive carousel without old fixed-height overrides. Its narrow preview selects mobile artwork; it is not a substitute for a real device viewport test.
- Homepage categories combine featured and compact photography, regular 4:3 and featured 2:1 desktop regions. CMS ordering/visibility and product-rail selection remain; empty successful product rails are omitted. Benefits, brands and supporting sections use flatter compositions.

### Daily Offer
Soft lime merchandising surface (lime-50 plate, lime-200 border, graphite-900 copy, lime-600 hairline eyebrow rule), large contain-fit photo, localized heading, real discount, price, optional genuine countdown and a lime purchase action. No CMS price is invented: `resolveProductPricing` remains the source. The feature does not depend on lime being a background: the photography and typography still carry the block.

`DailyOfferContent.fallbackProductId` is an optional compatible extension. Shared selection is:
- Manual: active selected product → active administrator fallback → automatic live-discount product.
- Auto: automatic live-discount product → active administrator fallback.
- Disabled/hidden: no offer. With no qualifying product, the storefront offer hides.
- Replacement products do not inherit the primary product's dedicated artwork.
- A scheduled explicit product selects manual mode, but cannot override hidden mode. Existing deterministic schedule conflict resolution remains.

Editor controls retain search/manual selection, artwork, dates/countdown, scheduled entries, order/duplicate/remove, publishing/history through the existing editor shell, and desktop/mobile width previews. Schedule/publication and cross-tab flows were not executed during v13.

### Product cards, listings and details
Product cards use white 16px surfaces, neutral square contain-fit photography, 2px hover lift, up to 1.04 image zoom and crossfade only for a real alternate photo. Photo actions are neutral until selected, then lime-400 with a graphite glyph. Genuine discounts keep a lime-100 plate with lime-800 numerals; a price flash uses a lime-50 wash with a lime-600 ring. Two-line titles and aligned price/purchase areas replace nested merchandising boxes.

Catalog URL-backed filters, sorting, counts, mobile sheet and pagination remain. Selected filter chips use lime-50 with lime-700 copy and a lime-700 border; the applied-filter count is a lime-400 pill. The PDP uses a large neutral gallery, thumbnails/fullscreen/zoom and an open editorial purchase column. Cart, checkout, saved items, account, support, payment, order documents and tracking consume the v13 foundation without a change to transaction calculations.

## 7. Photography and management
All rendering continues through `LumexImage` / `studioImages.ts`. Seed `picsum.photos` markers resolve to an explicit missing-image state; they are not replaced with unrelated category photos. Stored URLs are unchanged. Product cards, galleries and the offer skip placeholder markers when a later real photo exists. Other thumbnail consumers retain the first stored primary image; use the editor's primary selection to make the intended real photograph first. Product photography colours are never tinted or filtered by the palette.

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
`src/lib/motion.ts` owns duration values: instant 120ms; micro/button 160ms; hover 240ms; image 360ms; dialog/page/standard 260ms; drawer 300ms; hero 700ms. Easing is `[0.22, 1, 0.36, 1]`. `src/main.tsx` exports the values as CSS custom properties. Reduced-motion CSS and component behavior remain (`prefers-reduced-motion` disables transforms, the travelling route-progress segment, skeleton shimmer and typing-dot bounce); avoid continuous decorative animation and heavy parallax. Palette transitions reuse the existing duration tokens, so colour feedback is never slower than the interaction it confirms.

Preserved boundaries: React/TypeScript, API access through `apiClient.ts`, routes, stores, IndexedDB data, pricing/finance/inventory, auth/RBAC, Zod rules, query keys, audit/invalidation/realtime and CMS localized fallback. System strings stay in `src/lib/i18n.ts` with hy/ru parity. Lucide supplies interface SVG; `RouteScrollManager` owns scrolling. No seed reset, publication, product save, account write, payment or deployment was executed for this transformation.

## 9. Verification and remaining work
### V13 lime identity — checks run
- Token foundation rewritten in `src/index.css` (`:root` + `@theme inline`) and `tailwind.config.ts`: lime/graphite ramps, semantic surfaces, ink, borders, status pairs and action slots. `brand-*`, `champagne-*`, `emerald-*`, `obsidian-*`, `surface-sage`, `surface-warm` and `lumex-mint*` removed from both theme registries.
- Mechanical migration of 150 source files through an ordered mapping (temporary script, deleted afterwards): emerald/`brand-*` fills → lime-400/500, `bg-emerald-900` → graphite-900, soft tints → lime-50/100/200, accent copy → lime-700/800, borders → graphite, status tone `emerald` → `lime`, `surface-sage` → `surface-select`, `surface-warm` → `surface-muted`.
- Manual curation of primitives and high-visibility surfaces: button variants (default lime with graphite label, `obsidian` → `graphite`), `BrandMark`/`Logo` (lime-400 plate, graphite-900 star), checkbox/radio/switch/tabs/pagination/stepper/badge, `StatusPill` tones, `chartTheme.ts` plus all call sites, header (cart pill, count badge, search chips, mega menu, mobile drawer, Track Order card), footer, hero CTAs, daily offer, product cards, mobile bottom nav, admin sidebar (graphite chrome, lime active rule), admin top bar, segmented controls, chat typing dots, skeletons and progress bars.
- Contrast defects fixed during the sweep: four admin segmented-control labels and the mobile Track Order icon were white-on-lime; radio and switch state indicators and the tabs underline were below 3:1; thin indicators (route progress, providers progress, account nav rule, gallery ticks, order timeline connector, inventory card rule, offer hairline, chart legend, return/action dots, typing dots, cart progress fills) moved to lime-600 or the semantic status colour; the footer messenger button had a graphite label on a graphite surface; the header cart button lost its label on hover.
- `npx tsc --noEmit` — passed.
- `npm run check:guards` — passed, 29 hygiene & token rules across `src/`, including the extended `palette-default` rule that rejects retired/stock ramps and the brand-surface token check against the new lime/graphite tokens.
- `npm run assets:brand` / `npm run assets:social` regenerate the app icon, favicon, OG card and social templates from the new tokens.
- Not re-run for v13: the full vitest suite beyond the guard/type check, a production build, a rendered axe/contrast audit, and a hy/ru screenshot matrix.

### Outstanding
- Rendered verification is limited: photographic overlays, CMS scrim strength, long hy/ru wrapping, hero and offer heights, 320–2560px geometry, populated transaction/saved-item states, gallery/media/dialog interactions, print, keyboard/virtual keyboard and reduced motion still require inspection against real content.
- `ink-muted` on the raw `bg-page` canvas measures 4.43:1 (0.07 under AA for normal-size text); it is used for short metadata, and long secondary copy on the canvas uses `ink-secondary`.
- Accurate SKU photography (LX-1015), host verification (LX-1016) and field CWV (LX-1017) remain separate limitations; performance is unmeasured for this visual tree.
- No merge to `main` and no production deployment were performed. Work is committed on the v13 feature branch only.
