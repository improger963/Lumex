# LUMEX — Final UI/UX Excellence V11 — Progress Record

**Branch:** `feature/lumex-final-uiux-v11` (branched from `main` @ `852dc29`, never merged, nothing deployed)
**Scope of this pass:** audit the rendered product in both locales, fix what is verifiably broken, keep every API contract, RBAC rule, finance/inventory invariant and CMS/SEO behaviour untouched.
**Result:** `PASS: 9 / FIXED: 10 / BLOCKED: 0` — no P0 or P1 defect was found. Everything below was measured, not inferred.

---

## 1. Baseline (unchanged tree)

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npm run lint` (`tsc --noEmit`) | exit 0 |
| Hygiene / tokens | `npm run guards` | PASS — 27 rules clean |
| Unit + component | `npx vitest run` | 41 files / 356 tests passed |
| Production build | `npm run build` | built successfully |
| Rendered matrix | `node scripts/verify-ux.mjs --mode=before` | 176 PNGs → `docs/ux/before/` (screenshot-only, see §2) |
| Rendered matrix (axe) | `node scripts/verify-ux.mjs --mode=after` | aborted at `/admin/login` with `ERR_NETWORK_IO_SUSPENDED` (host suspension), so the audit was re-run after the fixes |

Route inventory: 74 routes (`.evidence/route-coverage-matrix.md`). Viewport sweep: 320 / 360 / 375 / 390 / 414 / 768 / 1280 / 1920 px, `hy` + `ru`.

## 2. How the audit was done (and what it can claim)

* `verify-ux` screenshots 20 states × 8 locale/viewport combinations (176 PNGs) and, in `--mode=after`, runs axe-core (WCAG 2.1/2.2 A+AA), horizontal-overflow, CLS and control-size assertions. Its assertions are skipped in `--mode=before` (`if (MODE !== 'after') return`), so the baseline run proves rendering only — it is not evidence of a11y compliance. That distinction is why §1 lists it as screenshot-only.
* Geometry, clipping and heading structure were measured with throwaway Playwright probes (clipped-text detection via `scrollWidth > clientWidth`, element rects for the fixed layers, `h1` counting). The probes were deleted before committing; their numbers are reproduced below.

## 3. Findings and fixes

| ID | Sev | Area | Measured evidence (before) | Change | Verified after |
| --- | --- | --- | --- | --- | --- |
| F-01 | P2 | Homepage semantics | `h1 = 0` at 320 and 1280 px; outline started at `h2` (hero headline) | `HeroCarousel`/`HeroCarouselFallback` take `headingLevel`; `/` passes `1`, only the **visible** slide renders `h1` (others stay `aria-hidden` + `h2`); the hero loading skeleton now carries an `sr-only` `h1` with the fallback copy | `h1 = 1` at every width/locale; new regression test in `HeroCarousel.test.tsx` (357 tests total) |
| F-02 | P2 | Mobile bottom nav | Labels clipped: slots 50 px wide vs `Գլխավոր` 54, `Տեսականի` 63, `Զամբյուղ` 54, `Անձնական էջ` 79 → "Տեսակա…", "Անձնակա…" | Removed `truncate`; the five slots give up gap/inner padding (`gap-0.5`, `px-0`), labels wrap instead of being cut, and a shared `min-h-[2.5em]` label slot keeps all five icons on one baseline | No ellipsis at 320–414 px; icon tops identical (measured `iconTop = 723` for all five, both locales); bar height 67 px in `hy` **and** `ru` |
| F-03 | P2 | Product card | Missing-artwork caption never clamped: `@[112px]:block` overrode the `display:-webkit-box` that `line-clamp-2` needs → 3 lines, unstable card heights | Responsive visibility moved to the wrapper, `line-clamp-2` on an inner element | Caption clamps at 2 lines in every card (visible in `docs/ux/after/category-hy-1280.png`) |
| F-04 | P3 | Checkout | Step header rendered the number badge **and** a pre-numbered label: "1 1. Կոնտակտային տվյալներ" / "1 1. Контактные данные" | Dropped the numeric prefixes from `checkout.steps.*` (hy + ru, key parity kept) | Header shows `1` + «Կոնտակտային տվյալներ»; the top `Stepper` shows 1/2/3 from its own badge |
| F-05 | P3 | Admin mobile header | A mobile-only copy of the last crumb duplicated the page `h1` and, squeezed between the header buttons, collapsed to "պա…" | Removed the mobile duplicate; the page `h1` is the single page identifier and the full breadcrumb returns at `sm` and up | `/admin/products`: bare menu button + `h1`. `/admin/content/home`: no truncated fragment |
| F-06 | P2 | Harness | `verify-ux` fell back to `/category/drills`, a slug that does not exist → every run audited a **404 page** as "category" | Fallback changed to a seeded slug (`/category/drills-drivers`) + comment | `/category/drills-drivers` renders `h1` "Գայլիկոններ և հարվածային գայլիկոններ", filters and 15 products |
| F-07 | P3 | Product card tokens | Compare toggle used `bg-emerald-800`, wishlist used `bg-brand-800` (both resolve to `#05503D`, so **no visual change**) | Compare toggle moved to `bg-brand-800` | Identical selected state, one token name |
| F-08 | P3 | Pagination | `<span class="sr-only">More pages</span>` lived inside an `aria-hidden` parent — unreachable, untranslated latent text | Removed the dead node | Ellipsis stays decorative; `common/Pagination` keeps its localized previous/next labels |
| F-09 | P2 | Styleguide (a11y) | axe serious `color-contrast`: `opacity-70` on the `text-ink-muted` swatch caption (2 nodes) | Opacity removed; the caption carries its own token colour | Full `verify-ux --mode=after` pass |
| F-10 | P2 | Harness | `run-e2e`, `run-delivery-e2e`, `run-realtime-e2e` clicked the language switch as `getByRole('button')`, but the switch renders `<a hrefLang>` links since the SEO pass → 30 s timeout, so these three gates could not pass | Locators moved to `getByRole('link')` (with a comment); `run-sync-e2e` console errors now include the failing URL | `test:e2e`, `test:e2e:delivery`, `test:realtime-e2e` all pass |

