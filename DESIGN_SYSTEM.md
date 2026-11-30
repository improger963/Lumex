# LUMEX Design System v2 (Editorial Architecture + Soft Mint Palette)

## 1. Design Philosophy
LUMEX Design System v2 embodies "Expensive UI through Precision":
- **Whitespace & Proportion**: Generous vertical rhythm (`section: py-24 md:py-32`), strict grid gaps (`gap-6` to `gap-12`), and centered containers (`max-w-[1280px] px-4 sm:px-6`).
- **Single Accent & Neutrals**: Primary Soft Mint (`#6BAF6B`, `#5A9A5A`, `#D4E8D4`, `#3F7A3F`) paired with sophisticated neutrals (`#FAFAF8` white, `#F4F1EC` sand, `#E8E4DD` mist, `#1F1F1D` graphite, `#6B6B66` stone).
- **Shadows Over Borders**: Soft, layered box-shadows (`shadow-soft`, `shadow-card`, `shadow-hover`, `shadow-float`) replace heavy hard borders.
- **Signature Elements**: The LUMEX Spark (4-point star in mint), Grain textures (`.lumex-grain`), and Mint Line Accents (`<LineAccent />`).

---

## 2. Color Tokens Table
| Token Name | Hex Code / Value | Usage |
| :--- | :--- | :--- |
| `lumex-white` | `#FAFAF8` | Page background, light surfaces |
| `lumex-sand` | `#F4F1EC` | Secondary background, cards |
| `lumex-mist` | `#E8E4DD` | Borders, dividers, subtle outlines |
| `lumex-graphite` | `#1F1F1D` | Primary text, headings, dark UI |
| `lumex-stone` | `#6B6B66` | Secondary text, captions, metadata |
| `lumex-silver` | `#A8A8A2` | Placeholders, disabled states |
| `lumex-mint` | `#6BAF6B` | Brand primary, action highlights, buttons |
| `lumex-mint-hover`| `#5A9A5A` | Hover state for mint actions |
| `lumex-mint-soft` | `#D4E8D4` | Active tags, badge backgrounds, soft highlights |
| `lumex-mint-deep` | `#3F7A3F` | High-contrast text on mint-soft backgrounds |
| `lumex-success` | `#4A9B6E` | Success badges, in-stock indicators |
| `lumex-warning` | `#D97706` | Semantic warning only |
| `lumex-error` | `#C4453A` | Errors, destructive actions |
| `lumex-info` | `#3B7EA1` | Informational callouts |

### Contrast & Accessibility Rules for Mint
- Mint `#6BAF6B` on white `#FAFAF8` has ~3.2:1 contrast (insufficient for small body text).
- **Buttons / CTA**: Mint background (`#6BAF6B`) must use graphite text (`#1F1F1D`) for a ~7:1 contrast ratio.
- **Small Text Links**: Use `--lumex-mint-deep` (`#3F7A3F`) for small interactive links to ensure WCAG AA compliance.
- **Focus Rings**: Mint 2px offset rings are used for accessible keyboard navigation.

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
| `text-price-lg` | JetBrains Mono | 24px / 1.2 | normal | 500 | Featured pricing |

---

## 4. Shadows & Radii
- **Radii**: `sm` (8px), `md` (12px), `lg` (16px - standard cards), `xl` (24px), `2xl` (32px / `lumex-mask`), `lg-mask` (48px / `lumex-mask-lg`), `pill` (999px).
- **Shadows**:
  - `shadow-soft`: `0 1px 2px rgba(31,31,29,0.04)`
  - `shadow-card`: `0 4px 16px rgba(31,31,29,0.06), 0 1px 2px rgba(31,31,29,0.04)`
  - `shadow-hover`: `0 12px 32px rgba(31,31,29,0.10), 0 2px 4px rgba(31,31,29,0.04)`
  - `shadow-float`: `0 24px 48px rgba(31,31,29,0.12)`

---

## 5. Signature Elements
- **`<Spark />`**: 4-point star SVG in mint (`#6BAF6B`). Supports `size`, `className`, and slow rotation animation (`animated`).
- **`<GrainOverlay />`**: Subtle noise overlay (`lumex-grain`) for dark and editorial blocks.
- **`<LineAccent />`**: 24px × 2px mint bar with entrance animation.
- **`<EditorialHeader />`**: Unified header component for title, subtitle, eyebrow, and line accent.
- **`<SparkSpinner />`**: Replaces standard spinners with rotating LUMEX spark in mint.
- **`<Reveal />`**: Scroll-triggered motion container using `whileInView`.
