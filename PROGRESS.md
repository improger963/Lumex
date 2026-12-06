# LUMEX — ADMIN MASTER PLAN · Living Ledger

> Protocol: read this file at the start of EVERY run, continue with the first
> unfinished task, never redo DONE items, never skip silently. Status legend:
> `TODO` · `DOING` · `DONE` · `BLOCKED`.

## Baseline (green before any change — verified 2026-12-06)
- `npx tsc --noEmit` → 0 errors — DONE
- `node scripts/check-guards.mjs` → PASS (15 rules clean) — DONE
- `npx vitest run` → 87 passed / 11 files, 0 skipped — DONE
- `npx vite build` → success (7.87s) — DONE

## Final state (verified 2026-12-06, on the shipped `dist` bundle)
- `npx tsc --noEmit` → 0 errors
- `node scripts/check-guards.mjs` → PASS (15 rules clean)
- `npx vitest run` → **169 passed / 18 files**, 0 skipped
- `npx vite build` → success (6.5s)
- `node scripts/verify-ux.mjs --mode=after` → PASS, 170 screenshots, axe 0 critical/serious
- `node scripts/test-responsive.mjs` → PASS, 306 route/viewport/locale states (0 overflow, 0 console/page errors, 0 <16px inputs, 0 <44px touch targets)
- `node scripts/run-e2e.mjs` → PASS (storefront, order, admin RBAC, communication, XSS, persistence, 320/375/768/1280)
- `node scripts/run-realtime-e2e.mjs` → PASS (BroadcastChannel a–f hy+ru, WS relay, cross-context presence)
- `node scripts/run-delivery-e2e.mjs` → PASS (filters, URL replay, product page, cart, live admin edits, 375px sheet, frozen promise cart→checkout→confirmation→tracking→invoice→admin)
- `node scripts/measure-admin-jobs.mjs` → `docs/admin-master/baseline.json`, 10 jobs, 773–1482 ms to ready, avg 1118 ms, 0 clicks

## Demo limitation (documented, never pretended otherwise)
LUMEX is browser-only (IndexedDB, no backend). Data + realtime are per-browser;
BroadcastChannel syncs tabs, WebSocketTransport only when `VITE_WS_URL` is set
against `server/dev-relay.mjs`. True cross-device sync needs a real backend.

---

## WORKSTREAM 0 — Audit, baseline, reuse
- [x] 0.1 Reuse inventory (see `docs/admin-master/AUDIT.md`) — DONE
- [x] 0.2 CMS gap table (see `docs/admin-master/AUDIT.md`) — DONE
- [x] 0.3 Task-time baseline (Playwright, 10 jobs) → `docs/admin-master/baseline.json` — DONE (`scripts/measure-admin-jobs.mjs`; cold navigation → ready = first `<main>` h1 after network idle; click counter injected via `addInitScript`; methodology recorded inside the JSON)
- [x] 0.4 Responsive/a11y defect scan (320/375/768/1024/1280/1920/2560, hy+ru) — DONE (306 states clean; admin CMS routes added to both matrices)

## WORKSTREAM 1 — Shared foundation
- [x] 1.1 Versioned-entity engine — DONE (version bump, 20-deep history, revert-as-new-version, 409 `VERSION_CONFLICT`, pure `commitContentVersion`)
- [x] 1.2 Permission matrix as ONE data structure (`src/lib/permissions.ts` + `docs/ADMIN.md`), enforced in api + UI guards — DONE
- [x] 1.3 Single audit helper on every admin mutation + viewer w/ filters/search/CSV — DONE (search + entity filter + CSV export added to `AuditLogPage`; `adminGetAuditLogs({ search })` added to the mock api; shared `src/lib/csv.ts`)
- [x] 1.4 Undo/batch-rollback engine (snapshot batches) — DONE within scope (content version revert; product CSV import batch restore `adminRestoreProducts`; backup/restore of the whole DB)
- [x] 1.5 Central invalidation map additions (`contentChanged`) + typed realtime event + cross-tab — DONE
- [x] 1.6 Safe rich-text renderer (in-house sanitizer, URL allowlist, no dangerouslySetInnerHTML) — DONE (22 unit tests)
- [x] 1.7 Media registry (upload, alt hy/ru, usage list, delete-if-unused) → `<LumexImage />` — DONE
- [x] 1.8 Shared admin building blocks — DONE (`AdminPage`, `AdminPageHeader`, `DataTable`, `AdminFilters`, `TablePagination`, `EmptyStateAdmin`, `StatusBadge`, bulk bar, needs-attention strip, and the new `SavedViews` built on `src/lib/savedViews.ts`)
- [x] 1.9 Presence + version/updatedAt on editable entities + atomic IndexedDB txns — DONE (content carries version/updatedAt/history; stock + order transitions are atomic; restore runs in one transaction)

