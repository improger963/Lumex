# LUMEX — Dynamic & Intelligent Experience V12

Branch: `feature/lumex-dynamic-experience-v12` (branched from `main` @ `ce1c8ae`).
Not merged. Not deployed.

Status: **audited, implemented, verified**. Motion contract, admin information
architecture and the Action Center shipped; everything else in the brief was
found already implemented and was verified rather than rewritten (details below).
One gate is blocked by a feature that `main` removed before this branch
(`test:e2e:delivery`); it is reported, not hidden — see §4.

---

## 1. Baseline before any change

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | 0 errors |
| Guards | `npm run check:guards` | PASS — 27 rules |
| Unit/integration | `npx vitest run` | 41 files / 357 tests |

The working tree was clean on `main`; the V11 branch had already been merged, so
V12 starts from the delivered product rather than a fork.

---

## 2. Audit — what already existed (verified, not rebuilt)

### Storefront interaction
- Global header: compact-on-scroll bands (`useScrollThreshold` 72/24), sticky
  behaviour, mega menu, mobile search panel, recent searches, `Ctrl/⌘+K` search
  dialog with combobox/listbox roles, `Escape` handling and stale-request
  cancellation.
- Search (`src/lib/search.ts`): hy/ru transliteration, QWERTY-layout swap,
  Levenshtein typo tolerance, SKU-first scoring, suggestion builder.
- Product card: hover prefetch with 100 ms debounce, secondary-image crossfade
  only when a second asset exists, wishlist/compare with optimistic motion and
  `aria-pressed`/`aria-busy`, add-to-cart feedback swap, price-change highlight,
  `LumexImage` with reserved dimensions, delivery chip.
- Hero, daily offer, catalog filters (URL-persisted), quick view, cart, checkout,
  product gallery (token-bound zoom/pan), realtime order banner, offline banner,
  responsive toast placement.
- Motion runtime: `src/lib/motion.ts` durations/easings/springs/variants, mirrored
  into `--motion-*` custom properties at boot, `MotionConfig reducedMotion="user"`,
  `motion-reduce:` fallbacks on transforms and animations.

### Admin surfaces
- Shell: skip link, sticky header with breadcrumbs, `Ctrl+K` command modal, `?`
  shortcuts, realtime status pill, error boundary, capability guard, page
  transition, collapsible sidebar with persisted rail state and mobile sheet.
- Routes: dashboard, orders (+ status views), returns, products/categories/brands,
  inventory/suppliers/purchases, customers/moderation/chats/outbox, promotions/
  coupons/daily offer, CMS kinds, media, finance, users/settings/audit/backup.
- Primitives: `DataTable`, saved views, sticky save bars, confirm dialogs,
  permission-aware navigation, cross-tab invalidation via `queryKeys`.

### The two real gaps
1. **Motion drift.** 39 raw millisecond durations and 54 `transition-all`
   declarations bypassed the token clock, so interaction speed and reduced-motion
   behaviour could diverge per surface.
2. **No single "what needs attention" surface.** The dashboard owned a
   hand-written task array plus a per-card query component; the sidebar and the
   header bell each computed their own subset. Three definitions of the same
   operational queue.

---

## 3. Changes

### DX02 — one motion clock (commit `ce86a34`)
- 39 raw durations mapped to tokens: `150ms → --motion-button`,
  `200ms → --motion-standard`, `300ms → --motion-drawer` (documented 280 ms).
  The only behaviour change is that 300 → 280 ms reconciliation.
- 54 `transition-all` replaced with explicit compositor-friendly property lists
  (`transition-[color,background-color,border-color,box-shadow,transform,opacity]`).
  `ProductGallery` keeps `transition-[width]` for its slide indicator and
  `transition-[width,height]` for the zoom container — those animate layout by
  design and are now named rather than global.
- Guard rules added so drift fails the gate:
  - `raw-duration` — rejects `duration-<number>` in token-scan targets.
  - `transition-all` — rejects the property-agnostic utility.
  Guards now report **29 rules, PASS**.

### DX08 — Action Center (shared rules, page, navigation)
- `src/lib/actionCenter.ts` (new): pure rules module. 15 signals, a fixed
  priority order, severity per item, filtered destination per item, cost-view
  gating for margin warnings, `buildActionCenter` / `summarizeActionCenter` /
  `groupActionItems`. No data access, no translations, no duplicate definitions.
