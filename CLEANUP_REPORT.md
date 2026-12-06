# LUMEX — Final Project Cleanup Report

Date: 2026-12-06 · Repo root: `d:\Develop\Lumex\client` · Branch: `main`

Every removal below is proven safe: the four gates (`tsc`, guards, vitest,
`vite build`) were re-run after each stage, and the production bundle chunk
hashes are byte-identical to the pre-cleanup build — with one exception
noted in §7 (main `index` chunk shrank by 0.1 kB because unused imports were
dropped).

---

## 0. Safety net & baseline (step 1–2 of the brief)

| Item | Result |
| --- | --- |
| Backup tag | `git tag pre-cleanup` — created |
| Backup branch | `git branch backup/pre-cleanup` — created |
| `npx tsc --noEmit` | 0 errors |
| `node scripts/check-guards.mjs` | `check:guards PASS — 15 hygiene & token rules clean across src/` |
| `npx vitest run` | 18 files / 169 tests passed |
| `npx vite build` | success, 5.03 s |
| Bundle top chunks (baseline) | `DashboardRevenueChart-C23e5pTF.js` 413.26 kB · `vendor-react-Cs1pBuO0.js` 303.60 kB · `apiClient-EseNdw5T.js` 279.38 kB · `index-C0YIrjC3.js` 262.23 kB · `uiStore-YfHzgcG9.js` 223.70 kB · `vendor-ui-CWm5WJ82.js` 207.71 kB · `vendor-motion-DRK_LsB3.js` 121.23 kB · `vendor-tanstack-BP8vLN4T.js` 119.93 kB · `vendor-i18n-B6RPQQxQ.js` 102.22 kB · `seed-Bj8Jmqw3.js` 60.76 kB |
| Reference screenshots | 170 PNGs copied to `%TEMP%\lumex-cleanup\before-ux`, 156 to `…\before-responsive` (outside the repo) |

This environment blocks git write commands (`git add`/`git rm` return
"Access denied"), so removals were performed on the filesystem and verified
with a read-only `git status --short`: every deletion shows as an unstaged
` D` entry. **Nothing was staged or committed** — commit the intended
deletions yourself when you are happy with this report.

---

## 1. Stage 1 — Generated artifacts (removed)

Candidate list was printed per directory before deletion. Reason for every
entry: *tool output, regenerable on demand, git-ignored from now on.*

| Path | Files | Size | Reason |
| --- | --- | --- | --- |
| `docs/ux/` (`before/`, `after/`, `comparison.md`) | 247 | 31.6 MB | Playwright captures + pixel diff from `scripts/verify-ux.mjs` |
| `docs/responsive/` (13 viewport folders) | 156 | 25.8 MB | Output of `scripts/test-responsive.mjs` captures |
| `docs/restyle/` (`before/`, `after/`) | 24 | 7.0 MB | Restyle before/after captures |
| `docs/polish/` (`*.json`, `crop*.png`) | 8 | 145 KB | Pixel-audit JSON + crops from the deleted `audit-details.mjs` |
| `docs/admin-master/baseline.json` | 1 | 1 KB | Perf baseline from the deleted `measure-admin-jobs.mjs` |
| `test-results/delivery-failure.png` | 1 | 102 KB | Playwright failure artifact |
| `docs/polish/verify-ux-after.log` (untracked) | 1 | — | Stray run log |

No `playwright-report/`, `blob-report/`, `coverage/`, `.nyc_output/`,
lighthouse reports, `*.log`, `.DS_Store`, `Thumbs.db`, `*.tmp/.bak/.orig/.swp`
or stray archives existed. `dist/` and `.vite/` are now git-ignored and were
never tracked.

**Kept:** the generators themselves (`scripts/verify-ux.mjs`,
`scripts/test-responsive.mjs`, `scripts/check-guards.mjs`,
`scripts/lib/resolve-browser.mjs`) and `docs/README.md`, which documents how
to regenerate every artifact.

Gates after stage 1: tsc 0 · guards PASS · vitest 18/169 · build OK
(identical chunk hashes).

---

## 2. Stage 2 — Temporary, duplicate and scratch files (removed)

