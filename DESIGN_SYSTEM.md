# LUMEX Design System v2 (Editorial Architecture + Soft Mint Palette)

## 1. Design Philosophy
LUMEX Design System v2 embodies "Expensive UI through Precision":
- **Whitespace & Proportion**: Generous vertical rhythm (`section: py-24 md:py-32`), strict grid gaps (`gap-6` to `gap-12`), and centered containers (`max-w-[1280px] px-4 sm:px-6` public/account, `max-w-[1440px] px-6 lg:px-8 py-8` admin).
- **Single Accent & Neutrals**: Primary Soft Mint (`#6BAF6B`, `#5A9A5A`, `#D4E8D4`, `#3F7A3F`) paired with warm neutrals (`#FAFAF8` white, `#F4F1EC` sand, `#E8E4DD` mist, `#1F1F1D` graphite, `#6B6B66` stone, `#A8A8A2` silver). **Legacy amber has been completely removed**; only `--lumex-warning` (`#D97706`) remains strictly under a semantic warning token.
- **Shadows Over Borders**: Soft, layered box-shadows (`shadow-soft`, `shadow-card`, `shadow-hover`, `shadow-float`) replace heavy hard borders.
- **Signature Elements**: The LUMEX Spark (4-point star in mint), Grain textures (`.lumex-grain`), Soft Masks (`.lumex-mask`, `.lumex-mask-lg`), Editorial Numbering (`01/02/03`), and Mint Line Accents (`<LineAccent />`).

---

## 2. Color Tokens & Gradients
| Token Name | Hex Code / Value | Usage |
| :--- | :--- | :--- |
| `lumex-white` | `#FAFAF8` | Page background, light surfaces |
| `lumex-sand` | `#F4F1EC` | Secondary background, stats/summary cards |
| `lumex-mist` | `#E8E4DD` | Borders, dividers, subtle outlines |
| `lumex-graphite` | `#1F1F1D` | Primary text, headings, dark UI |
| `lumex-stone` | `#6B6B66` | Secondary text, captions, metadata |
| `lumex-silver` | `#A8A8A2` | Placeholders, disabled states, admin group eyebrows |
| `lumex-mint` | `#6BAF6B` | Brand primary, active indicators, focus rings, button fills |
| `lumex-mint-hover`| `#5A9A5A` | Hover state for mint actions |
| `lumex-mint-soft` | `#D4E8D4` | Active nav items, badge backgrounds, soft highlights |
| `lumex-mint-deep` | `#3F7A3F` | High-contrast small text, links, and icons on light/mint-soft surfaces |
| `lumex-success` | `#4A9B6E` | Semantic success badges, in-stock indicators |
| `lumex-warning` | `#D97706` | Semantic warning banners & low-stock alerts only |
| `lumex-error` | `#C4453A` | Errors, destructive actions |
| `lumex-info` | `#3B7EA1` | Informational callouts & confirmed order status |

### Gradients
| Utility | Value | Usage |
| :--- | :--- | :--- |
| `bg-lumex-mint-grad` | `linear-gradient(180deg, #6BAF6B, #5A9A5A)` | Primary CTA buttons |
| `bg-lumex-mint-soft-grad` | `linear-gradient(180deg, #E8F1E8, #D4E8D4)` | Soft highlight panels |
| `bg-lumex-white-grad` | `linear-gradient(180deg, #FAFAF8, #F4F1EC)` | Hero backdrop |
| `bg-lumex-dark-grad` | `linear-gradient(180deg, #1F1F1D, #2A2A26)` | Dark editorial CTA banner |

### Contrast & Accessibility Rules for Mint
- `#6BAF6B` (`lumex-mint`) on `#FAFAF8` (`lumex-white`) has ~3.2:1 contrast — **never use raw `text-lumex-mint` for small body text or links**.
- **Buttons / CTAs**: `bg-lumex-mint` / `bg-lumex-mint-grad` must pair with `text-lumex-graphite` (`#1F1F1D`) for high legibility (~7:1 contrast).
- **Large Icons & Bold UI Text**: Raw `#6BAF6B` as foreground is allowed only for large decorative icons (`≥18px`), bold UI accents (`≥14px`), or dark backgrounds (`bg-lumex-dark-grad`).
- **Small Text, Links & Badges**: Use `text-lumex-mint-deep` (`#3F7A3F`, ≥4.5:1) on `#FAFAF8`, `#FFFFFF`, `#F4F1EC`, or `#D4E8D4`.
- **Focus Rings**: Mint 2px offset rings (`focus-visible:ring-2 focus-visible:ring-lumex-mint focus-visible:ring-offset-2`) on every interactive element.

---

