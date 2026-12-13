# LUMEX — Visual Asset Manifest

Single record of every visual asset that ships with the storefront: what it is,
where it lives, who owns it, how it is delivered, and where it is integrated.
Anything listed under **Blocked dependencies** is intentionally *not* published.

- **Ownership.** All campaign and category artwork in this repository was
  produced for LUMEX as original generated imagery (executive art direction
  brief: emerald / brass / travertine / obsidian palette, no third-party
  photography, no stock licences, no scraped images). No asset contains baked
  headlines, prices, badges, CTAs, logos or hy/ru typography — all of that is
  rendered as live DOM. Tool housings in the campaign frames are deliberately
  unbranded fiction: no manufacturer name, model number or third-party mark is
  legible, so the artwork never implies a brand endorsement.
- **Masters vs. derivatives.** Full-resolution masters live in `.artwork/`
  (git-ignored, ~28 MB). Only the WebP derivatives in `src/assets/images/` are
  committed and shipped. Regenerate them with `npm run assets:studio`.
- **One resolution point.** Components never reference an asset path directly;
  they import from `src/lib/studioImages.ts`, which owns every URL, `srcset`
  descriptor and slug → artwork mapping.

---

## 1. Hero campaign artwork

Art-directed in pairs: a wide desktop frame (2400 × 1100 target) and an
independently composed portrait frame for phones (1024 × 1280 target).
Composition rule for the portrait frames: the subject sits in the **upper
third** and the lower two thirds is reserved as empty surface — a pale wall for
the dark (graphite-on-light) text theme, a deep graphite field for the light
(white-on-dark) text theme. The mobile hero stacks label, heading, description
and two CTAs across roughly three quarters of a 477 px frame, so artwork that
placed its subject mid-frame would force a scrim heavy enough to erase it.

| Campaign id | Frame | Derivative path | Dimensions | Size | Variants |
| --- | --- | --- | --- | --- | --- |
| `brand-world` | desktop | `src/assets/images/hero-brand-world-desktop-1600.webp` | 1600 × 733 | 56 KB | 1000w, 1600w |
| `brand-world` | mobile | `src/assets/images/hero-brand-world-mobile-900.webp` | 900 × 1125 | 27 KB | 560w, 900w |
| `professional-tools` | desktop | `src/assets/images/hero-professional-tools-desktop-1600.webp` | 1600 × 733 | 41 KB | 1000w, 1600w |
| `professional-tools` | mobile | `src/assets/images/hero-professional-tools-mobile-900.webp` | 900 × 1125 | 15 KB | 560w, 900w |
| `hand-tools` | desktop | `src/assets/images/hero-hand-tools-desktop-1600.webp` | 1600 × 733 | 89 KB | 1000w, 1600w |
| `hand-tools` | mobile | `src/assets/images/hero-hand-tools-mobile-900.webp` | 900 × 1125 | 104 KB | 560w, 900w |
| `new-arrivals` | desktop | `src/assets/images/hero-new-arrivals-desktop-1600.webp` | 1600 × 733 | 29 KB | 1000w, 1600w |
| `new-arrivals` | mobile | `src/assets/images/hero-new-arrivals-mobile-900.webp` | 900 × 1125 | 31 KB | 560w, 900w |
| `materials` | desktop | `src/assets/images/hero-materials-desktop-1600.webp` | 1600 × 733 | 58 KB | 1000w, 1600w |
| `materials` | mobile | `src/assets/images/hero-materials-mobile-900.webp` | 900 × 1125 | 40 KB | 560w, 900w |
| `selected-offers` | desktop | `src/assets/images/hero-selected-offers-desktop-1600.webp` | 1600 × 733 | 36 KB | 1000w, 1600w |
| `selected-offers` | mobile | `src/assets/images/hero-selected-offers-mobile-900.webp` | 900 × 1125 | 43 KB | 560w, 900w |

Masters: `.artwork/hero-<campaign>-<desktop|mobile>.png`.
Export map: `HERO_CAMPAIGN_ARTWORK` in `src/lib/studioImages.ts`.

### Campaign publication state