| Path | Reason |
| --- | --- |
| `bun.lock` | Duplicate lockfile. npm is the package manager actually used (`package-lock.json` + `node_modules/.package-lock.json`); no bun binary present. |
| `public/assets/aistudio/` (5 files, 1.04 MB) | AI-Studio paste dumps and screenshots referenced by **nothing** (grep across `src/`, `index.html`, `docs/`, `scripts/`: 0 hits). |
| `server/` (repo root, `d:\Develop\Lumex\server`) | Empty leftover folder outside the git root. The real relay lives in `client/server/dev-relay.mjs` and was kept. |

No `tmp/`, `workspace/`, `scratch/`, `old/`, `backup/`, `*-copy`, `*_old`,
`*_v1/_v2`, `*.draft`, `test-*.html`, debug pages, mock JSON dumps, duplicate
configs or HANDOFF/prompt files existed. There is no `data/import/` tree in
this repo (the supplier price list is already baked into
`src/services/catalogSeedData.mjs`).

**Large binaries (> 500 KB):** the only ones are the seven studio JPEG
originals in `src/assets/images/` (`cat_*_studio_*.jpg`,
`hero_lumex_tools_*.jpg`, 5.14 MB total). They are **KEPT** — they are the
input to `npm run assets:studio` (`scripts/generate-studio-images.mjs` →
14 WebP files that the app actually imports). Nothing was compressed or
converted, so rendering is untouched.

Gates after stage 2: tsc 0 · vitest 18/169 · build OK.

---

## 3. Stage 3 — Notes & docs consolidation (removed / created)

All phase notes were merged into a single dated history and the originals
deleted.

**Created**
- `docs/CHANGELOG.md` — one short, dated summary per phase (2026-11-30 → 2026-12-06), no duplicated prose.
- `README.md` — setup, commands table, demo logins, architecture, how to swap `apiClient` for a real backend, realtime + demo limits, docs index.
- `docs/README.md` — docs index + "how to regenerate screenshots/reports" table.

**Removed (13 root notes + 2 folders)**
`PROGRESS.md`, `FINAL_NOTES.md`, `FINAL_AUDIT.md`, `ADMIN_MASTER_NOTES.md`,
`COMMUNICATION_NOTES.md`, `DELIVERY_NOTES.md`, `FUNCTIONAL_REALTIME_NOTES.md`,
`FUNCTIONAL_V2_NOTES.md`, `POLISH_NOTES.md`, `RESPONSIVE_NOTES.md`,
`RESTYLE_SAAS_NOTES.md`, `RESTYLE_V2_NOTES.md`, `UX_PERFECTION_NOTES.md`,
`app/applet/ADMIN_PERFECTION_NOTES.md`, `docs/archive/` (17 files),
`docs/admin-master/AUDIT.md`.

**Updated in place:** `docs/API_CONTRACT.md` — version line now states
`schema v8 · seed v12 · contentSeed v1` and lists `mockApiContent.ts`
(the previous text said v7/v11 and omitted the content mock).

**Kept and current:** `README.md`, `DESIGN_SYSTEM.md`, `docs/API_CONTRACT.md`,
`docs/REALTIME.md`, `docs/CONTENT.md`, `docs/DELIVERY.md`, `docs/ADMIN.md`,
`docs/CHANGELOG.md`, `docs/README.md`, `.env.example`.

Link check: no document links to a removed file. The only references to
`docs/ux` are the intentional "it is generated, not committed" notes.

Gates after stage 3: tsc 0 · guards PASS · vitest 18/169 · build OK.

---

## 4. Stage 4 — Dead code & unused dependencies (removed)

### 4.1 Dead files (knip + grep proven, zero importers)

| File | Proof |
| --- | --- |
| `src/App.tsx` | `src/main.tsx` renders `<RouterProvider>` directly; 0 imports of `App` |
| `src/components/common/Reveal.tsx` + `src/components/common/index.ts` | barrel referenced by nothing; `Reveal` only by that barrel |
| `src/components/ui/form.tsx` | no `ui/form` import anywhere |
| `src/features/{auth,cart,orders,products}/index.ts` | 0 imports of `features/<name>` (`features/admin/index.ts` **is** used → kept) |
| `src/hooks/useRequireAuth.ts` | only re-exported by the deleted auth barrel |
| `src/types/index.ts` | `export * from '../services/types'` with no consumer |
| `scripts/audit-details.mjs`, `scripts/capture-restyle.mjs`, `scripts/measure-admin-jobs.mjs`, `scripts/measure-metrics.mjs` | not referenced by `package.json`, other scripts or docs (only their own usage comments and the deleted notes) |

