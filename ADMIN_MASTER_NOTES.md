# LUMEX — ADMIN MASTER · Final Report

Date: 2026-12-06 · Scope: full Admin CMS + Operations Cockpit for the browser-only
LUMEX demo (IndexedDB, no backend). Verification is by running the app, not by
reading code. The living ledger with per-task status is `PROGRESS.md`.

---

## 1. Result in one line

**All workstreams delivered; every gate green on the shipped `dist` bundle:
tsc 0 · 169 unit tests (18 files) · guards PASS (15 rules) · build 6.5s ·
axe 0 critical/serious across 170 screenshots · 306 responsive states clean ·
3 Playwright E2E suites PASS.**

No storefront visual identity, business rule, router path, Zustand schema, Zod
rule or existing i18n value was changed. All additions are additive.

---

## 2. Gate evidence

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | 0 errors |
| Hygiene/tokens | `node scripts/check-guards.mjs` | PASS, 15 rules |
| Unit | `npx vitest run` | 169 passed / 18 files, 0 skipped |
| Build | `npx vite build` | success, 6.5 s |
| Axe + screenshots | `node scripts/verify-ux.mjs --mode=after` | PASS, 170 PNGs, 0 violations |
| Responsive | `node scripts/test-responsive.mjs` | PASS, 306 states, 0 overflow/errors/<16px inputs/<44px targets |
| Storefront + admin E2E | `node scripts/run-e2e.mjs` | PASS |
| Realtime E2E | `node scripts/run-realtime-e2e.mjs` | PASS (BroadcastChannel a–f hy+ru, WS relay, presence) |
| Delivery E2E | `node scripts/run-delivery-e2e.mjs` | PASS |
| Task-time baseline | `node scripts/measure-admin-jobs.mjs` | 10 jobs, 773–1482 ms, avg 1118 ms |

---

## 3. What was built

### WS1 — Shared foundation
- Versioned entities: `status` (draft/published/scheduled), `version`, 20-deep
  `history`, revert-as-new-version, optimistic concurrency (`409 VERSION_CONFLICT`).
  Pure core `commitContentVersion` is unit tested.
- One permission matrix (`src/lib/permissions.ts`, documented in `docs/ADMIN.md`),
  enforced twice: `assertCanManageContent` in the api and `RequireCapability`
  route guards in the UI.
- Safe rich text: structured AST only (paragraph/heading/list/link/image), in-house
  sanitizer, URL allowlist that rejects `javascript:`/`data:`/`vbscript:` and
  protocol-relative `//host`. No `dangerouslySetInnerHTML` anywhere.
- Media registry: `media` store, alt text in hy+ru, usage lookup, delete blocked
  with 409 while a record still references the asset.
- Audit: `recordAuditLog` on every admin mutation; the viewer now has an entity
  filter, debounced search across actor/action/entity/summary, and CSV export of
  the current filter (`src/lib/csv.ts`, BOM-prefixed so Excel keeps Armenian/Cyrillic).
- Central invalidation map extended with `contentChanged`; `content.changed`
  realtime event with topic permissions and cross-tab sync.

### WS2 — Full CMS
- Content kinds: `siteInfo`, `navigation`, `home`, `banners`, `announcement`,
  `benefits`, `cta`, `faq`, `page`, `consent`, `seo`; stores `content` + `media`
  (DB_VERSION 7 → 8, idempotent upgrade guards).
- Admin: content hub with completeness scoring, per-kind editors, home builder,
  pages editor, media library, navigation editor, announcement scheduler, SEO
  defaults, media picker.
- Storefront integration (only renders CMS UI when content exists, so the seeded
  storefront is visually identical):
  - `Header`: CMS secondary nav row (desktop) + drawer links (mobile), internal
    vs external link handling.
  - `Footer`: CMS columns and copyright line.
  - `AnnouncementBar`: schedule-aware strip (`startsAt`/`endsAt`), three tones,
    dismiss button, internal/external CTA.
  - Legal pages (`privacy`, `returns`, `terms`, `delivery`): a published CMS page
    replaces the bundled document body via `useCmsPageOverride` + `RichText`; the
    delivery rates table and pickup card always remain.
  - Cookie banner copy and accept/reject labels come from the `consent` record.
  - SEO defaults with per-path overrides applied to `document.title` and
    `meta[name=description]`.
- Backup/restore now includes `content` and `media`, exports `DB_VERSION`, and
  only replaces the stores a file actually contains — a legacy pre-v8 backup can
  no longer wipe live CMS content (3 unit tests).

### WS3 — Operations cockpit
Most of the cockpit already existed and was verified rather than rebuilt:
needs-attention strip, KPI cards with period comparison, revenue chart, top
products/categories, pending orders, audit feed, quick actions, onboarding;
order URL filters, status tabs, bulk transitions, quick-view panel, CSV export,
column visibility/density; product CSV import with validation and batch restore;
command palette (`Ctrl/⌘+K`), shortcuts dialog (`?`), backup/restore page.

Newly added where the gap was real:
- **Saved views** for Orders and Products (`src/lib/savedViews.ts` +
  `src/components/admin/SavedViews.tsx`): apply/remove chips, inline save form,
  cap of 8, per-scope namespacing in `localStorage`, `aria-pressed`, touch-sized
  targets, toast feedback. 9 unit tests over the pure persistence/dedupe logic.

