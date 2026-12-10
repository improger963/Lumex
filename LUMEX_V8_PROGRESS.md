# LUMEX V8.0 — Interactive Experience & Motion Execution Ledger

## Run Plan Status

| Run | Scope | Status |
|---|---|---|
| **Run 1** | Workstream 01 + 02 + 04 + 09 (foundation, top progress bar, transitions/loading hierarchy, primitives) | **DONE** |
| **Run 2** | Workstream 03 (`RouteScrollManager`, sticky offsets, header, back-to-top) + 10 (mobile) | **PENDING** |
| **Run 3** | Workstream 05 + 06 (storefront, cart, checkout, account) | **PENDING** |
| **Run 4** | Workstream 07 + 08 (admin shell/tables/forms, realtime feedback) | **PENDING** |
| **Run 5** | Workstream 11 + full gates, route coverage, evidence, final report | **PENDING** |

---

## Run 1 — Workstreams 01 + 02 + 04 + 09

### Technical Decision: Top Progress Bar (`src/router.tsx` & `src/components/common/RouteProgressBar.tsx`)
- **Inspected `src/router.tsx`**: Uses `createBrowserRouter` (React Router v7 data router). `/admin/*` routes already used the `lazy` route property, while public storefront and `/account/*` routes used `React.lazy` + `<Suspense>`.
- **Chosen Option (a)**: Converted all public storefront and `/account/*` routes in `src/router.tsx` from `React.lazy` to React Router's `lazy` route property (`lazy: async () => ({ Component: ... })`), preserving every path, guard (`RequireAuth`, `RequireAdminRole`), `HydrateFallback: PageLoader`, and `errorElement: <RouteErrorFallback />`. Exported `routes` alongside `router`.
- **Single Progress Bar Owner**: Mounted `<RouteProgressBar />` once inside `RootLayout` driven directly by `useNavigation().state !== 'idle'` — no duplicate listeners, no second router, and no `<ScrollRestoration>` alongside `RouteScrollManager`.
- **Measurable Targets Verified**:
  - Visible delay threshold: **120ms** (`PROGRESS_BAR_TIMING.showDelayMs = 120`) -> instant navigations (`< 120ms`) produce zero flash.
  - Completion fade: **220ms** (`<= 240ms`, `PROGRESS_BAR_TIMING.completionFadeMs = 220`).
  - Reduced motion fade: **100ms** opacity-only (`<= 120ms`, `PROGRESS_BAR_TIMING.reducedFadeMs = 100`), `transform` transition `'none'`.
  - Layout shift: **CLS delta 0** (`position: fixed; top: 0; inset-x: 0; h-0.5; pointer-events-none`, GPU-only `scaleX` + `opacity`).
  - Z-index layering: `z-(--lumex-z-progress)` (`70`) strictly above `--lumex-z-sticky` (`45`), `--lumex-z-dropdown` (`50`), and `--lumex-z-drawer` (`55`), and below `--lumex-z-skip-link` (`100`).

### Workstream Summary
- **WS01 (Foundation)**: Added `--lumex-z-*` layering tokens in `src/index.css`; exported `LUMEX_Z_INDEX`, `PROGRESS_BAR_TIMING`, and `REDUCED_DURATION` in `src/lib/motion.ts`; aligned `OfflineBanner` and `AuthHydrator` z-index tokens and reduced-motion rules in `src/providers.tsx`.
- **WS02 (Top Progress Bar)**: Created `src/components/common/RouteProgressBar.tsx`, converted `src/router.tsx` public/account routes to `lazy`, added `common.loadingPage` in both `hy` and `ru` in `src/lib/i18n.ts`, and added `src/components/common/__tests__/RouteProgressBar.test.tsx`.
- **WS04 (Transitions & Loading Hierarchy)**: Fixed double `<PageTransition>` remounting across `/account/*` sub-routes in `src/app/public/PublicLayout.tsx` (keyed `/account` group while `AccountLayout` animates sub-pages), wrapped `AdminLayout` `<Outlet />` in `<Suspense fallback={<PageLoader />}>` with documented skip-link token, hardened `PageLoader.tsx` reduced-motion/z-index, and added `reserveSpace` option to `InlineProgressTrack` in `src/components/common/MotionPrimitives.tsx`.
- **WS09 (UI Primitives)**: Harmonized `motion-reduce:transition-none`, `motion-reduce:transform-none`, `data-loading` on `Button`, and documented layering tokens across `button.tsx`, `input.tsx`, `textarea.tsx`, `checkbox.tsx`, `radio-group.tsx`, `tabs.tsx`, `dialog.tsx`, `sheet.tsx` (preserving `z-[55]` selector contract), `dropdown-menu.tsx`, `select.tsx`, `tooltip.tsx`, and `card.tsx`.

### Modified / Added Files (Run 1)
- `src/index.css`
- `src/lib/motion.ts`
- `src/lib/i18n.ts`
- `src/providers.tsx`
- `src/components/common/RouteProgressBar.tsx` (new)
- `src/router.tsx`
- `src/app/public/PublicLayout.tsx`
- `src/app/admin/AdminLayout.tsx`
- `src/components/common/PageLoader.tsx`
- `src/components/common/MotionPrimitives.tsx`
- `src/components/ui/button.tsx`
- `src/components/ui/input.tsx`
- `src/components/ui/textarea.tsx`
- `src/components/ui/checkbox.tsx`
- `src/components/ui/radio-group.tsx`
- `src/components/ui/tabs.tsx`
- `src/components/ui/dialog.tsx`
- `src/components/ui/sheet.tsx`
- `src/components/ui/dropdown-menu.tsx`
- `src/components/ui/select.tsx`
- `src/components/ui/tooltip.tsx`
- `src/components/ui/card.tsx`
- `src/components/common/__tests__/RouteProgressBar.test.tsx` (new)
- `src/lib/__tests__/motion.test.tsx`
- `src/__tests__/interactions.test.tsx`
- `src/components/layout/__tests__/Header.test.tsx`

### Run 1 Gate Results
- `npx tsc --noEmit`: **PASS** (0 errors)
- `npm run guards`: **PASS** (`check:guards PASS — 23 hygiene & token rules clean across src/.`)
- `npx vitest run`: **PASS** (31 test files, 305 tests passed; includes 5 new `RouteProgressBar` tests + extended `motion.test.tsx` & `interactions.test.tsx`)
- `npm run build`: **PASS** (built in 2.36s; main `index` chunk `355.86 kB` / `85.68 kB` gzip)
- **Checkpoint commit note**: Workspace `/app/applet` is not a git repository (`fatal: not a git repository`), so no git commit can be recorded in this sandboxed environment.