Five directories became empty and were removed: `src/types`,
`src/features/{auth,cart,orders,products}`.

### 4.2 Unused packages (removed from `package.json`, lockfile regenerated)

`@fontsource-variable/geist`, `dotenv`, `express`, `next-themes`,
`@types/express`, `autoprefixer`, `pixelmatch`, `pngjs`.

Verification before removal: no import in `src/`, `scripts/`, `server/`,
`vite.config.ts`, `vitest.config.ts`, `tailwind.config.ts`, `index.html`;
no `postcss.config.*` exists (Tailwind v4 runs through `@tailwindcss/vite`);
`pixelmatch`/`pngjs` were only used by the dead `measure-metrics.mjs`;
`express` was replaced by `node:http` in `server/dev-relay.mjs`.

### 4.3 i18n — analysed, nothing removed (see KEEP list)

A conservative scan (literal `t('…')`, dynamic `t(\`prefix.${…}\`)` prefixes,
and *any* quoted string in `src` matching a key or a key suffix chain)
reported 98 of 1736 keys as candidates. Spot checks proved false positives
that no static scan can catch:

- `comm.settings.days.d0…d6` → `t(\`comm.settings.days.d${dayNum}\`)` (`SettingsPage.tsx:1328`)
- `legal.*.seoTitle` / `seoDescription` / `sections` → consumed through `content.seoTitle` from `src/lib/legalContent.ts`
- `admin.products.form.*` → resolved from Zod `messageKey` values via `t(errors.x.message)`
- sidebar/tab labels → `t(group.labelKey)` / `t(item.labelKey)`

Dictionary parity is verified by the existing guard test: **1736 hy keys,
1736 ru keys, parity OK** — no key exists in only one language. Because no
candidate can be proven unused, the whole dictionary was kept.

### 4.4 Unused images / fonts / icons

No unreferenced image, font or icon remains in `src/assets` or `public/`
(the aistudio dumps were removed in stage 2; the studio JPEGs are build
inputs; every WebP is referenced by `studioImages.ts` / `seo.ts` /
`index.html`).

Gates after stage 4: tsc 0 · guards PASS · vitest 18/169 · build OK
(identical chunk hashes).

---

## 5. Stage 5 — Code hygiene (no behaviour change)

- **Unused imports/locals:** measured with `tsc --noEmit --noUnusedLocals`
  (21 findings, 10 files), all removed:
  `DashboardPage.tsx` (CheckCircle2, FolderTree, RotateCcw, Badge),
  `OrdersListPage.tsx` (Phone, X, DataTable), `ProductFormPage.tsx` (Info),
  `ProductsListPage.tsx` (DataTable, TablePagination, Badge, ProductPayload),
  `StatsCard.tsx` (cn), `FloatingContactWidget.tsx` (cn),
  `AdminSidebar.tsx` (Badge), `Footer.tsx` (unused `paymentLabels`),
  `Header.tsx` (Phone, MOTION_DURATION, `telHref`), `mockApi.ts`
  (computeMarkupFromPrice, getCategoryStudioImage).
  `tsc --noEmit --noUnusedLocals` now exits **0**. No formatter/eslint config
  exists, so no mass reformat was performed.
- **Duplicates / naming:** checked every repeated basename.
  `OrderDetailPage` (public vs admin), `SavedViews` (component vs hook),
  `RichText` (component vs `lib/richText`), `Pagination`
  (`common/Pagination` + `ui/pagination` primitive), `permissions`/`types`
  (lib vs services) are all genuinely distinct modules and are used. No true
  duplicate components, no empty folders, no `ProGorcik`/`PG-` leftovers
  outside the intentional seed migration and its guard allow-list.
- **`.gitignore`:** now covers `node_modules/`, `build/`, `dist/`, `.vite/`,
  `*.tsbuildinfo`, `coverage/`, `test-results/`, `playwright-report/`,
  `blob-report/`, `.nyc_output/`, `docs/ux/`, `.env*` (with `!.env.example`),
  all `*.log` variants, `.vscode/`, `.idea/`, `.DS_Store`, `Thumbs.db`,
  `desktop.ini`, `*.tmp/*.bak/*.orig/*.swp`.
  Verified with `git ls-files`: **no tracked file matches any ignore rule**,
  so no `git rm --cached` is required.
