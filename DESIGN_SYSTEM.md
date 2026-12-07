# LUMEX Design System v5.0 (Modern SaaS Sage Emerald)

## 1. Design Philosophy
Modern SaaS clarity (Linear / Stripe / Vercel / Notion) applied to a clean, airy e-commerce storefront and operations console:
- **Light, Airy Canvas**: Soft stone canvas (`#F7F8F6`), crisp pure-white elevated surfaces (`#FFFFFF`), muted sage-stone fills (`#F1F4F1`), and hairline borders (`#E4E9E5` / `#CBD4CE`).
- **Dark Accent Restraint**: `obsidian-900` (`#0E1512`) is reserved for the Footer, ONE dark CTA band on Home, and the photographic campaign surfaces added in §7 (hero slide scrims, discount pills). Navigation, product cards, category tile copy and the admin sidebar stay clean and light.
- **Sage Emerald Identity**: `emerald-600` (`#1F9D6B`) primary brand fill, `emerald-700`/`emerald-800` (`#126946`, intentionally identical) hover, CTA and high-contrast text links, `emerald-50` (`#E8F6EF`) and `emerald-100` (`#CFEDDF`) soft tints.
- **Unified Rounding**: `6px` (`rounded-checkbox` — compact checkboxes), `12px` (`rounded-control` — inputs, buttons, switches), `20px` (`rounded-card` — product/KPI/section cards), `28px` (`rounded-hero` — hero band, CTA band, modals/drawers, footer top), `9999px` (`rounded-full` — pills, chips, badges, avatars).
- **3-Level Diffused Shadows**: `shadow-1` (`0 1px 2px rgba(14,21,18,.05)`), `shadow-2` (`0 6px 20px -6px rgba(14,21,18,.10)`), `shadow-3` (`0 24px 48px -16px rgba(14,21,18,.18)`).

---

## 2. Color Tokens (WCAG AA Verified)
| Token Name | CSS Variable | Hex Value | Role / Contrast |
| :--- | :--- | :--- | :--- |
| `bg-page` | `--bg-page` | `#F7F8F6` | Page background canvas |
| `surface` | `--surface` | `#FFFFFF` | Cards, panels, sticky header, admin sidebar |
| `surface-muted` | `--surface-muted` | `#F1F4F1` | Subtle wells, image mats, table headers, announcement strip |
| `border` | `--border` | `#E4E9E5` | Default 1px card/panel/row borders |
| `border-strong` | `--border-strong` | `#CBD4CE` | Input borders & interactive hover borders |
| `emerald-600` | `--emerald-600` | `#1F9D6B` | Primary brand fill & accent |
| `emerald-700` | `--emerald-700` | `#126946` | Primary hover fill (intentionally mirrors `emerald-800`; AA-verified green text on white, `6.7:1`) |
| `emerald-800` | `--emerald-800` | `#126946` | AA-verified text inside `emerald-50` / `emerald-100` pills (`6.1:1`) |
| `emerald-900` | `--emerald-900` | `#0C4F35` | Deep green text on `emerald-50` / `emerald-100` tints |
| `emerald-500` | `--emerald-500` | `#2BB87E` | Soft gradient stop, radial glow & focus ring |
| `emerald-400` | `--emerald-400` | `#4DBF8C` | Gradient mid-stop (dark bands only) |
| `emerald-300` | `--emerald-300` | `#7ED0A7` | Decorative stroke on dark surfaces only |
| `emerald-200` | `--emerald-200` | `#A9DFC4` | Tinted borders around `emerald-50` surfaces |
| `emerald-100` | `--emerald-100` | `#CFEDDF` | Active pill highlight & soft progress track |
| `emerald-50` | `--emerald-50` | `#E8F6EF` | Subtle mint wash for icon circles & active sidebar pill |
| `ink` | `--ink` | `#0E1512` | Primary copy & headings (`18.5:1` on surface) |
| `ink-muted` | `--ink-muted` | `#4A5651` | Secondary copy, metadata & labels (`7.6:1` on surface) |
| `ink-subtle` | `--ink-subtle` | `#7A8781` | Decorative icons, placeholders & dark-surface secondary copy (`4.9:1` on `obsidian-900`; only `3.7:1` on white — never for light-surface body copy) |
| `obsidian-900` | `--obsidian-900` | `#0E1512` | Footer & single dark CTA band only |
| `status-success` | `--status-success` | `#1F9D6B` | Success indicator |
| `status-success-soft` | `--status-success-soft` | `#E8F6EF` | Soft success banner / badge surface |
| `status-warning` | `--status-warning` | `#D98A1B` | Warning indicator |
| `status-warning-soft` | `--status-warning-soft` | `#FEF5E6` | Soft warning banner / badge surface |
| `lumex-warning-text` | `--lumex-warning-text` | `#8A530B` | AA-verified warning text on `status-warning-soft` |
| `status-danger` | `--status-danger` | `#991B1B` | Danger / error indicator (`8.3:1` with white; below AA on dark surfaces — use `lumex-error-on-dark` there) |
| `status-danger-soft` | `--status-danger-soft` | `#FDECEC` | Soft error banner / badge surface |
| `lumex-error-text` | `--lumex-error-text` | `#A82828` | AA-verified error text on `status-danger-soft` |
| `lumex-error-on-dark` | `--lumex-error-on-dark` | `#F2A6A6` | AA-verified error text on `obsidian-900` surfaces (`9.5:1`) |
| `status-info` | `--status-info` | `#3B82F6` | Info indicator |
| `status-info-soft` | `--status-info-soft` | `#EFF6FF` | Soft info banner / badge surface |
| `lumex-info-text` | `--lumex-info-text` | `#1D4ED8` | AA-verified info text on `status-info-soft` |

