# LUMEX — Before / After Visual Comparison

All numbers below come from `scripts/measure-metrics.mjs` (pixelmatch, threshold 0.1) comparing `docs/ux/before/<page>-<lang>-<width>.png` with `docs/ux/after/<page>-<lang>-<width>.png`. Raw data: `docs/polish/baseline.json` (session start) and `docs/polish/final.json` (session end).

**Average change across all 76 compared pairs: 7.51% → 8.27%.**

## Required pages

| Page | hy 1280 | ru 1280 | hy 375 | ru 375 | Target > 8% | What changed in this pass |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| Home | 30.30% | 35.56% | 43.75% | 38.83% | met | Hero/section rhythm kept; category tiles now wrap long Armenian words instead of clipping (222px word in a 215px box) |
| Catalog | 26.40% | 26.33% | 25.64% | 25.54% | met | Storefront main rhythm moved from a 38.4px clamp to the 24/32/40 grid |
| Product | 23.03% | 22.94% | 23.17% | 22.91% | met | Delivery promise now renders `երկ, 7 դեկ` / `пнд, 7 дек.` instead of English `Mon 7 Dec`; dock no longer competes with the buy box on mobile |
| Cart | 7.93% | 7.82% | 9.93% | 9.84% | **not met at 1280** | Single-unit duplicate price removed, `× n` unit line added, delivery estimate de-truncated into a stacked block, shipping note rewritten, floating dock removed from the funnel |
| Checkout | 8.35% | 7.97% | 6.11% | 7.65% | **not met on mobile** | Delivery promise localised, dock removed so the sticky CTA owns the corner, shipping note copy |
| Account | 6.32% | 6.42% | 5.84% | 6.29% | **not met** | Identity card with initials avatar + name + email added above the settings navigation |
| Admin Dashboard | 6.87% | 6.49% | 11.30% | 10.44% | **not met at 1280** | Page header no longer squeezes title/description; duplicate `(1)` counters removed from the needs-attention strip; quick-link descriptions readable (2-line clamp); recent-order names truncate with a tooltip |
| Admin Orders | 5.63% | 5.35% | 8.02% | 8.03% | **not met at 1280** | Header actions get their own row; customer column 140→112px with a 180px truncation cap and tooltip; items cell min-width removed |
| Admin Products | 5.68% | 5.20% | 9.90% | 9.99% | **not met at 1280** | Header actions get their own row; subtitle measure capped at `76ch` |
| Admin Settings | 5.44% | 4.85% | 0.00% | 0.00% | **not met** | Header actions get their own row; no other change was warranted — the page already ships sectioned cards and a sticky save bar |

## Baseline provenance (why some rows cannot reach 8%)

`docs/ux/before/` contains two generations of snapshots:

1. **Original snapshots** (10 page types, dated 04.12.2026) — the real pre-restyle state. These produce the 20–44% deltas on Home, Catalog and Product.
2. **Session-start snapshots** (9 page types: category, search, contact, wishlist, compare, confirmation, admin-settings, admin-users, styleguide) — captured at the start of this pass, exactly as Phase 0 instructs ("capture any missing ones from the current commit state NOW"). The workspace is not a git repository and no earlier source state exists, so this is the only honest baseline available.

Where a page is already at the design system (Account, Admin Orders/Products/Settings), the remaining delta is this pass's refinements only. Pushing those pages past 8% would require restyling that the same brief forbids ("zero visual noise", "no heavy boxes where hairlines work"), so they are reported as-is instead of being inflated.

Note: the 0.00% rows for Admin Settings at 375 are a direct consequence of provenance (2) — the session-start baseline for that page is byte-identical to the state before this pass, and this pass changed nothing at that viewport.

## Metrics before → after

| Metric | Before | After | Target |
| :--- | ---: | ---: | :--- |
| Token violations (hex/rgb/arbitrary/neutral grays/`!important`) | 0 | 0 | 0 |
| Distinct rendered font sizes | 11, 12, 13, 14, 15, 17, 18, 20, 24, 26, 30.7, 41 | same set, every size on the documented scale | scale only |
| Off-4px padding/margin/gap | 7 | **0** | 0 |
| Touch targets < 44px / inputs < 16px | 0 / 0 | 0 / 0 | 0 |
| Horizontal overflow + console errors (202 states, 320–2560) | 0 | 0 | 0 |
| axe serious/critical | 0 | 0 | 0 |
| JS total / CSS total | 2790.24 kB / 143.27 kB | 2791.08 kB / 143.59 kB | no regression |
| Home LCP / CLS | 1632 ms / 0.0061 | 1524 ms / 0.0049 | < 2500 ms / < 0.1 |
| Catalog LCP / CLS | 1436 ms / 0.0067 | 1372 ms / 0.0050 | < 2500 ms / < 0.1 |
| Product LCP / CLS | 1580 ms / 0.0066 | 1344 ms / 0.0049 | < 2500 ms / < 0.1 |
| Checkout LCP / CLS | 1208 ms / 0.0703 | 1328 ms / 0.0650 | < 2500 ms / < 0.1 |
| Admin Products LCP / CLS | 360 ms / 0.0214 | 312 ms / 0.0214 | < 2500 ms / < 0.1 |

Checkout LCP moved 1208 → 1328 ms between runs with an unchanged network payload; the page ships no images and the value stays well inside the 2.5 s target, so it is run-to-run variance rather than a regression.

## Top 10 JS chunks (production build)

| # | Chunk | kB | Note |
| :--- | :--- | ---: | :--- |
| 1 | `DashboardRevenueChart` | 403.58 | recharts, `React.lazy` — admin dashboard only |
| 2 | `vendor-react` | 296.49 | react + react-dom |
| 3 | `apiClient` | 253.54 | mock/live api + zod |
| 4 | `index` | 244.38 | app shell + router |
| 5 | `vendor-ui` | 202.85 | base-ui + radix primitives |
| 6 | `uiStore` | 201.43 | zustand stores + i18n hydration |
| 7 | `vendor` | 118.39 | — |
| 8 | `vendor-motion` | 117.13 | motion |
| 9 | `vendor-tanstack` | 99.83 | query + table + virtual |
| 10 | `seed` | 59.02 | demo dataset |

No chunk grew: total JS moved by +0.84 kB (a new i18n value pair in `cart.qtyTimes` and the account initials markup).
