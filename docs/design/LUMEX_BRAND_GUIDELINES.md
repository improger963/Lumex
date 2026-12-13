# LUMEX Brand Guidelines — Premium Industrial Luxury

## 0. Status and authority

This document is the strategic brand reference. `DESIGN_SYSTEM.md` remains the
authoritative **technical** reference: token values, utility tables, measured
contrast pairs, asset paths and implementation notes live there and are not
duplicated here.

Where the two describe the same subject, `DESIGN_SYSTEM.md` wins on **values**
(hex, size, radius, duration) and this file wins on **intent** (why the value
exists and what may never be done with it). Neither may contradict the other.

`src/lib/i18n.ts` owns approved wording, the CMS owns editable marketing
content, and `src/index.css` owns color. No rule here overrides those sources.

---

## 01. Brand foundation

| Element | Statement |
| --- | --- |
| Essence | Thoughtful solutions for better spaces and professional work. |
| Purpose | Help customers make informed product choices for construction, renovation, interiors and everyday improvement. |
| Vision | A recognizable, trusted, professionally presented multidisciplinary marketplace. |
| Promise | Clear product information, thoughtful presentation, convenient purchasing. |

These are strategic principles, never factual business claims. Do not convert
them into certifications, market-leadership statements or guarantees.

## 02. Positioning

LUMEX sits between an architectural showroom, a professional construction
supplier, a premium interior marketplace and an intelligent digital commerce
platform. It is **not** exclusively a tool store, not a discount marketplace,
not a luxury fashion store and not a generic software dashboard.

Premium means better hierarchy, better information and consistent detail — not
higher prices. Affordable, mid-range and premium products share one identity.

## 03. Personality

Professional, confident, refined, intelligent, reliable, modern, approachable,
practical, precise, consistent.

Presentation rule: express personality through restraint. Sophisticated without
cold, functional without ordinary, premium without pretentious, dynamic without
distracting.

## 04. Values

Clarity, functionality, accuracy, customer respect, visual quality, commercial
transparency, professional responsibility.

Every value has an implementation consequence: clarity → hierarchy and plain
labels; accuracy → real data only; transparency → genuine prices and conditions;
respect → accessible interfaces and recoverable errors.

## 05. Official identity

| Item | Approved value |
| --- | --- |
| Name | `LUMEX` (`brand.name`) |
| Slogan (HY) | Լույս քո աշխատանքին (`brand.tagline`) |
| Slogan (RU) | Свет твоей работе |
| Market | Armenia · Asia/Yerevan |
| Languages | Eastern Armenian (primary), Russian (secondary) |
| Currency | AMD / ֏, tabular numerals |
| Legal identity | Served from CMS settings (`legalName`, `taxId`) — never hardcoded |

The slogan is level-01 identity. Editorial directions (positioning lines) are
level 02 and must not replace it.

## 06. Logo usage

`src/components/layout/Logo.tsx` is the only logo renderer. It resolves
`brandName` and `logoUrl` from CMS brand settings and falls back to the identity
tile plus the brand name when no mark is uploaded.

The geometry itself has one owner: `src/components/brand/BrandMark.tsx`.
`BrandTile` (plate + star) and `BrandStar` (star alone) are the only in-app
drawings of the mark — `Logo`, `Spark` and `SparkSpinner` all render them, so a
badge, a loading state and a decorative accent can never show three different
stars. The same `MARK` values (64 viewBox, plate radius 14, star radius 22,
cubic control 0.6096) drive `scripts/generate-brand-assets.mjs` and
`scripts/generate-social-templates.mjs`.

| Surface | Rendering |
| --- | --- |
| Header (desktop / mobile) | `size="md"` / `size="sm"`, dark variant |
| Mobile menu | `size="sm"` |
| Footer (graphite) | `size="lg" variant="light"` |
| Admin sidebar | `size="sm"` |
| Auth, loader, error states | `size="md"`–`size="lg"` |
| Loading / progress accents | `SparkSpinner` / `Spark` (`BrandStar` only) |
| Invoice / order documents | Typographic wordmark in `brand-900` above a `brand-800` rule (print-safe, CMS legal data) |
| Browser tab, PWA, social card | Identity tile from `public/` (see §07) |