---

## 3. Typography Scale
| Scale Token | Font Family | Desktop / Mobile Size | Line-Height / Tracking | Weight | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `text-h1` | Manrope | `48–52px` / `32–36px` (`clamp(2rem,3.2vw,3.25rem)`) | `1.08` / `-0.02em` | `800` | Hero & Page H1 |
| `text-h2` | Manrope | `32–36px` / `28px` (`clamp(1.75rem,2.4vw,2.25rem)`) | `1.14` / `-0.02em` | `700` | Section headers |
| `text-h3` | Manrope | `22–24px` (`clamp(1.25rem,1.6vw,1.5rem)`) | `1.25` / `-0.02em` | `700` | Subsections & card titles |
| `text-h4` | Manrope | `18px` | `1.35` / `-0.01em` | `700` | Panel & drawer headers |
| `text-lead` | Manrope | `17–18px` | `1.6` / `normal` | `400` | Subtitle & hero copy |
| `text-body` | Manrope | `15–16px` | `1.6` / `normal` | `400/500` | Body copy |
| `text-small` | Manrope | `14px` | `1.5` / `normal` | `500` | Controls, inputs, table rows |
| `text-caption` | Manrope | `13px` | `1.45` / `normal` | `500` | Metadata, badges, helper text |
| `text-micro` | Manrope | `11px` | `1.35` / `0.01em` | `500` | Count badges, chips, table-head uppercase labels, timestamps |
| `text-price` | Manrope (`tabular-nums`) | `18px` / `24px` (`text-price-lg`) | `1.2` / `-0.01em` | `700` | All product & cart prices |
| `text-metric` | Manrope (`tabular-nums`) | `18–26px` (`clamp(1.125rem,2.2vw,1.625rem)`) | `1.12` / `-0.02em` | `800` | KPI/stat figures only (admin dashboard, account stats) |
| `text-display` | Manrope | `34–56px` (`clamp(2.125rem,3.5vw,3.5rem)`) | `1.08` / `-0.02em` | `800` | Storefront hero headline only — never inside admin |
| `text-hero` | Manrope | `40–48px` | `1.12` / `-0.02em` | `800` | Compact homepage hero at md+; mobile uses `text-h2` |
| `text-section` | Manrope | `24–32px` | `1.2` / `-0.02em` | `700` | Compact homepage section headings |
| `text-overline` | Manrope | `12px` | `1.4` / `0.08em` | `600` | Uppercase eyebrow & table-column labels (never combined with `tracking-wider` twice) |
| `font-mono` | JetBrains Mono | `12–13px` (`tabular-nums`) | `1.4` / `normal` | `500` | Strictly SKU, `internalCode`, order IDs |

---

## 4. Radii, Shadows & Motion
- **Container**: `.lumex-container` (`width:100%`, `max-width:1360px`, centered) with fluid side padding `clamp(16px, 2.5vw, 32px)` (`16px` xs, `20px` sm, `24px` md/lg, `32px` xl+). Never re-declare a bespoke `max-w-*` container.
- **Focus**: every interactive element shows a `2px` `emerald-600` outline with `2px` offset (`:focus-visible`) unless it opts into a component-level `focus-visible:ring-*`; focus is never suppressed without a replacement indicator.
- **Radii**: `rounded-checkbox` (`6px`), `rounded-control` (`12px`), `rounded-card` (`20px`), `rounded-hero` (`28px`), `rounded-full` (`9999px`).
- **Shadows**: `shadow-1`, `shadow-2`, `shadow-3`, plus `shadow-edge` (`2px 0 6px -2px`) reserved for sticky `DataTable` columns. Never ship `shadow-[…]` arbitrary values in components.
- **Motion (`src/lib/motion.ts`)**: Section fade + `translateY(10px)` (`300ms`, `50ms` stagger), hover lift `2px`, press `scale(0.98)`. Fully disabled under `prefers-reduced-motion: reduce`.
- **Imagery & Scroll**: Images via `<LumexImage />` + `src/lib/studioImages.ts`; scroll via `RouteScrollManager`.