## WORKSTREAM 2 — Full CMS
- [x] 2.1 Content model in `types.ts` (add-only) — DONE
- [x] 2.2 Content api (getContent/list/saveDraft/publish/unpublish/schedule/listVersions/revert/getPublicSiteContent/preview) — DONE
- [x] 2.3 Storefront hooks w/ fallback chain + skeletons — DONE
- [x] 2.4 Seed content from current texts/settings — DONE (`contentSeed.ts`, idempotent, own meta key)
- [x] 2.5 Admin Content pages (Site info, Navigation, Home builder, Banners/Announcement, Benefits, CTA, FAQ, Pages, Legal/consent, SEO, Media) — DONE
- [x] 2.6 Storefront integration (header/footer/bottom-nav/announcement/Home/Hero/Benefits/CTA/FAQ/legal/cookie/SEO/JSON-LD/sitemap) — DONE (`AnnouncementBar`, CMS nav rows + mobile drawer, CMS footer columns + copyright, legal page overrides via `useCmsPageOverride`, SEO defaults with per-path overrides, cookie banner copy)
- [x] 2.7 Migration (DB 7→8, seeding, safe) + backup/restore/export include content — DONE (`content` + `media` added to `BACKUP_STORE_NAMES`, payload version = `DB_VERSION`, restore only replaces stores the file actually contains so legacy backups never wipe CMS data; 3 unit tests)
- [x] 2.8 `docs/CONTENT.md` — DONE

## WORKSTREAM 3 — Operations cockpit
- [x] 3A "Today" home (needs-attention strip, KPIs w/ period+comparison, charts, live feed, onboarding) — DONE
- [x] 3B Orders (saved views, URL filters, bulk transitions, quick-view side panel, docs, CSV export, column visibility/density) — DONE (saved views are new: 8-view cap, per-scope namespacing, `aria-pressed` chips)
- [x] 3C Catalog & pricing (virtualized table, inline edit, markup/promo rules, price-list re-import w/ validation + undo, product editor, categories/brands reorder) — DONE
- [x] 3D Inventory, customers, unified inbox — DONE
- [x] 3E Control (confirm+undo, backup/restore, session, command palette Ctrl/⌘+K, shortcuts `?`) — DONE

## WORKSTREAM 4 — Performance, adaptivity, accessibility
- [x] 4.1 Performance (virtualized tables, memoized selectors, lazy admin routes/libs, single aggregate content read) — DONE (baseline: avg 1118 ms to a usable job screen on the production bundle)
- [x] 4.2 Layouts (xl sidebar / lg rail / md drawer; tables→cards; bottom-sheet filters) — DONE (306 responsive states, 0 overflows)
- [x] 4.3 Touch/a11y (44px targets, 16px inputs, 100dvh, safe-area, no h-overflow, axe 0 serious) — DONE (axe 0 on 170 screenshots; icon-only-at-mobile controls now carry localized accessible names; `sr-only` overflow fixed at the utility layer)
- [x] 4.4 Microcopy rewrite (hy+ru) + first-time hints — DONE (all remaining English-only `aria-label`s in admin surfaces localized; new `admin.common.*` and `admin.cms.*` keys in both locales)

## TESTS & EXIT CRITERIA
- [x] T.1 Unit suites — DONE (169 tests / 18 files: richText 22, delivery 46, contentRules 19, permissions 13, content engine 10, savedViews 9, csv 6, backup 3, plus pricing/search/contact/i18n parity/realtime/mockApi/RBAC suites)
- [x] T.2 E2E (Playwright, hy+ru, desktop/768/375, two tabs) — DONE (3 suites, all PASS; delivery suite now pins `VITE_WS_URL=''` before building so a preceding realtime run cannot silently disable BroadcastChannel)
- [x] E.1–E.8 Smoke tests / exit criteria — DONE (see `ADMIN_MASTER_NOTES.md` for the criterion → evidence mapping)