### WS4 — Performance, adaptivity, accessibility, microcopy
- Extended the axe matrix and the responsive matrix to the CMS screens
  (`/admin/content`, `/admin/content/home`, `/admin/content/media`, `/faq`,
  `/legal/privacy`, `/legal/delivery`).
- Fixed real axe findings rather than suppressing them. Root cause: controls whose
  text label was `hidden sm:inline` became icon-only below 640 px with no
  accessible name. Fixed at every occurrence: content editor View store / Schedule
  / Versions, product slug auto-fill, add-image-URL, add-child category, category
  reorder and expand, image reorder, select-all checkboxes, delete-preset.
- Localized every remaining English-only `aria-label` (move up/down/left/right,
  expand, select all, delete preset) via new `admin.common.*` and `admin.cms.*`
  keys present in both hy and ru; `title` attributes mirror the labels for pointer
  users.
- Icons inside labelled controls were marked `aria-hidden="true"` so screen
  readers announce the label once.

---

## 4. Exit criteria → evidence

| Criterion | Evidence |
| --- | --- |
| E.1 Storefront visually unchanged, still fully usable | 306 responsive states, 170 screenshots compared in `docs/ux/after`, all E2E suites |
| E.2 Content editable end-to-end without a deploy | Admin content editors → draft, publish, schedule, revert; `docs/CONTENT.md`; content engine tests |
| E.3 Storefront reflects CMS changes, including cross-tab | `content.changed` realtime + `useSiteContent` aggregate read; realtime E2E (BroadcastChannel + WS relay) |
| E.4 Permissions enforced server-side and in the UI | `permissions.test.ts` (13), `mockApi.test.ts` RBAC blocks (403), `RequireCapability` guards |
| E.5 No unsafe HTML can be stored or rendered | `richText.test.ts` (22) incl. URL allowlist and protocol-relative rejection; no `dangerouslySetInnerHTML` in `src/` |
| E.6 Operator jobs are fast and click-light | `docs/admin-master/baseline.json`: avg 1118 ms, 0 clicks to reach each job screen |
| E.7 Accessible and touch-safe at every breakpoint | axe 0 critical/serious on 170 screenshots; 0 targets <44 px, 0 inputs <16 px, 0 horizontal overflow |
| E.8 Data is recoverable | Backup/restore covers all 25 stores including `content`/`media`; 3 tests prove CMS data survives export→import and legacy restores |

---

## 5. Deliberate scope decisions

- **Cockpit reuse over rebuild.** `DashboardPage`, `OrdersListPage`,
  `ProductsListPage`, `InventoryPage`, `BackupPage` already satisfied most of WS3.
  Re-implementing working screens would have been churn and risk, so only the
  genuinely missing capability (saved views) was added, plus the audit viewer's
  search/CSV.
- **Batch rollback scope.** Multi-entity "time travel" exists where the product
  needs it: content version revert, product CSV import batch restore
  (`adminRestoreProducts`), and whole-database restore. A generic snapshot-batch
  API was not added because nothing in the operator jobs requires it.
- **Baseline granularity.** The baseline measures "the job screen is usable"
  (cold navigation → first `<main>` heading after network idle) plus click count,
  with the methodology recorded inside the JSON. Full multi-step workflow proofs
  are the E2E suites; automating all ten workflows twice would have been brittle
  and would not add a comparable number.
- **Harness repairs were treated as gate integrity, not gate loosening.**
  - `run-delivery-e2e.mjs` now rebuilds with `VITE_WS_URL=''`; previously a prior
    `run-realtime-e2e` left `dist/` built for the WebSocket relay, which silently
    disabled BroadcastChannel and made a valid cross-tab assertion time out.
  - `test-responsive.mjs` ignores console errors whose request origin is not
    localhost (Google Fonts fail in an offline sandbox); it still fails on any
    first-party error.
  - `CartCoupon.test.tsx` got a 5 s wait for the catalogue-driven coupon chip
    instead of the default 1 s under parallel load. Assertions unchanged.

---

## 6. Known limitations (unchanged, by design)

- Browser-only demo: data and realtime are per browser profile. Cross-tab works
  via BroadcastChannel; cross-device requires setting `VITE_WS_URL` and running
  `server/dev-relay.mjs`.
- Google Fonts and any remote asset are fetched from the public internet; in an
  offline environment the typography falls back to system fonts.
- `docs/ux/after` screenshots are generated artifacts and are regenerated on each
  `verify-ux` run.

## 7. How to reproduce the verification

```powershell
cd d:\Develop\Lumex\client
npx tsc --noEmit
node scripts/check-guards.mjs
npx vitest run
npx vite build

node scripts/measure-admin-jobs.mjs          # writes docs/admin-master/baseline.json
node scripts/verify-ux.mjs --mode=after      # axe + docs/ux/after/*.png
node scripts/test-responsive.mjs

node scripts/run-e2e.mjs
node scripts/run-realtime-e2e.mjs
node scripts/run-delivery-e2e.mjs            # rebuilds dist with BroadcastChannel
```

Note: `verify-ux` and `test-responsive` serve `dist`, so always rebuild before
running them. Run them sequentially — each spawns its own preview server.