---

## 5. Breakpoint System (Mobile-First)
| Token | Range | Target Devices | Key Behavior |
| :--- | :--- | :--- | :--- |
| `xs` (base) | `0–479px` | Small/standard phones (`320`–`430px`) | 1-col forms, 2-col product/category grids, bottom mobile nav, bottom-sheet filters, sticky mobile CTAs with `safe-bottom-bar`, 16px min input font |
| `sm` | `480–767px` | Large phones, landscape phones (`667x375`), foldables (`600px`) | Phone landscape collapses announcement bar + shrinks sticky bar to `48px`; horizontal snap carousels & collapsible drawers |
| `md` | `768–1023px` | Tablets portrait (`768`, `820`) & compact foldables | 3-col product/category grids, full-width slide-out admin drawer, compact header bar |
| `lg` | `1024–1279px` | Tablets landscape (`1024+`) & small laptops | 4-col storefront grids, sticky catalog sidebar, collapsible admin icon-rail sidebar |
| `xl` | `1280–1535px` | Standard desktops & laptops (`1280`, `1366`, `1440`) | Persistent full admin sidebar (`256px`), desktop mega-menu, two-col checkout |
| `2xl` | `1536px+` | Large desktops & ultrawide (`1920`, `2560`, `3440`) | Centered `1360px` storefront (`1440px` admin) container with generous outer whitespace; no stretched rows; up to 5–6 cols in catalog/category strips |

---

## 6. Component Contracts & Live Styleguide (`/dev/styleguide`)
- **Consolidated Primitives**: `Button`, `Input`, `Textarea`, `Select`, `Checkbox`, `RadioGroup`, `Switch`, `Badge`, `StatusPill` (single source of status/stock/payment tone mapping), `Card`, `Tabs`, `Table`/`DataTable` (supports `comfortable` and `compact` densities), `Dialog`/`Sheet`, `Skeleton` (`lumex-shimmer`), `EmptyState`, `Breadcrumbs`, `Pagination`, `Stepper`, `QuantityStepper` (`44px` coarse-pointer buttons + `tabular-nums`), and `PriceBlock`.
- **No Primitive Re-Declaration**: primitives already own their tokens (`Card` = `rounded-card border-border-subtle bg-surface shadow-1`; `CardTitle` = `font-heading text-h4 font-bold tracking-[-0.01em] text-ink`). Call sites must not repeat those utilities or override the type scale with `text-lg`/`text-base`/`text-xs`/`text-2xl` — if a smaller or larger step is needed, use the nearest scale token (`text-h4`, `text-small`, `text-caption`, `text-micro`, `text-metric`, `text-price-lg`).
- **Page Headers**: `AdminPageHeader` renders the H1 at `text-section` (`24–32px`, balance + `break-words`) with a `max-w-[76ch]` subtitle. The title and action cluster stack by default and only share a row at `2xl` (`2xl:flex-row` + `2xl:ml-auto`), so long Armenian titles never collapse into one-character-per-line columns; there is no enforced `min-w-[16rem]`.
- **Floating Actions**: the contact and chat launchers are `44px` icon-only circles (`title` + `aria-label` for naming) so they never cover a primary CTA such as “Add to cart”. The dock is suppressed on `/cart`, `/checkout`, `/payment-simulator` and `/invoice`, where a sticky primary CTA owns the bottom-right corner; support stays reachable from the header contact link and the footer.
- **Live Verification Route**: Visit `/dev/styleguide` to inspect all component variants, states (default, hover, focus, active, disabled, loading, error), and Armenian/Russian typography side by side.

---

## 7. Campaign Surface Contracts (Workstream 08A)