## 3. Typography Scale v2
| Utility Class | Font Family | Size / LineHeight | Letter Spacing | Weight | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `text-eyebrow` | Inter | 12px / 1.4 | 0.12em | 500 (Uppercase) | Section category labels, eyebrows |
| `text-caption` | Inter | 13px / 1.5 | normal | 500 | Metadata, badges, footers |
| `text-small` | Inter | 14px / 1.55 | normal | 400 | UI labels, table cells, form inputs |
| `text-body` | Inter | 16px / 1.65 | normal | 400 | Paragraphs, descriptions |
| `text-lead` | Inter | 18px / 1.6 | normal | 400 | Subtitles, intro paragraphs |
| `text-h3` | Manrope | 24px / 1.3 | -0.01em | 600 | Card titles, subsection headings |
| `text-h2` | Manrope | 36px / 1.2 | -0.02em | 700 | Section headers |
| `text-h1` | Manrope | 48px / 1.1 | -0.02em | 700 | Page titles, major banners |
| `text-display` | Manrope | 72px / 1.05 | -0.03em | 800 | Hero titles |
| `text-display-xl`| Manrope | 96px / 1.0 | -0.03em | 800 | Desktop hero headlines |
| `text-price` | JetBrains Mono | 18px / 1.3 | normal | 500 | Product pricing |
| `text-price-lg` | JetBrains Mono | 24px / 1.2 | normal | 500 | Featured pricing & order totals |

---

## 4. Shadows & Radii
- **Radii**: `sm` (8px), `md` (12px), `lg` (16px — standard cards), `xl` (24px), `2xl` (32px / `.lumex-mask`), `lg-mask` (48px / `.lumex-mask-lg`), `pill` (999px).
- **Shadows**:
  - `shadow-soft`: `0 1px 2px rgba(31,31,29,0.04)`
  - `shadow-card`: `0 4px 16px rgba(31,31,29,0.06), 0 1px 2px rgba(31,31,29,0.04)`
  - `shadow-hover`: `0 12px 32px rgba(31,31,29,0.10), 0 2px 4px rgba(31,31,29,0.04)`
  - `shadow-float`: `0 24px 48px rgba(31,31,29,0.12)`
  - `shadow-card-highlight`: `inset 0 1px 0 rgba(255,255,255,0.5)`

---

## 5. Signature Elements
- **`<Spark />`**: 4-point star SVG in mint (`#6BAF6B`). Used in logo, active nav, discount badges, editorial eyebrows, footer, and `<SparkSpinner />`.
- **`<GrainOverlay />`**: Inline SVG fractal noise (`opacity: 0.025–0.04`) for hero, dark CTA banner, auth sand backdrop, and footer.
- **`<LineAccent />`**: 24px × 2px mint bar with entrance width animation (`0 → 24px`).
- **`<EditorialHeader />`**: Unified header component for eyebrow, line accent, H1/H2 title, lead subtitle, and optional action slot.
- **`.lumex-mask` / `.lumex-mask-lg`**: 32px / 48px rounded container masks reserved exclusively for the hero image and category cards.
- **Editorial Numbering**: Mono `01 / 02 / 03` badges in Why LUMEX value cards.

---

## 6. Motion System (`src/lib/motion.ts`)
- **Timing & Curve**: `200–400ms` transitions using `LUMEX_EASE = [0.22, 1, 0.36, 1]`.
- **Core Variants**:
  - `pageTransition`: opacity `0→1`, y `4→0` (`300ms`).
  - `fadeUp` / `fadeUpSmall`: scroll-triggered (`<Reveal />`) and hero entrance (`400ms` / `300ms`).
  - `staggerContainer` / `staggerItem`: `50ms` child stagger (`<StaggerList />`).
  - `scaleIn`: confirmation/badge pop (`250ms`).
  - `imageReveal`: opacity `0→1`, scale `1.02→1` (`400ms`).
  - `hoverLift` (`y: -2`, `250ms`) & `pressEffect` (`scale: 0.98`, `100ms`).
  - `accordionVariant`: height `0→auto` (`250ms`).
- **Reduced Motion**: Every variant passes through `useLumexVariants()` / `useLumexReducedMotion()` so `prefers-reduced-motion: reduce` sets durations to `0` and disables decorative float, parallax, shimmer, and continuous rotations.

---

## 7. Do / Don't
- **Do** use a single accent (`lumex-mint`) paired with warm neutrals; keep semantic tokens (`success`, `warning`, `error`, `info`) strictly for status/alerts.
- **Do** pair `bg-lumex-mint` buttons with `text-lumex-graphite`, and `text-lumex-mint-deep` for small links/labels.
- **Do** prefer layered `shadow-card` / `shadow-hover` over heavy outlines, and keep `<FieldWrapper />` labels always visible.
- **Don't** re-introduce amber tokens or `#E8A33D` anywhere in components or stylesheets.
- **Don't** apply `.lumex-mask` outside hero/category media or add grain to admin/account/legal reading surfaces.
- **Don't** hardcode user-facing copy outside `src/lib/i18n.ts` (`hy` + `ru`).
