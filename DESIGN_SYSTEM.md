# LUMEX Design System v3.1 (Aesop × Hilti Architectural Editorial)

## 1. Design Philosophy
Calm, precise, high-contrast retail architecture balancing museum editorial restraint with industrial toolmaking precision:
- **60 / 30 / 10 Material Allocation**: Warm museum alabaster canvas (`#FAF9F5`, 60%), structured neutral stone surfaces and hairline dividers (`#F1EFE7` / `#E2DED4`, 30%), and restrained obsidian/sage emerald action anchors (`#121210` / `#5B9E62` / `#24592B`, 10%).
- **Single-Elevation Depth**: Crisp `1px` hairline borders (`--lumex-mist`) paired with a strict **3-level shadow hierarchy** (`shadow-soft`, `shadow-card`, `shadow-hover`).
- **Editorial Serif + Precision Sans + Tabular Mono (2+1 Stack)**: High-contrast display serif headings (`Cormorant Garamond` + `Noto Serif Armenian`), clean geometric UI/body (`Manrope` + `Noto Sans Armenian`), and `JetBrains Mono` (`tabular-nums`) reserved for prices, SKUs, internal codes, order IDs, and editorial indices.
- **Zero-Pill & Anti-Slop Discipline**: No static metadata capsules, no decorative pulsing dots, no hardcoded component hex values, and guaranteed `44px` minimum mobile touch targets.

---

## 2. Color Tokens (WCAG AA Verified)
| Token Name | CSS Variable | Hex Value | Contrast / Role |
| :--- | :--- | :--- | :--- |
| `lumex-white` | `--lumex-white` | `#FAF9F5` | Primary page canvas (warm alabaster) |
| `lumex-sand` | `--lumex-sand` | `#F1EFE7` | Secondary surface, image mat, subtle strip |
| `lumex-mist` | `--lumex-mist` | `#E2DED4` | Hairline 1px borders, dividers, subtle outlines |
| `lumex-graphite` | `--lumex-graphite` | `#121210` | Deep obsidian primary ink, headings, dark CTAs (`>16:1` on alabaster) |
| `lumex-stone` | `--lumex-stone` | `#595952` | Secondary neutral copy, captions, labels (`~6.8:1` AA on alabaster) |
| `lumex-silver` | `--lumex-silver` | `#8E8E85` | Muted placeholders, disabled text, quiet index marks |
| `lumex-mint` | `--lumex-mint` | `#5B9E62` | Confident sage emerald accent, active spark, primary mint fills |
| `lumex-mint-hover` | `--lumex-mint-hover` | `#48864E` | Hover fill for sage emerald surfaces |
| `lumex-mint-soft` | `--lumex-mint-soft` | `#E3EFE4` | Active navigation tint & soft focus washes |
| `lumex-mint-deep` | `--lumex-mint-deep` | `#24592B` | High-contrast AA sage text/icons on light surfaces (`~7.4:1` on alabaster) |
| `lumex-brass` | `--lumex-brass` | `#A68B55` | Subtle architectural hairline details |
| `lumex-success` / `-text` | `--lumex-success` / `-text` | `#337D53` / `#1F5436` | Semantic success indicator & AA badge ink |
| `lumex-warning` / `-text` | `--lumex-warning` / `-text` | `#B86A11` / `#7C4306` | Semantic warning alert & AA badge ink |
| `lumex-error` / `-text` | `--lumex-error` / `-text` | `#B3382D` / `#83241B` | Semantic error state & AA badge ink |
| `lumex-info` / `-text` | `--lumex-info` / `-text` | `#2E6A87` / `#1E4B63` | Semantic info callout & AA badge ink |

### Interactive State Tokens
- **Focus Ring**: `--ring` (`#24592B` high-contrast sage on light UI, `#5B9E62` on dark obsidian chrome): `focus-visible:ring-2 focus-visible:ring-lumex-mint-deep focus-visible:ring-offset-2 focus-visible:ring-offset-lumex-white`.
- **Hover / Active**: Subtle `-1px` lift or `lumex-sand` tint (`duration-200`), `active:scale-[0.98]`, disabled `opacity-50 cursor-not-allowed`.

---

## 3. Typography Scale
| Scale Token | Font Family | Size / Line-Height | Tracking | Weight | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `text-display-xl` | Serif | `5.75rem` / `0.98` | `-0.03em` | `600` | Feature display banners |
| `text-display` | Serif | `4.5rem` / `1.02` | `-0.03em` | `600` | Storefront hero headline |
| `text-h1` | Serif | `3.25rem` / `1.08` | `-0.025em` | `600` | Page titles |
| `text-h2` | Serif | `2.25rem` / `1.16` | `-0.02em` | `600` | Section headers |
| `text-h3` | Serif | `1.5rem` / `1.28` | `-0.015em` | `600` | Card titles, subsections |
| `text-h4` | Sans (`Manrope`) | `1.125rem` / `1.35` | `-0.01em` | `600` | Compact panel/form titles |
| `text-lead` | Sans | `1.125rem` / `1.65` | `normal` | `400` | Editorial intro paragraphs |
| `text-body` | Sans | `1rem` / `1.65` | `normal` | `400` | Body copy (`65–75ch` max measure) |
| `text-small` | Sans | `0.875rem` / `1.55` | `normal` | `400` | Form fields, controls, table rows |
| `text-caption` | Sans | `0.8125rem` / `1.5` | `normal` | `500` | Metadata, helper notes |
| `text-eyebrow` / `text-overline` | Sans | `0.6875rem` / `1.4` | `0.18em` | `600` | Uppercase section eyebrows |
| `text-price` / `text-price-lg` | `JetBrains Mono` | `1.125rem` / `1.5rem` | `normal` | `600` | Prices, SKUs, `internalCode`, order IDs (`tabular-nums`) |

---

## 4. Layout, Spacing, Radii & Elevation
- **Spacing Scale**: Strict 4/8 grid (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px`, `96px`).
- **Containers**: Storefront `max-w-[1320px] px-4 sm:px-6`; Admin `max-w-[1440px] px-4 sm:px-6 lg:px-8`.
- **Radii**: `sm` (`6px`), `md` (`10px`), `lg` (`14px`), `xl` (`20px`), `2xl` (`28px` / `.lumex-mask-lg`), `pill` (`999px` interactive switches only).
- **Shadow Hierarchy (3 Levels Max)**:
  1. `shadow-soft` — hairline tactile inset + micro drop for inputs, secondary buttons, controls
  2. `shadow-card` — resting elevation for gallery cards, buy box, checkout summary, toasts
  3. `shadow-hover` / `shadow-float` — single elevated hover/modal/hero frame tier

---

## 5. Motion, Imagery & Route Scroll Contracts
- **Motion**: Defined strictly in `src/lib/motion.ts` (`200–350ms`, `LUMEX_EASE`) + `<MotionConfig reducedMotion="user">`. OS `prefers-reduced-motion: reduce` disables all Framer Motion and CSS animations.
- **Imagery**: All product, category, and brand photos render exclusively via `<LumexImage />` + `src/lib/studioImages.ts` (`referrerPolicy="no-referrer"`, token-based `.lumex-fallback-surface` fallback).
- **Scroll Behavior**: Centralized in `src/components/common/RouteScrollManager.tsx` (`PUSH` resets cleanly to `(0, 0)`, `POP` restores history position, filter `?query` updates keep position, `scroll-padding-top` clears sticky headers).