### 7.1 Home hero composition
| Slot | Contract |
| :--- | :--- |
| Grid | `grid-cols-1 lg:grid-cols-12`, `gap-4 lg:gap-5` (`16px` / `20px`) |
| Carousel | `lg:col-span-9` (`75%`) when a daily offer is present, `lg:col-span-12` when the offer is hidden (4/12 columns stay reserved for the offer by the same `gap-5`, so the offer occupies `25%` minus one gap) |
| Daily offer | `lg:col-span-3`, `lg:h-[440px]` so both columns share one height |
| Height | `h-[420px] sm:h-[430px] lg:h-[440px]` — inside the allowed 400–460px band |
| Geometry | `rounded-hero` (`28px`) on both surfaces, `shadow-2`, `overflow-hidden`; no inner frames or nested cards |

### 7.2 Hero scrim recipe
Overlay intensity is an admin value (`overlayIntensity`, `0–92` → alpha `0–0.92`). The scrim is built from **token gradients plus a single inline `opacity`**, never from interpolated colour strings:

| Text theme | Bottom scrim | Side scrim |
| :--- | :--- | :--- |
| `light` (white copy) | `bg-gradient-to-t from-obsidian-900 via-obsidian-900/70 to-transparent` | `bg-gradient-to-r from-obsidian-900 via-obsidian-900/60 to-transparent` |
| `dark` (ink copy) | `bg-gradient-to-t from-white via-white/70 to-transparent` | `bg-gradient-to-r from-white via-white/60 to-transparent` |

Side scrim opacity is `min(0.94, intensity + 0.16)`; bottom scrim opacity is the intensity itself. Any new overlay must reuse a registered token gradient — `rgba()`/`hsl()` literals are rejected by `check:guards`.

### 7.3 Photographic product card
| Property | Contract |
| :--- | :--- |
| Surface | `rounded-card bg-surface shadow-1 ring-1 ring-border-subtle`; hover `-translate-y-1 shadow-3` over `300ms ease-out`. No full border and no nested frame around the photo |
| Image well | `aspect-square bg-surface-muted`, photo `fit="contain"` with `p-2.5 sm:p-3` (product fills ~85–90% of the mat), hover `scale-[1.04]` over `300ms` |
| Alternate photo | Cross-fades only when a genuine second image exists; suppressed under reduced motion |
| Brand | `text-micro font-semibold uppercase tracking-wide text-ink-muted` (single restrained label) |
| Title | 2 lines, `min-h-[2.75rem]`, `text-body` heading, `hover:text-emerald-800` |
| Badge | One discount pill max: `rounded-full bg-obsidian-900/90 text-white` + `backdrop-blur-sm` |
| Actions | Wishlist / compare are `36px` circles (`44px` on coarse pointers) on `bg-surface/85` with `shadow-1`; compare-selected uses `bg-emerald-800 text-white` |
| Price + ATC | Price block `min-h-14` above a `44px` full-width emerald button, both pinned to the card bottom (`mt-auto`) so every card in a row aligns |
| Grid | 4 per row at `lg`+, 2 per row below `md` (`grid-cols-2 md:grid-cols-3 lg:grid-cols-4`) |

### 7.4 Category tile
`aspect-[4/3]` photography inside `rounded-card` + `ring-1 ring-border-subtle`, hover lift `4px` and image `scale-[1.05]` over `300ms`. Legibility comes from a fixed token scrim `from-obsidian-900/85 via-obsidian-900/25`; the title is `text-body md:text-h4` in white and the trailing arrow is a `36px` white-translucent circle that inverts to white-on-obsidian on hover. Categories without artwork fall back to `bg-surface-muted` + a Lucide `Wrench` glyph — never to another category's photograph.

### 7.5 Motion additions (WS08A)
| Element | Duration | Easing | Reduced motion |
| :--- | :--- | :--- | :--- |
| Hero crossfade / slide | `600ms` | `ease-out` | Crossfade removed, slide jump cut |
| Card + category hover lift | `300ms` | `ease-out` | Lift disabled, shadow stays |
| Product image zoom | `300ms` | `ease-out` | Zoom disabled |
| Icon button / link colour | `150ms` | default | unchanged |
| Autoplay interval | `6000ms` default (admin `0` disables) | — | Autoplay always off |

### 7.6 Campaign photography spec
| Slot | Desktop | Mobile | Notes |
| :--- | :--- | :--- | :--- |
| Hero slide | `2400×1100` (≥`1800×825` minimum) | `1080×1350` | Separate mobile artwork; uploads go through the media library (≤ 2 MB per file) and are re-encoded by `LumexImage` |
| Daily offer | `1200×900` | same | Product-led studio shot, no baked-in text |
| Category tile | `1200×900` (`4:3`) | same | One distinct photograph per category |
| Product card | `1200×1200` | same | Neutral background, product centred with 5–8% breathing room |