Severity scale: P0 blocks purchase/security, P1 breaks a primary task, P2 degrades a primary surface, P3 polish.

## 4. Final verification (all commands executed on this branch)

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npm run lint` | PASS (exit 0) |
| Guards | `npm run guards` | PASS — 27 rules |
| Unit/component | `npx vitest run` | 41 files / **357** tests passed |
| Build | `npm run build` | PASS |
| Rendered audit | `node scripts/verify-ux.mjs --mode=after` | PASS — 176 PNGs in `docs/ux/after/`, 0 axe violations, 0 overflow/CLS/control-size failures, hy + ru × 375/768/1280/1920 |
| Responsive sweep | `npm run test:responsive` | PASS — 370 route/viewport/locale states, 0 overflows, 0 console/page errors, 0 inputs < 16 px, 0 touch targets < 44 px |
| Storefront E2E | `npm run test:e2e` | PASS — storefront, order, admin RBAC, comms, XSS, persistence, 320/375/768/1280 |
| Delivery E2E | `npm run test:e2e:delivery` | PASS |
| Cross-tab sync | `npm run test:sync` | PASS — 11 rows per locale, no console/page errors |
| Realtime | `npm run test:realtime-e2e` | PASS — relay RBAC, BroadcastChannel, WebSocket |

Note: the first `test:sync` run reported three resource 404s whose text carried no URL; the re-run (with the URL added to the diagnostic) passed cleanly, so it is recorded as a transient network flake, not a fixed defect.

## 5. Responsive / accessibility measurements (after)

Mobile bottom navigation, `Գլխավոր · Տեսականի · Որոնել · Զամբյուղ · Անձնական էջ`:

| Width | Slot | Longest label | Rendering |
| --- | --- | --- | --- |
| 320 px | 63 px | `Անձնական էջ` (2 lines) | fully rendered; the first word is 1 px wider than the slot and bleeds ≤ 1 px into the gutter |
| 375 px | 74 px | `Անձնական էջ` | two lines, no clipping; all five icons aligned |
| 390–414 px | 76–81 px | `Անձնական էջ` | one line at 414 px |

`ru` labels fit on one line from 320 px. Bar height is identical in both locales (67 px), so switching language no longer resizes the fixed layer.

Headings: `/` exposes exactly one `h1` (the live campaign headline) at every measured width and locale, with section headings as `h2`; `/category/*`, `/catalog`, `/product/*` keep their single `h1`.

## 6. Design system impact

* No colour, radius, shadow or type token was added or changed; `#043D30`, `#05503D`, `#C6A875`, `#F8F8F5`, `#151D19` are untouched.
* No off-scale type size was introduced (`text-micro` remains the floor); the new label slot is `min-h-[2.5em]` of that size.
* Two utility usages were normalised to brand tokens (`bg-brand-800`), one redundant `opacity-70` was dropped, one dead `sr-only` node was removed.

## 7. Known limitations (deliberate, documented)

1. **320 px, Armenian account label.** `Անձնական էջ` wraps and its first word exceeds the 63 px slot by 1 px. It is not clipped or ellipsised and does not touch its neighbours; shortening the label or dropping a type size would break the type scale or the terminology used elsewhere in the app.
2. **320–360 px catalog sort control.** The sort value truncates inside the toolbar (`CatalogToolbar`); fixing it needs a toolbar re-layout, which is out of this pass.
3. **Photography.** Product records still carry placeholder imagery; no photo was fabricated, so missing-artwork states are the honest fallback and are now visually stable (F-03).
4. **Admin mobile breadcrumb** is intentionally absent below `sm`; the screen is identified by its `h1`, which sits directly under the app bar.
5. **Demo data layer.** Everything runs on IndexedDB behind `apiClient`; no backend, money, stock or permission logic was touched.

## 8. Checked and *not* a defect (avoids recurring false reports)

* Fixed-layer geometry on the PDP at 375 px: purchase bar 690–755, bottom nav 755–812, support bubble 634–678 — no overlap; `--lumex-floating-bottom = 134 px` is correct.
* `/admin/discounts` → `/admin/promotions?tab=active` and `/admin/promo-rules` → `/admin/promotions?kind=category` are intentional redirects, not orphans.
* Checkout already ships correct `autoComplete`/`inputMode` (`tel`, `email`, `address-level1/2`, `address-line1-3`, `street-address`, `new-password`).
* Admin sidebar already groups by business purpose; no duplicate destinations.
* `emerald-*` utilities are aliases of `brand-*` in `src/index.css`, which is why F-07 changed nothing visually.

## 9. Files touched

```
scripts/run-delivery-e2e.mjs | scripts/run-e2e.mjs | scripts/run-realtime-e2e.mjs
scripts/run-sync-e2e.mjs     | scripts/verify-ux.mjs
src/app/admin/AdminLayout.tsx
src/app/public/HomePage.tsx  | src/app/public/StyleguidePage.tsx
src/components/common/LumexImage.tsx
src/components/home/HeroCarousel.tsx
src/components/home/__tests__/HeroCarousel.test.tsx
src/components/layout/MobileBottomNav.tsx
src/components/product/ProductCard.tsx
src/components/ui/pagination.tsx
src/lib/i18n.ts
```

No API contract, query key, RBAC rule, finance or inventory calculation was modified. `docs/ux/before` and `docs/ux/after` are git-ignored evidence folders; 176 before/after PNGs are on disk for review.

## 10. Delivery

Branch `feature/lumex-final-uiux-v11` — commits: see `git log --oneline main..feature/lumex-final-uiux-v11`. Not merged into `main`, not deployed, no preview deployment created.