Rules: keep the aspect ratio, never recolor, stretch, add shadows, glow,
gradients or decorative symbols, and never invent a missing variant. Redrawing
the star (a Lucide icon, a new path, a font glyph) is a logo change and needs the
approval in §24. When an approved asset is genuinely unavailable, document it
(§24) — do not fake it.

**Identity tile.** The application icon is a rounded plate in `brand-800` holding
a four-point concave star in `champagne-300`. It is generated, not hand-painted:
`scripts/generate-brand-assets.mjs` (`npm run assets:brand`) derives
`favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` and
`og-image.png` from the tokens in `src/index.css` and the copy in
`src/lib/i18n.ts`. Change the token or the wordmark, regenerate — never edit a
hex by hand.

## 07. Color principles

`src/index.css` is the single source of truth. Brand families: deep emerald
(`brand-*`), champagne (`champagne-*`), warm neutrals (`bg-page`, `surface-*`)
and graphite (`surface-dark`).

Balance guideline, not a pixel ratio: ~70% neutral surfaces, ~25% emerald and
brand elements, ~5% champagne accents.

| Rule | Detail |
| --- | --- |
| Purchase action | `brand-800`; hover `brand-900` |
| Champagne | Accent only — labels, thin rules, editorial detail. Never the default button, never essential body text on light. |
| Semantics | Success / warning / danger / info keep one meaning everywhere. Green is not a generic admin status. |
| Data | Product-specific finishes and chart colors are legitimate exceptions. |
| Prohibited | Raw hex in components, decorative color per category, competing palettes, gold for body copy. |

**Browser surfaces follow the same palette.** `site.webmanifest`
(`theme_color` = `brand-900`, `background_color` = `bg-page`), the
pre-hydration `<style>` in `index.html`, `favicon.svg` and the identity PNGs
must resolve to tokens from `src/index.css`. `npm run check:guards` enforces
this (`brand-surface-color`, `brand-surface-token`, `brand-surface-asset`).

## 08. Typography

Manrope for UI and headings, Noto Sans Armenian for Armenian glyphs, JetBrains
Mono for technical identifiers and order codes. One fluid scale
(`text-display` → `text-micro`, plus the numeric `text-price*` ramp) documented
in `DESIGN_SYSTEM.md §3` and shown live at `/dev/styleguide`.

- Use tabular numerals for prices, totals, quantities and financial values.
- Armenian and Russian receive equivalent quality; never truncate purchase
  labels, let localized CTAs wrap.
- Avoid oversized display type, arbitrary weights, unrelated families and
  decorative uppercase. Uppercase is reserved for micro-labels and overlines.
- Armenian headings keep normal tracking; do not apply Cyrillic tracking hacks.
- The ramp is closed. Tailwind's default sizes (`text-xs`, `text-sm`, `text-lg`,
  `text-xl`, `text-2xl`…) and arbitrary `text-[13px]` values are off-scale —
  they break the shared rhythm and are rejected by `check:guards`
  (`off-scale-type`). `text-base` is the single exception: it is the 16px mobile
  control floor that stops iOS zooming into a focused field.

## 09. Shape language

One geometry family: `rounded-checkbox` (6) → `rounded-small` (8) →
`rounded-control` (10) → `rounded-card` (16) → `rounded-category` (20) →
`rounded-dialog`/`rounded-hero` (24). `rounded-full` is reserved for semantic
pills and circular icon actions.

Borders are quiet; depth uses `shadow-0..5`. No neumorphism, glassmorphism,
heavy drop shadows, random radii or decorative outlines.

## 10. Spacing and rhythm

`.lumex-container` owns page margins (1440px storefront, 1600px admin).
Section rhythm is roughly 32 / 40 / 56px across breakpoints. Card, form, modal
and drawer spacing come from shared primitives.

No page-specific spacing system, no nested containers for visual effect, no
empty space used as a substitute for hierarchy. Admin keeps operational density.

## 11. Iconography