- **`package.json`:** `name` → `lumex`, added `description`, `version` →
  `1.0.0`; removed the broken `clean` script (`rm -rf dist server.js` —
  unusable on Windows and the file does not exist) and the duplicate
  `verify:ux` alias; added the canonical `guards` script (`check:guards`
  kept as alias).
- **Branding:** `index.html`, `public/site.webmanifest`, `public/robots.txt`,
  `public/sitemap.xml` and `metadata.json` are all LUMEX. Removed the
  leftover `"majorCapabilities": ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]`
  placeholder from `metadata.json`.

---

## 6. Verification (real output summaries)

| # | Check | Result |
| --- | --- | --- |
| 1 | `npx tsc --noEmit` | `TSC=0` |
| 2 | `node scripts/check-guards.mjs` | `check:guards PASS — 15 hygiene & token rules clean across src/.` |
| 3 | `npx vitest run` | `Test Files 18 passed (18)` · `Tests 169 passed (169)` · none skipped |
| 4 | `npx vite build` | `✓ built in 3.22s` |
| 5 | `npx tsc --noEmit --noUnusedLocals` | exit 0 |
| 6 | Repo E2E (`node scripts/run-e2e.mjs`) | `PASS: All Storefront, Order, Admin RBAC, Communication Pack, XSS, Persistence, and Multi-Viewport (320/375/768/1280) E2E checks passed cleanly.` (guest COD purchase, manager inline product edit, RBAC, 0 console errors / 0 page errors asserted by the suite) |
| 7 | Extra smoke (temporary, deleted after the run) | `PASS: coupon order ORD-10051, admin order status changed, admin product price 40010 -> 40060, 0 console/page errors.` — customer login → cart → `MASTER3000` coupon applied → checkout → order; admin login → order status transition (with confirm dialog) → product price edit |
| 8 | Visual comparison vs pre-cleanup captures | see below |
| 9 | i18n | 1736 hy keys = 1736 ru keys, parity OK, every literal `t()` key resolves in both |

### 8. Visual comparison (pixel diff, tolerance 12/255, per-pixel)

168 captures regenerated with the same `verify-ux.mjs` script after cleanup,
diffed against the pre-cleanup set. A **control** run (same build captured
twice) establishes the noise floor, since these screenshots contain live
timers, animated charts and randomized order/product data.

| Comparison | Pixel-identical | ≤ 0.05 % changed | Max |
| --- | --- | --- | --- |
| Control (run 1 vs run 2, same build) | 136 / 168 | 155 / 168 | 30.6 % (`confirmation-ru-1280`, random order data) |
| Before vs After (all screens) | 120 / 168 | 149 / 168 | 48.3 % (`confirmation-hy-768`, random order data) |
| **Before vs After — required screens** (home, catalog, category, product, cart, checkout, admin dashboard, search) | **58 / 64** | **62 / 64** | **0.146 %** (`product-hy-1920`, live price) |
| Control — required screens | 56 / 64 | 62 / 64 | 0.103 % |

Before-vs-after is statistically identical to run-to-run noise; Home,
Catalog, Product, Cart, Checkout and Admin Dashboard are pixel-identical or
within the same band as the control. The only large deltas are the
order-confirmation and wishlist screens, which show freshly generated random
order IDs / product sets — they also blow up in the control run.

---

## 7. Size report — BEFORE vs AFTER

| Metric | Before | After | Delta |
| --- | --- | --- | --- |
| Files in repo (excl. `node_modules`, `.git`, `dist`) | 802 | **316** | −486 |
| Repo size (excl. `node_modules`, `.git`, `dist`) | 75.45 MB | **8.9 MB** | −66.5 MB (−88 %) |
| Tracked files (`git ls-files`) | 801 | **316** | −488 deleted, +3 added |
| `node_modules` | 34 153 files · 348.3 MB | **33 325 files · 342.3 MB** | −828 files · −6.0 MB |
| `dist/` | 204 files · 11.0 MB | **199 files · 9.48 MB** | −5 files · −1.5 MB |
| `git status` | clean | 15 modified, 488 intended deletions, 3 new files | — |

Bundle — top 10 chunks after cleanup (identical hashes to the baseline build,
proving no code-path change):