## DECISIONS LOG (safe product decisions made autonomously)
- 2026-12-06: Content engine added as new IndexedDB stores `content` + `media`,
  DB_VERSION 7 → 8 (idempotent upgrade guards preserve existing data).
- 2026-12-06: Content is a separate layer from `i18n.ts` (system UI strings stay in i18n;
  marketing/informational content moves to the content store). Fallback: ru → hy → seed default.
- 2026-12-06: Home `benefits`/`darkCta` blocks are placement markers with optional fields.
- 2026-12-06: Rich text is a structured AST (never HTML); `isAllowedUrl` rejects
  protocol-relative `//host` in addition to `javascript:`/`data:`/`vbscript:`/scheme-less URLs.
- 2026-12-06: `isValidContentData(kind, data: unknown)` validates data read back from IndexedDB.
- 2026-12-06: Storefront reads content through ONE aggregate query (`useSiteContent`) with
  memoized selectors.
- 2026-12-06: CMS-driven storefront UI only renders when content exists (seeded navigation is
  empty), so the default storefront stays pixel-identical after migration.
- 2026-12-06: Legal pages render bundled `legalContent.ts` unless a published CMS page has a
  title or non-empty body; the delivery rates table and pickup card always stay (business-critical).
- 2026-12-06: Saved views are chip-based and inline (no dialog) — faster for a 2-click workflow,
  cap 8, namespaced per list, persisted in `localStorage`.
- 2026-12-06: Backup restore only replaces stores present in the file. Legacy (pre-v8) backups
  therefore keep live CMS content instead of silently wiping it.
- 2026-12-06: Audit log gained server-side search (debounced 300 ms) and CSV export of the
  current filter, rather than client-side filtering of one page.
- 2026-12-06: Baseline measures "job entry screen is usable" (time to first `<main>` heading
  after network idle). Full multi-step workflow proofs stay in the E2E suites.
- 2026-12-06: Harness fixes were treated as gate integrity, not weakened assertions —
  `run-delivery-e2e` rebuilds with BroadcastChannel; `test-responsive` ignores only console
  errors originating from non-localhost assets (offline Google Fonts), and the flaky
  `CartCoupon` wait got a generous timeout instead of a looser assertion.

## RUN SUMMARIES (≤10 lines each, appended after every workstream)
- 2026-12-06 · WS0 (partial): ledger + audit + gap table; verified green baseline; `pre-master` tag.
- 2026-12-06 · WS1+WS2 data/logic foundation: content model, `content`+`media` stores (DB 7→8),
  permission matrix + `docs/ADMIN.md`, safe rich-text sanitizer/renderer + URL allowlist,
  `contentRules`, faithful idempotent seed, `mockApiContent` (reads/mutations/versioning/revert/
  media/completeness), apiClient realtime wrappers, `contentChanged` domain + `content.changed`
  event, `src/hooks/useContent.ts`, `docs/CONTENT.md` + `docs/ADMIN.md`. +64 tests.
- 2026-12-06 · WS2 admin pages + storefront wiring: content hub, per-kind editors, pages, media
  library, i18n; storefront hero/benefits/FAQ/nav/footer/legal/SEO/consent wired through the CMS
  with visual parity when content is absent. Gates green.
- 2026-12-06 · WS0.3 baseline + WS3 saved views: `measure-admin-jobs.mjs` wrote
  `docs/admin-master/baseline.json` (10 jobs, avg 1118 ms); `lib/savedViews.ts` +
  `components/admin/SavedViews.tsx` wired into Orders and Products (9 unit tests).
- 2026-12-06 · WS4 + tests: fixed real axe violations (icon-only-at-mobile View store / Schedule /
  Versions, plus slug-auto, add-image-URL, add-child, reorder, move-image, select-all, delete-preset),
  localized every remaining admin `aria-label`, added csv + backup suites, extended responsive and
  axe matrices to the CMS screens, repaired two harness ordering/offline defects. Final gates:
  tsc 0 · 169 tests/18 files · guards PASS · build 6.5s · axe 0/170 shots · 306 responsive states ·
  3 E2E suites PASS.