Lucide only, one stroke weight, one optical size family, always with an
accessible name or `aria-hidden` when decorative. Icons must earn their place:
no decorative icon furniture, no emoji in product UI, no second icon library.

## 12. Photography

Follow the art direction in `LUMEX_VISUAL_ASSET_MANIFEST.md`: architectural
composition, real materials (travertine, concrete, ceramic, wood, brushed metal,
matte graphite), natural light. Editorial concept imagery and verified SKU
photography stay distinguishable; SKU photography is never replaced by a
brand-colored approximation.

Unavailable photography renders through `LumexImage`'s explicit missing state.
Never substitute an unrelated stock scene.

## 13. Motion

One signature, from `src/lib/motion.ts`: instant 120ms, micro 160ms, hover
240ms, image 360ms, dialog 260ms, drawer 300ms, hero 700ms; easing
`[0.22, 1, 0.36, 1]`. Reduced motion is honored globally.

Permitted: hover feedback, press feedback, reveals, menu/drawer/dialog
transitions, progress. Prohibited: bounce, elastic overshoot, continuous
decorative movement, aggressive parallax, scroll hijacking, competing animation
libraries. The brand feels alive because it responds, not because it moves.

## 14. Brand voice

Professional confidence, natural language, commercial clarity, technical
accuracy, customer respect, refined simplicity.

Avoid superlatives, invented urgency, unsupported claims and repeated slogans.
Transactional and operational copy stays factual: no promotional language in
error messages, no administrative jargon in customer marketing.

## 15. Message hierarchy

| Level | Content | Lives in |
| --- | --- | --- |
| 01 Identity | Name, official slogan | `brand.*`, Logo, footer, document footers |
| 02 Positioning | Commercial role and purpose | CMS hero, `pages.homeSeoDesc`, category introductions |
| 03 Campaign | Category and seasonal messages | CMS banner, carousel and daily-offer content |
| 04 Product | Names, specifications, verified benefits | Product data, PDP, `productExtra.*` |
| 05 Transactional | Cart, checkout, order, payment, support | `cart.*`, `checkout.*`, `order*`, `invoice*` |
| 06 Operational | Admin workflows, validation, system status | `admin.*`, validation and system strings |

One message per level per surface. The slogan is not a section heading; level-02
copy does not appear inside error messages.

## 16. Product presentation

`ProductCard` is the only product card. Consistent image region, accurate
photography, two-line title, price hierarchy with genuine discount, availability,
wishlist and comparison controls, one purchase action.

Forbidden: stacked competing badges, arbitrary card backgrounds, misleading
discount framing, overcrowded specs, decorative shadows. Merchandising labels
must be substantiated — see `LUMEX_MERCHANDISING.md` for the
observed / descriptive / editorial taxonomy.

## 17. Storefront standards

Homepage, header, mega menu, search, category, catalog, PDP, brand pages,
wishlist, comparison, cart, checkout, confirmation, tracking, account, support,
FAQ and footer all consume the same header, footer, container, type scale,
geometry, motion and image behaviour. Functional differences are allowed;
independent visual identities are not.

Campaigns may change the photographic environment, never the typography, CTA
styling, overlay discipline or text-safe areas. No localized marketing text,
prices or discounts baked into photographs.

## 18. Administrative standards

The admin shell is light, dense and operational: sage active row, left brand
rule, unboxed Lucide icons, flat metrics, tabular values, shared DataTable.
Storefront marketing decoration never enters admin screens, and admin never
grows a second design system.

Permissions, RBAC, audit logging and financial calculations are technical
contracts — visual work must not touch them.

## 19. Accessibility

WCAG 2.2 AA is a brand quality requirement: contrast, focus indicators,
keyboard paths, accessible names, semantic structure, reduced motion, labeled
forms, descriptive image alternatives, clear validation. Essential information
is never conveyed by color alone. Readability outranks elegance.

Measured opaque pairs live in `DESIGN_SYSTEM.md §2`; translucent overlays,
photographic scrims and CMS-authored contrast still require inspection per
surface.

## 20. External touchpoints

Supported today: web, PWA install identity, social sharing card, on-screen
invoices and order confirmations (print CSS included).