- `src/hooks/admin/useActionCenter.ts` (new): the only place that fetches.
  Counts come from the same filters the destination pages apply —
  `lateOnly`, `atRiskOnly`, `status=new`, returns `requested`, `stock=out`,
  `health=missingPrices|missingPhotos|profitWarnings`, promo rules within seven
  days. Stats-owned queues (reviews, callbacks, outbox, chats, low stock) are
  read from the existing aggregate instead of a second identical query. The
  margin query is gated with `enabled: canViewCostPrice`, so a manager never
  requests cost data; the rule module filters the same item again in the view.
- `src/app/admin/ActionCenterPage.tsx` (new) at `/admin/action-center`:
  summary tiles (open records, open areas, critical areas), severity sections,
  one row per queue with label, plain-language reason, record count and the
  resolving destination. Loading uses reserved-height skeletons; a failed check
  surfaces an explicit "part of the checks are unavailable" alert with retry
  instead of silently rendering a smaller number; the low-stock threshold is
  stated with its value.
- Navigation: the dashboard group became **Overview** (`Ակնարկ` / `Обзор`) and
  contains Dashboard + Action Center. The badge counts open **areas**, not
  records — a backlog of hundreds is not a usable nav signal, and the page shows
  both numbers. The header bell now opens the Action Center with an "actions
  requiring attention" label instead of jumping straight to low stock.
- Dashboard: the hand-written task array and the per-card product-health query
  component are gone. The `admin-needs-attention` card renders the first six
  shared items plus an "open action center" link and an explicit "showing the
  first N" note when more remain. Dashboard and sidebar now read one list.

### i18n
- New `adminActionCenter` namespace in both locales: page copy, severity labels,
  empty and unavailable states, threshold note, and 15 items × {label, hint,
  next step}. `admin.sidebar.actionCenter`, renamed `groups.dashboard` and
  `admin.notifications.attention` added. hy/ru parity and literal-key guards
  remain green.

---

## 4. Verification (executed, actual numbers)

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | PASS — 0 errors |
| Guards | `npm run check:guards` | PASS — 29 rules |
| Unit/integration | `npx vitest run` | PASS — 42 files / 366 tests (9 new) |
| Production build | `npm run build` | PASS — built in 4.07 s |
| Action Center responsive | 15 widths × hy/ru on `/admin/action-center` | PASS — 30/30 states, 0 horizontal overflow, 0 missing `h1`, 0 untranslated keys |
| Full responsive suite | `npm run test:responsive` (includes the new route) | PASS — 382 route/viewport/locale states, 0 overflows, 0 console/page errors, 0 sub-16px inputs, 0 sub-44px touch targets |
| Action Center a11y | axe-core WCAG 2.0/2.1/2.2 A+AA at 390 px and 1280 px, hy + ru | PASS — 0 violations |
| Dashboard slice | hy/ru at 375 px and 1440 px | PASS — 4/4 states: card present, Action Center link, bell → `/admin/action-center`, no overflow, no untranslated keys |
| Storefront/admin E2E | `npm run test:e2e` | PASS — storefront, order, admin RBAC, communication pack, XSS, persistence, multi-viewport (320/375/768/1280) |
| Cross-tab sync | `npm run test:sync` | PASS — 22/22 rows (hy + ru, two tabs, no reload, reload persistence) |
| Realtime | `npm run test:realtime-e2e` | PASS — WS relay RBAC, BroadcastChannel scenarios a–f in hy+ru, WS relay + cross-context presence |
| Full a11y sweep | `npm run test:a11y` (`verify-ux --mode=after`, 8 locale×viewport contexts) | PASS — 176 captures, 0 serious/critical axe violations, 0 console/page errors |
| Delivery E2E | `npm run test:e2e:delivery` | **BLOCKED — pre-existing, not caused by V12** (see below) |

Viewport widths covered: 320, 360, 375, 390, 414, 480, 640, 768, 820, 1024,
1280, 1440, 1536, 1920, 2560.

Screenshots: `docs/ux/v12/` (`action-center-<locale>-<width>.png`,
`dashboard-<locale>-<width>.png`, 34 files). `docs/ux/` is gitignored, so the
images are local evidence rather than part of the commit.