Seeded in `buildHeroSlides()` (`src/services/contentSeed.ts`), consumed by
`src/components/home/HeroCarousel.tsx`.

| Campaign | Slide id | Text-safe area | Align / theme | Overlay | Primary destination | State |
| --- | --- | --- | --- | --- | --- | --- |
| `brand-world` | `slide-brand-world` | left third (sunlit travertine) | left / dark | 74% | `/catalog` (+ `/page/about`) | **Published** |
| `professional-tools` | `slide-professional-tools` | left half (empty graphite bench, tools from 58 % width) | left / light | 70 % | `/catalog` (+ `/brands`) | **Published** |
| `hand-tools` | `slide-hand-tools` | left third (oak + travertine) | left / dark | 74% | `/catalog?category=hand-tools` | **Published** |
| `new-arrivals` | `slide-new-arrivals` | left two thirds (cream plaster) | left / dark | 70% | `/catalog?sort=new` | **Published** |
| `selected-offers` | `slide-selected-offers` | left two thirds (warm wall) | left / dark | 68% | `/catalog?discounted=true` | **Published** |
| `materials` | `slide-materials` | left two thirds (pale floor) | left / dark | 72% | `/catalog` | **Unpublished** — no building-materials category exists yet |

Mobile keeps the same text theme, which is why the portrait frames carry the
opposite surface: the dark-theme campaigns reserve a pale lower field under a
white scrim, the single light-theme campaign reserves a deep graphite field
under an obsidian veil. Scrim densities are floored in `HeroCarousel.tsx`
(0.92 dark / 0.80 light) instead of using the desktop `overlayIntensity` value
directly, because the mobile copy band spans ~74 % of the frame height.

Art-direction review: `node scripts/qa-hero-art.mjs` captures every live slide
at 1440 × 900 and 390 × 844 into `docs/ux/art/`.

---

## 2. Category artwork

One editorial studio composition per published catalog category (3:4 portrait,
768 × 1024 master derivative). These are *category* images, never presented as
the exact SKU photography.

| Category slug | Derivative (800w / 400w) | Size @800w |
| --- | --- | --- |
| `cordless-screwdrivers` | `category-cordless-screwdrivers-{800,400}.webp` | 21 KB |
| `jigsaws` | `category-jigsaws-{800,400}.webp` | 33 KB |
| `welding-equipment` | `category-welding-equipment-{800,400}.webp` | 23 KB |
| `air-compressors` | `category-air-compressors-{800,400}.webp` | 37 KB |
| `pressure-washers` | `category-pressure-washers-{800,400}.webp` | 28 KB |
| `sanders-polishers` | `category-sanders-polishers-{800,400}.webp` | 34 KB |
| `routers-planers` | `category-routers-planers-{800,400}.webp` | 38 KB |
| `generators` | `category-generators-{800,400}.webp` | 39 KB |
| `ladders-scaffolding` | `category-ladders-scaffolding-{800,400}.webp` | 27 KB |
| `safety-gear` | `category-safety-gear-{800,400}.webp` | 29 KB |
| `tool-storage` | `category-tool-storage-{800,400}.webp` | 34 KB |
| `garden-power-tools` | `category-garden-power-tools-{800,400}.webp` | 18 KB |
| `consumables-bits` | `category-consumables-bits-{800,400}.webp` | 45 KB |

Pre-existing category photography (unchanged, 800 × 1071):

| Category slug | Derivative |
| --- | --- |
| `drills-drivers` | `cat_drills_studio_{800,400}.webp` |
| `hammer-drills` | `cat_hammer_studio_{800,400}.webp` |
| `angle-grinders` | `cat_grinder_studio_{800,400}.webp` |
| `measuring-laser` | `cat_laser_studio_{800,400}.webp` |
| `circular-saws` | `cat_saw_studio_{800,400}.webp` |
| `hand-tools`, `wrenches-pliers` | `cat_handtools_studio_{800,400}.webp` (shared) |

Masters: `.artwork/category-<slug>.png`; the six original categories keep their
JPEG masters in `src/assets/images/`.
Integration: `CATEGORY_IMAGE_MAP` in `src/lib/studioImages.ts`, consumed through
`getCategoryStudioImage(slug)` by the header mega menu, the home category
tiles and every catalog surface that falls back to a category image.
Coverage: **20 of 20** seeded categories.