Not connected: Instagram, Facebook, Telegram, email, print production,
advertising delivery. For those, this document supplies the specification only —
no external campaign is published and no budget is spent.

| Format | Size | Editable source | Use |
| --- | --- | --- | --- |
| Square | 1080 × 1080 | `docs/brand/social/lumex-post-square-1080.svg` (dark + light) | Product and category posts |
| Portrait | 1080 × 1350 | `docs/brand/social/lumex-post-portrait-1080x1350.svg` | Feed features, collections |
| Story | 1080 × 1920 | `docs/brand/social/lumex-story-1080x1920.svg` | New arrivals, offers |
| Link card | 1200 × 630 | `public/og-image.png` (`npm run assets:brand`) | Shared links |

Composition: one subject, architectural background, wordmark placed once, no
burned-in prices or localized claims unless the asset is language-specific.
Contact, legal and campaign details come from CMS settings, never from artwork.

**Editable templates.** `npm run assets:social` regenerates the vector templates
in `docs/brand/social/` from `src/index.css` and `src/lib/i18n.ts`, using the same
`MARK` geometry as the in-app mark. Each file carries the lockup (tile, wordmark,
slogan, one champagne rule), a dashed safe area and an intentionally empty
campaign copy slot — the slot stays empty so a template can never ship an
unapproved claim. The story template reserves 320px at the top and bottom for
platform chrome. Delete `#safe-area-guides` and `#guide-labels` before export and
never retype a fill: change the token, re-run the script. Usage rules live in
`docs/brand/social/README.md`.

## 21. Approved examples

- Emerald identity tile with champagne star on sticker, favicon and share card.
- Header wordmark at `md`, footer wordmark at `lg` in `light` variant.
- Champagne overline above an emerald heading; flat section dividers instead of
  stacked cards.
- Editorial typographic wordmark on invoices above a `brand-800` rule.
- `/dev/styleguide` — the internal showcase of real components, live-resolved
  palette tokens, the semantic status pairs, the type ramp, radius/depth, the
  motion durations, identity tile, wordmark variants and brand voice.
- `docs/brand/social/` — editable 1:1, 4:5 and 9:16 templates generated from the
  tokens, with the safe areas and copy slot marked.

## 22. Prohibited examples

- Off-palette accent colors (for example a green that is not in `brand-*`).
- Gold purchase buttons, gold body copy, gradient text, glow around the logo.
- Repeating the slogan in every section as a heading.
- Fabricated reviews, ratings, counts, certifications, partnerships, delivery
  promises or scarcity timers.
- Category-specific palettes, per-page type scales, second icon library.
- Tool-only positioning copy: LUMEX is multidisciplinary.

## 23. Brand governance

Ownership is separated by discipline: brand identity (positioning, DNA,
consistency), UI/UX (usability, interaction, responsive), art direction
(photography, composition), copywriting (Armenian/Russian quality), marketing
(merchandising, campaigns, growth), technical architecture (data integrity,
security, financial correctness). Brand never overrides technical correctness,
commercial accuracy or accessibility.

Enforcement lives in existing tooling, not a new system:

| Rule | Enforced by |
| --- | --- |
| No raw hex / rgb / arbitrary color in `src/` | `check:guards` — `hardcoded-hex`, `hardcoded-rgb-hsl`, `arbitrary-color` |
| Browser surfaces use approved tokens | `check:guards` — `brand-surface-color`, `brand-surface-token` |
| Head references only existing assets | `check:guards` — `brand-surface-asset` |
| No raw `<img>`, no `100vh` sheets | `check:guards` — `raw-img`, `viewport-100vh` |
| One geometry and depth family | `check:guards` — `stray-rounded`, `stray-shadow` |
| Closed type ramp, no Tailwind default sizes | `check:guards` — `off-scale-type` |
| hy/ru parity, no missing keys | `check:guards` — i18n checks |
| Type and token contracts | `npm run lint` (`tsc --noEmit`) |

## 24. Change approval requirements

Ordinary refinements within this system need no approval. Explicit owner
authorization is required to rename LUMEX, redesign the logo, replace the
slogan, introduce independent sub-brands, change the primary palette, alter
legal identity, publish external marketing, spend budget or deploy to
production.

