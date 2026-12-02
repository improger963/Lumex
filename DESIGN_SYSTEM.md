# LUMEX Design System v3 (Luxury Architectural Editorial + Obsidian & Sage Palette)

## 1. Design Philosophy
LUMEX embodies curated architectural luxury for professional hardware:
- **Editorial Authority**: High-contrast serif display headings (`Cormorant Garamond` + `Noto Serif Armenian`) paired with geometric precision body copy (`Manrope` + `Noto Sans Armenian`) and tabular numeric readouts (`JetBrains Mono`).
- **Material Palette**: Warm alabaster (`#FAF9F6`), architectural sand (`#F2EFE8`), hairline mist (`#E3DFD6`), deep obsidian (`#151513`), muted sage emerald (`#63A668` / `#2D6332`), and subtle champagne brass accents (`#B89B64`) reserved strictly for hairline architectural details.
- **Single-Elevation Specular Depth**: Crisp `1px` hairline borders paired with specular top edge highlights (`.lumex-specular`) and ambient gallery shadows (`shadow-card`, `shadow-hover`, `shadow-float`).
- **Zero-Pill Discipline**: Sharp architectural `rounded-sm` tags replace pill clutter across static badges, filter chips, and tab counters.
- **Signature Elements**: The LUMEX 4-point Spark (`<Spark />`), subtle tactile Grain overlays (`<GrainOverlay />`), Editorial Numbering (`01`–`08`), and Sage Line Accents (`<LineAccent />`).

---

## 2. Color Tokens & Gradients
| Token Name | Hex Code / Value | Usage |
| :--- | :--- | :--- |
| `lumex-white` | `#FAF9F6` | Page canvas, warm museum alabaster |
| `lumex-sand` | `#F2EFE8` | Secondary recessed surfaces, image mats, KPI tiles |
| `lumex-mist` | `#E3DFD6` | Hairline borders, dividers, subtle outlines |
| `lumex-graphite` | `#151513` | Deep obsidian primary text, headings, primary CTAs |
| `lumex-stone` | `#5E5E57` | Secondary text, captions, metadata |
| `lumex-silver` | `#9A9A91` | Placeholders, disabled states, quiet index labels |
| `lumex-mint` | `#63A668` | Sage emerald primary accent, spark, active indicators |
| `lumex-mint-hover`| `#4F8F54` | Hover state for sage actions |
| `lumex-mint-soft` | `#E3EFE4` | Active nav items, soft highlights |
| `lumex-mint-deep` | `#2D6332` | High-contrast small text, links, and icons on light surfaces |
| `lumex-brass` | `#B89B64` | Subtle architectural hairline details & curated accents |
| `lumex-success` | `#3B875B` | Semantic success badges, in-stock indicators |
| `lumex-warning` | `#B87A14` | Semantic warning banners & low-stock alerts only |
| `lumex-error` | `#B83B30` | Errors, destructive actions |
| `lumex-info` | `#2E6D8C` | Informational callouts & confirmed order status |

### Gradients & Surfaces
| Utility | Value | Usage |
| :--- | :--- | :--- |
| `bg-lumex-dark-grad` | `linear-gradient(155deg, #1E1E1B 0%, #11110F 100%)` | Obsidian CTAs, Footer, Admin rail, Concierge banner |
| `bg-lumex-mint-grad` | `linear-gradient(180deg, #63A668, #4F8F54)` | Sage emerald primary accents |
| `bg-lumex-mint-soft-grad` | `linear-gradient(180deg, #EEF5EE, #E3EFE4)` | Soft highlight panels |
| `bg-lumex-white-grad` | `linear-gradient(180deg, #FAF9F6 0%, #F2EFE8 100%)` | Hero & elevated editorial backdrop |
| `.lumex-specular` | Hairline border + `inset 0 1px 0 rgba(255,255,255,0.85)` | Gallery cards, buy box, checkout summary, admin KPIs |

---

## 3. Typography Scale (2+1 Stack)
- **Display Serif (`font-serif`)**: `'Cormorant Garamond', 'Noto Serif Armenian', Georgia, serif` — Hero titles, editorial headers, page H1/H2 headings, product titles, brand quotes.
- **UI & Body Sans (`font-sans` / `font-heading`)**: `'Manrope', 'Noto Sans Armenian', sans-serif` — Navigation, body copy, labels, forms, table cells.
- **Tabular Mono (`font-mono`)**: `'JetBrains Mono', monospace` — SKUs, internal codes, AMD prices, order IDs, editorial indices (`01`, `02`).

---

## 4. Verification & Contrast Rules
- Primary action buttons use `variant="obsidian"` (`bg-lumex-dark-grad text-white`) for maximum executive contrast and visual restraint.
- Any small sage-tinted text/icons on `#FAF9F6`, `#FFFFFF`, or `#F2EFE8` must use `text-lumex-mint-deep` (`#2D6332`, ≥4.5:1 WCAG AA).
- All seeded placeholder URLs resolve coherently through `/src/lib/studioImages.ts` inside `<LumexImage />` with a framed blueprint + Spark fallback on error.