---

## 3. Other shipped imagery

| Asset | Purpose | Path | Notes |
| --- | --- | --- | --- |
| `hero_lumex_tools_1200.webp` | Legacy hero / runtime `og:image` default in `src/lib/seo.ts` | `src/assets/images/` | 1200 × 896, 91 KB |
| `favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `og-image.png` | Identity surfaces | `public/` | Generated by `npm run assets:brand` from `src/index.css` tokens and `brand.name` / `brand.tagline`. The static `og:image` fallback in `index.html` is the 1200 × 630 `og-image.png`; `seo.ts` still overrides it per page at runtime. |
| `logo` | Brand mark | served from CMS media | Not part of this pass |

---

## 4. Delivery pipeline

`scripts/generate-studio-images.mjs` (Chromium `OffscreenCanvas` WebP encoder —
no extra image dependency):

- reads full-resolution masters, preferring `.artwork/`, falling back to
  `src/assets/images/`;
- cover-crops each output to the declared `aspect` before scaling, so the
  desktop frame and the phone frame stay deliberate compositions;
- emits a fixed set of widths per asset family (1600/1000, 900/560, 800/400);
- skips masters that are absent with a warning instead of failing the run.

Current run: **64 WebP derivatives, 2 096 KB total**.

Payload against the brief's targets:

| Surface | Target | Actual |
| --- | --- | --- |
| Desktop hero | 200–400 KB | 29–89 KB |
| Mobile hero | 100–250 KB | 15–104 KB |
| Category tile | 60–150 KB | 18–45 KB |

All derivatives are served with explicit `width`/`height`, `srcset` + `sizes`,
`loading="lazy"` except the first hero slide (`priority` → `eager` /
`fetchPriority="high"`), and `decoding="async"` off the critical path.

---

## 5. Missing-image experience

`src/components/common/LumexImage.tsx` names what is actually missing instead
of showing a generic placeholder:

| Situation | Icon | Copy key |
| --- | --- | --- |
| SKU has no photography | `ImageOff` | `common.imageMissingProduct` |
| Category has no artwork | `LayoutGrid` | `common.imageMissingCategory` |
| Campaign artwork not ready | `ImageIcon` | `common.imageMissingCampaign` |
| A real URL failed to download | `ImageOff` | `common.imageLoadFailed` |

Seeded products still carry `picsum.photos` placeholders in the catalog seed;
`resolveStudioImageSrc()` deliberately blanks those so the frame reports a
truthful missing SKU photograph rather than showing unrelated stock imagery.

---

## 6. Blocked dependencies

| Item | Blocker | What is already done |
| --- | --- | --- |
| `materials` campaign | No building-materials category in `catalogSeedData.mjs`; publishing it would promise an assortment the store does not sell | Desktop + mobile artwork shipped, slide seeded as `enabled: false`, copy written |
| `renovation`, `plumbing`, `kitchen`, `bathroom` campaigns | No matching categories and no artwork | Editorial direction and hy/ru copy seeded as `enabled: false` |
| Product (SKU) photography | Catalogue seed ships placeholder URLs only | Missing-image state is explicit and localized; drop real photography into the media library or `src/assets/images/` and extend the manifest |
| AVIF variants | No AVIF encoder in the dependency set; WebP is served to every modern browser | WebP at 0.82 quality within the payload targets; add AVIF only with a real encoder |
| Category artwork for future categories | `CATEGORY_IMAGE_MAP` covers the current 20 slugs | `getCategoryStudioImage()` returns `''` for unknown slugs, which yields the category missing state |

---

## 7. Invariants

1. No component hardcodes an asset path — import from `src/lib/studioImages.ts`.
2. No new media store: campaign frames live in the bundle, editable media in
   the CMS media library.
3. Artwork never carries text, logos, prices or badges.
4. A campaign is published only when artwork, assortment and destination all
   exist; otherwise it stays a draft.
5. Masters are regenerable artifacts, not shipped assets.