Internal collection concepts (Bathroom, Kitchen, Interior, Engineering,
Professional, Materials) are naming directions only. They are not public
sub-brands and must not receive separate logos, palettes or component sets.

### Known asset dependencies

| Dependency | Impact | Interim behaviour |
| --- | --- | --- |
| Official logo file variants (monochrome, stacked, print) | Print and partner use | `Logo` renders the CMS mark; fallback tile is the approved substitute |
| Distinct campaign desktop/mobile artwork | Hero quality on real devices | CMS-managed images; unavailable ones show the explicit missing state |
| SKU photography for the full assortment | Product credibility | Honest missing-image state, never a stand-in photo |
| Social and print templates as design files | External production | Social: editable vector templates in `docs/brand/social`; print: specification-only (see §20), no print files claimed |
| Typographic licence confirmation for print | Off-web brand consistency | Web fonts shipped locally; print use unverified |

---

## Appendix — what this pass changed in the source

1. `scripts/generate-brand-assets.mjs`: one generator owns
   `favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` and
   `og-image.png`, reading tokens from `src/index.css` and copy from
   `src/lib/i18n.ts`. Exposed as `npm run assets:brand`.
2. `public/favicon.svg` regenerated: the previous file used an off-palette
   green (`#6BAF6B`) on a non-token graphite (`#1F1F1D`); the mark now uses
   `brand-800` and `champagne-300`, matching the in-app badge.
3. `public/site.webmanifest`: `theme_color` corrected from `#6BAF6B` to
   `brand-900` and `background_color` from `#FAFAF8` to `bg-page`; `lang` and
   `dir` added; the tools-only description replaced with the approved
   multidisciplinary positioning used by `pages.homeSeoDesc`.
4. `index.html`: `og:image` and `twitter:image` now point at the 1200 × 630
   brand card with width, height and alt metadata, plus `og:locale`
   (`hy_AM`, alternate `ru_RU`) and a dedicated `apple-touch-icon`. Runtime SEO
   in `src/lib/seo.ts` still overrides `og:image` per page with art-directed
   imagery.
5. `scripts/check-guards.mjs`: three brand-surface rules added so static
   identity files cannot drift off the token palette or reference missing
   assets.
6. `/dev/styleguide`: new brand identity section showing the identity tile,
   wordmark variants on light and dark surfaces, and brand voice copy — built
   from the real `Logo`, `LumexImage` and i18n strings.

### V10 pass — one mark, one ramp, one showcase

7. `src/components/brand/BrandMark.tsx`: the identity geometry now lives in one
   file (`MARK`, `starPath`, `BrandTile`, `BrandStar`). Before this pass the app
   drew three different stars — `Logo` used a Lucide icon, `Spark` and
   `SparkSpinner` a 24-unit path with a different control offset, and the
   generated assets a third curve.
8. `Logo.tsx`, `Spark.tsx`, `SparkSpinner.tsx` render `BrandStar`, so the header
   badge, the loader and the section accents are the same drawing as the
   favicon, install icons and share card.
9. Token drift in the admin surfaces: `text-ink-mute` (an undefined token that
   silently inherited its parent color) is now `text-ink-muted`, and off-scale
   `text-xs` labels use `text-caption`.
10. `/dev/styleguide` grew a foundations section: brand and champagne ramps,
    surfaces and ink samples, semantic status pairs, the full type ramp
    (including a real `Money` price row), radius/depth specimens and the motion
    durations — with palette hexes resolved from CSS variables at runtime, so
    the showcase cannot drift from `src/index.css`.
11. `check:guards` gained `off-scale-type`, closing the type ramp to
    `text-micro` … `text-display` / `text-price*` (`text-base` remains the 16px
    control floor) — 27 rules total.
12. `scripts/generate-social-templates.mjs` (`npm run assets:social`) writes the
    editable 1:1, 4:5, 9:16 and light-surface templates plus their usage spec to
    `docs/brand/social/`, derived from tokens and approved copy. No raster step,
    no new dependency, and no finished campaign is claimed.
