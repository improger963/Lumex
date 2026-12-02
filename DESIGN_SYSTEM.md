# LUMEX Design System v4.0 (Obsidian × Alabaster × Emerald)

## 1. Design Philosophy
Editorial hardware atelier aesthetic balancing museum alabaster surfaces (`#FBF9F4`) with deep obsidian anchors (`#0A0E0D`), crisp emerald primary actions (`#2A7455`), and restrained brass architectural details (`#B08A4A`):
- **60 / 30 / 10 Material Allocation**: Alabaster-50 canvas (`#FBF9F4`, 60%), Alabaster-100 / Obsidian architectural planes & 1px Alabaster-200 hairlines (30%), and Emerald-600/700 primary actions + Brass precision micro-rules (10%).
- **Strict 3-Tier Radius System**: `2px` (`rounded-xs` — inputs, chips, badges), `6px` (`rounded-md` — buttons, cards), `14px` (`rounded-lg` — large feature frames, drawers, modals). No pill-everywhere styling.
- **Strict 3-Level Shadow System**: `shadow-1` (`0 1px 2px rgba(10,14,13,.06)`), `shadow-2` (`0 8px 24px -8px rgba(10,14,13,.14)`), `shadow-3` (`0 24px 60px -20px rgba(10,14,13,.28)`). Prefer `1px` `alabaster-200` borders at rest.
- **Multilingual Editorial Stack (Armenian + Cyrillic + Latin)**: `Cormorant Garamond` + `Noto Serif Armenian` for display/H1–H3, `Manrope` + `Noto Sans Armenian` for UI/body/H4, and `JetBrains Mono` (`tabular-nums`) for prices, SKUs, `internalCode`, order IDs, and indices.

---

## 2. Color Tokens (WCAG AA Verified)
| Token Name | CSS Variable | Hex Value | Role / Contrast |
| :--- | :--- | :--- | :--- |
| `obsidian-950` | `--obsidian-950` | `#0A0E0D` | Top bar, flagship hero, dark CTA band, footer (`18.4:1` vs alabaster-50) |
| `obsidian-900` | `--obsidian-900` | `#111716` | Admin sidebar & secondary dark elevated panels |
| `obsidian-800` | `--obsidian-800` | `#1A2220` | Dark card/button hover surfaces |
| `obsidian-700` | `--obsidian-700` | `#27312E` | Dark borders, dividers, subtle dark rings |
| `alabaster-50` | `--alabaster-50` | `#FBF9F4` | Primary page canvas & light card surface |
| `alabaster-100` | `--alabaster-100` | `#F4F0E7` | Section alt bg, table sticky header, image mats |
| `alabaster-200` | `--alabaster-200` | `#E8E2D4` | Hairline `1px` card/panel borders & row dividers |
| `alabaster-300` | `--alabaster-300` | `#D3CBB8` | Form input borders & active hover outlines |
| `emerald-700` | `--emerald-700` | `#1F5A42` | Primary hover/active fill & high-contrast light-bg links (`7.4:1` AA) |
| `emerald-600` | `--emerald-600` | `#2A7455` | Primary CTA fill (`5.2:1` AA with alabaster-50 ink) |
| `emerald-500` | `--emerald-500` | `#3F8F6C` | Focus rings, active sidebar rail, dark-surface emerald highlights |
| `emerald-100` | `--emerald-100` | `#DCEBE2` | Soft emerald chip/active selection tint |
| `emerald-50` | `--emerald-50` | `#EEF6F1` | Subtle emerald wash |
| `accent-brass` | `--accent-brass` | `#B08A4A` | Tiny details only: overlines on dark, discount badge fill (`6.2:1` AA w/ obsidian-950), rating stars, thin rules |
| `ink` | `--ink` | `#0F1513` | Primary light-mode copy (`17.6:1` on alabaster-50) |
| `ink-muted` | `--ink-muted` | `#5A645F` | Secondary light-mode copy & labels (`5.7:1` AA on alabaster-50) |
| `ink-subtle` | `--ink-subtle` | `#8A938E` | Placeholders, disabled text, dark-surface secondary copy (`6.2:1` on obsidian-950) |
| `status-success` | `--status-success` | `#2A7455` | Semantic success indicator |
| `status-warning` | `--status-warning` | `#B7791F` | Semantic warning indicator |
| `status-danger` | `--status-danger` | `#B4321F` | Semantic danger/error indicator |

---

## 3. Typography Scale
| Scale Token | Font Family | Desktop / Mobile Size | Line-Height / Tracking | Weight | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `text-display` | Serif | `64px` / `40px` (`clamp(2.25rem,4.5vw,4.5rem)`) | `1.05` / `-0.02em` | `500` | Storefront hero headline |
| `text-h1` | Serif | `56px` / `36px` | `1.05` / `-0.02em` | `500` | Page H1 headlines |
| `text-h2` | Serif | `40px` / `28px` | `1.12` / `-0.02em` | `500` | Editorial section headers |
| `text-h3` | Serif | `28px` / `22px` | `1.22` / `-0.015em` | `500` | Subsections & feature card titles |
| `text-h4` | Manrope | `20px` / `18px` | `1.32` / `-0.01em` | `600` | Compact panel & drawer headers |
| `text-lead` | Manrope | `18px` | `1.6` / `normal` | `400` | Editorial subtitle prose |
| `text-body` | Manrope | `16px` | `1.6` / `normal` | `400` | Body copy |
| `text-small` | Manrope | `14px` | `1.5` / `normal` | `400` | Controls, inputs, table rows |
| `text-caption` | Manrope | `13px` | `1.45` / `normal` | `500` | Metadata & helper text |
| `text-overline` | Manrope | `12px` uppercase | `1.4` / `0.14em` | `600` | Overline kickers in emerald-700 or accent-brass |
| `text-price` | JetBrains Mono | `18px` / `24px` (`tabular-nums`) | `1.2` / `normal` | `600` | Prices, SKUs, `internalCode`, order IDs |

---

## 4. Layout, Spacing, Radii & Elevation
- **Container**: `max-w-[1360px]`, horizontal padding `16px` mobile (`px-4`), `24px` desktop (`sm:px-6`).
- **Section Vertical Rhythm**: `56px` mobile (`py-14`), `96px` desktop (`md:py-24`).
- **Grid Gap**: `24px` (`gap-6`).
- **Radii**: `2px` (`rounded-xs`), `6px` (`rounded-md`), `14px` (`rounded-lg`). Zero `rounded-xl` / `rounded-2xl` / pill-everywhere styling.
- **Shadows**: `shadow-1`, `shadow-2`, `shadow-3`. Cards rest flat (`border-alabaster-200`, no shadow) and lift to `shadow-2` on hover.

---

## 5. Motion, Imagery & Scroll Contracts
- **Motion (`src/lib/motion.ts` + `Reveal`)**: Section reveal fade + `translateY(12px)`, `400ms`, `60ms` stagger; card hover `2px` lift; button press `scale(0.98)`; drawer smooth slide. Fully disabled under `prefers-reduced-motion: reduce`.
- **Imagery**: Strictly rendered via `<LumexImage />` + `src/lib/studioImages.ts`.
- **Scroll**: Centralized via `src/components/common/RouteScrollManager.tsx`.