### One gate is blocked by a removed feature (pre-existing on `main`)
`npm run test:e2e:delivery` fails at its second step: it waits for
`main button[aria-controls="pdp-delivery-panel"]` and times out. The accordion
was deleted from the product page on `main` in `a3d4a0c` *("refactor(product):
remove delivery section and related state from product page")* — before this
branch existed. Evidence:
- `pdp-delivery-panel` and `product-delivery-block` have **0 matches** in `src/`
  and **0 matches** in the built `dist/assets/*.js` (a control string,
  `admin-action-center-summary`, matches in the same build).
- `src/components/delivery/ProductDeliveryBlock.tsx` still exists but nothing
  imports it, so it is tree-shaken out of the bundle — dead code left behind by
  that refactor.
- `git diff main -- src/app/public/ProductPage.tsx src/components/delivery`
  contains only one `transition-all` → explicit-property change from DX02;
  no delivery markup was touched by V12.

The 920-line runner (PDP region memory, method switch, watch/preorder tabs) now
tests a UI that no longer ships. Restoring the section or rewriting the suite is
a product decision, so the gate is reported as blocked rather than silently
skipped or rewritten to pass. Sync, realtime, storefront E2E and the delivery
*cart/checkout* assertions inside `test:e2e` and `test:sync` still pass.

### Defects found and fixed during verification
- **axe `label-content-name-mismatch` (6 nodes, both locales, both breakpoints).**
  The action row carried an `aria-label` that repeated only part of its visible
  text. Cause: accessible name must contain the visible label. Fix: removed the
  redundant attribute and let the row content name the link. Re-run: 0 violations.
- **First evidence pass captured skeletons.** The wait stopped when the stats
  card skeletons disappeared, while the queue queries were still resolving, so
  one row (out of stock) was missing from the dashboard card. This was a capture
  bug, not a data bug: after waiting for all skeletons the row appears with 20
  records. Recorded because it shows why "no skeleton" is not "no pending query".
- **First full a11y sweep attempt aborted at `home-hy-1920`** with
  `document-title` and `html-has-lang` on `<html>` — both attributes exist in
  `index.html` and neither head nor SEO code is in this change set, so the audit
  had sampled a transient document during `reload`. Re-run: 176 captures clean.
  Harness race, not a regression; recorded because a flaky a11y gate is
  indistinguishable from a real one unless the cause is named.

---

## 5. Report

**PASS — 12** gates: types, guards, unit/integration (366 tests), production
build, full responsive suite (382 states), Action Center matrix (30 states),
Action Center axe (4 scans), dashboard slice (4 states), storefront/admin E2E,
cross-tab sync (22/22 rows), realtime (3 suites), full a11y sweep (176 captures).

**FIXED — 4**:
1. Motion contract drift (39 durations, 54 `transition-all`, 38 files).
2. Three competing definitions of "needs attention" → one rule module.
3. Untranslated-capable admin navigation/header targets → single Action Center
   destination with localized label and count semantics.
4. `label-content-name-mismatch` on the new action rows.

**BLOCKED — 1**: `npm run test:e2e:delivery` — its PDP delivery accordion was
removed from `main` in `a3d4a0c`; the runner and one orphaned component were
left behind. Pre-existing, unrelated to this change set, and deliberately not
papered over.

---

## 6. Remaining limitations (explicit)

- The demo dataset has 300 active products without photography and 60 below the
  low-stock threshold, so the Action Center legitimately opens with ~391 records
  across 6 areas and the largest queue dominates the list. Numbers are the API's
  numbers; nothing is synthesized or capped.
- The delivery E2E suite is a live trap: `npm run test:e2e:delivery` currently
  fails against shipped code because its product-page accordion was removed on
  `main` before this branch. Either restore the section or retire the runner and
  `src/components/delivery/ProductDeliveryBlock.tsx`; V12 does neither, because
  both are product decisions, not refactors.
- No test runner was modified by V12 except adding `/admin/action-center` to the
  responsive admin route list. `test:e2e`, `test:sync`, `test:realtime-e2e` and
  `test:a11y` were executed unmodified against this branch.

---

## 7. Next steps (deliberately not in this change set)

- Media-library bulk assignment could shrink the 300-product photo gap that the
  Action Center now makes visible.
- Backlog thresholds per queue (e.g. hide info-level items below a size) would
  keep very large backlogs readable without hiding them.