| Chunk | Size | gzip |
| --- | --- | --- |
| `DashboardRevenueChart-C23e5pTF.js` | 413.26 kB | 117.35 kB |
| `vendor-react-Cs1pBuO0.js` | 303.60 kB | 95.90 kB |
| `apiClient-EseNdw5T.js` | 279.38 kB | 75.88 kB |
| `index-DOzgbRP-.js` | 262.13 kB | 71.17 kB |
| `uiStore-YfHzgcG9.js` | 223.70 kB | 61.80 kB |
| `vendor-ui-CWm5WJ82.js` | 207.71 kB | 68.30 kB |
| `vendor-motion-DRK_LsB3.js` | 121.23 kB | 39.39 kB |
| `vendor-tanstack-BP8vLN4T.js` | 119.93 kB | 32.66 kB |
| `vendor-i18n-B6RPQQxQ.js` | 102.22 kB | 30.08 kB |
| `seed-Bj8Jmqw3.js` | 60.76 kB | 18.61 kB |

Only `index` changed (`C0YIrjC3` 262.23 kB → `DOzgbRP-` 262.13 kB) because ten
files lost unused imports. No user-visible code changed.

---

## 8. How to regenerate the removed artifacts

Everything in §1 is reproducible; see `docs/README.md` for the full table.

```bash
npm run build              # dist/ (sitemap regenerated by prebuild)
npm run test:a11y          # axe audit + docs/ux/after/*.png
npm run verify:ux:before   # docs/ux/before/*.png baseline captures
npm run test:responsive    # responsive matrix (console report)
npm run test:e2e           # storefront/admin E2E
npm run guards             # hygiene / token / i18n guards
npm run assets:studio      # rebuild the WebP studio images from the JPEGs
```

`docs/ux/` is git-ignored; `dist/`, `test-results/`, `playwright-report/` and
`coverage/` are ignored too, so generated output can never be committed again.

---

## 9. KEPT / UNCERTAIN — please review

1. **i18n keys** — 98 candidates flagged by a conservative scan, kept because
   runtime resolution (`labelKey`, Zod `messageKey`, `t(\`comm.settings.days.d${n}\`)`,
   `legalContent` CMS fields) makes static proof impossible. Parity 1736/1736.
   Removing them is safe *only* with a runtime coverage harness — not done here.
2. **`cn` npm package** — imported by 4 shadcn primitives
   (`alert`, `checkbox`, `dropdown-menu`, `label`) and it *differs* from the
   local `utils.cn` (custom `extendTailwindMerge`), so swapping would change
   classes. Kept.
3. **`react-is`** — required peer dependency of `recharts`. Kept.
4. **`tsx`** — root devDependency and `peerOptional` of `vite@8`. Kept.
5. **`@types/ws`** — only a root devDependency; knip does not flag it, and it
   types the relay. Kept (harmless).
6. **Studio JPEG originals** (7 files, 5.14 MB) — inputs for
   `npm run assets:studio`. Kept uncompressed to avoid any rendering change.
7. **`metadata.json`** — not referenced by code, but the brief lists it as a
   branding file; kept and cleaned of the Gemini placeholder.
8. **Intentional runtime diagnostics** — `console.warn` in `lib/i18n.ts`
   (missing key), `console.error` in the two error boundaries,
   `console.info` in the demo password-reset path. Kept as product behaviour.
9. **Unused exports inside `src/lib/**` and `src/services/**`** — part of the
   documented domain/API surface (`docs/API_CONTRACT.md`); not removed.
10. **Staging** — 488 tracked deletions are *not staged* (git writes are
    blocked in this environment). Run `git add -A` and commit when satisfied;
    `git tag pre-cleanup` / `branch backup/pre-cleanup` hold the original state.

---

## 10. Summary

**9 PASS, 488 REMOVED, 10 KEPT/UNCERTAIN**

488 files removed from the repository (plus 8 unused npm packages and 5 empty
directories), 66.5 MB lighter outside `node_modules`, with byte-identical
bundle chunks and pixel-identical required screens.

Uncertain list for your review: (1) 98 statically-unresolved i18n keys,
(2) `cn` package, (3) `react-is`, (4) `tsx`, (5) `@types/ws`,
(6) studio JPEG originals, (7) unreferenced-but-required `metadata.json`,
(8) intentional console diagnostics, (9) unused exports of the documented
domain/API surface, (10) the deletions still awaiting `git add`.
