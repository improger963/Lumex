# LUMEX — FINAL_NOTES.md (Release-Grade Perfection Pass)

Companion to `FINAL_AUDIT.md`. Summary per phase, changes made, verification evidence, and honest limitations.

## Headline

The project entered this pass in a **release-clean state**: every automated gate (types, build, 36 unit tests, storefront/admin E2E, 156-check responsive matrix, realtime E2E, axe-core, CLS, console-error) was already green. This pass therefore focused on (a) independently **re-verifying** the whole matrix by actually running it, (b) closing the **guard/deliverable gaps** the release spec requires but that were missing or unwired, and (c) fixing the **real defects those new guards surfaced**.

## Per-phase summary

**Phase 0 — Ground truth.** Confirmed the single dominant identity is **Modern SaaS / Manrope-only / rounded (v5.0 Sage Emerald)** in both `DESIGN_SYSTEM.md` and the token layer (`index.css @theme`, `tailwind.config.ts`). No serif/editorial leftovers to remove. Baseline recorded (see FINAL_AUDIT.md).

**Phase 1 — Visual / design-system.** Token integrity verified by the new `check:guards` script: 0 raw `<img>`, 0 `100vh`, 0 stock gray/slate/zinc/neutral/stone utilities, 0 explicit `any`, 0 `dangerouslySetInnerHTML`, 0 `@ts-ignore`/`eslint-disable` (after F-002). The only literal hex in `src` is centralised in `lib/chartTheme.ts` (Recharts needs concrete SVG colours) and mirrors the exact DESIGN_SYSTEM.md tokens — allowlisted and documented, not scattered inline.

**Phase 2 — Responsive.** `test:responsive` green: 156 checks across 320/360/375/390/430/600/768/1024/1280/1440/1920/2560 + 667×375 landscape, hy & ru, zero horizontal overflow. `verify-ux` additionally asserts zero overflow at 320→2560, 44px touch targets, and ≥16px mobile input font (no iOS zoom).

**Phase 3/4 — Functional (storefront + admin).** `test:e2e` green: guest & customer purchase, coupon minSubtotal, stock-out, order-ID collision-safety, idempotency, admin RBAC (manager blocked from Users/Settings/Audit/Backup), communication pack, XSS sanitisation, persistence, multi-viewport. Unit suite covers pricing/coupons, atomic stock ledger, seed v7→v8 migration, login throttling, cart-line validation.

**Phase 5 — Realtime / performance / reliability.** `test:realtime-e2e` green: BroadcastChannel + WS relay, topic RBAC (guest denied admin topic, manager excluded from `user.changed`), cross-context presence, no duplicate/looping events. Build shows clean route-level code splitting; heavy chart lib isolated in its own lazy chunk. No transient 503s (unit-asserted over 25 mixed API calls).

**Phase 6 — Accessibility.** `test:a11y` (axe-core, WCAG 2.0/2.1 AA) green: 0 serious/critical across home, catalog, product, cart, checkout, track-order, account, admin dashboard/products/orders and the styleguide — in hy & ru at 375 and 1280. Keyboard nav (search ArrowDown/Enter, admin `?` shortcuts dialog, Escape-to-close), focus return, and `prefers-reduced-motion` honoured — all asserted.

**Phase 7 — Repo hygiene.** No `ProGorcik`/`PG-` branding leftovers (the only `PG-` references are the intentional seed→LX migration path and its tests). No TODO/FIXME in `src`. Legacy `*_NOTES.md` already archived under `docs/archive/`. Added the missing automated guards and wired them into npm.

## Changes made (files touched)

| File | Change |
| :-- | :-- |
| `src/lib/i18n.ts` | +2 keys (`styleguide.sampleTextarea`, `styleguide.sampleTextareaPlaceholder`) in **hy and ru** |
| `src/app/public/StyleguidePage.tsx` | Repointed 8 borrowed/missing i18n keys to real dictionary keys (F-001) |
| `src/components/communication/LiveChatWidget.tsx` | Removed `eslint-disable`; `useCallback` for `scrollToBottom`; completed 2 effect dep arrays (F-002) |
| `src/lib/__tests__/i18nKeys.test.ts` | **NEW** — i18n parity + usage-coverage guard, runs in `npm test` (F-003) |
| `scripts/check-guards.mjs` | **NEW** — 8-rule repo-hygiene static guard (F-004) |
| `scripts/lib/resolve-browser.mjs` | **NEW** — cross-platform Playwright browser resolution (F-006) |
| `scripts/{run-e2e,run-realtime-e2e,test-responsive,verify-ux}.mjs` | Use shared resolver; dropped duplicated Linux-only path logic |
| `package.json` | Wired `check:guards`, `test:a11y`, `verify:ux`, `verify:ux:before` |

No public `apiClient.ts` signatures, `types.ts` contracts, or route paths were changed. No new runtime dependencies. No business rules altered. No suppression/`any`/skipped tests introduced.

## Top visible / correctness improvements

This was a hardening pass on an already-polished product, so the improvements are correctness- and guard-rail-focused rather than a visual redesign:

1. `/dev/styleguide` now renders **real Armenian/Russian labels** on the Textarea, Select, Checkbox, Switch, RadioGroup and Stepper demos instead of 8 raw i18n keys.
2. Added `styleguide.sampleTextarea` / `sampleTextareaPlaceholder` to **both** dictionaries (parity preserved).
3. Removed the last `eslint-disable` in `src` (DO-NOT-rule compliance).
4. Hardened `LiveChatWidget` effect dependencies against stale closures (mark-read / scroll behaviour now provably stable).
5. New **automated i18n integrity gate** — any future raw/missing key or hy↔ru drift fails `npm test`.
6. New **automated repo-hygiene gate** (`check:guards`) — hex/`<img>`/`100vh`/palette/branding/suppression/`any`/raw-HTML regressions fail CI.
7. Wired **`test:a11y`** so the axe suite is a first-class, discoverable release gate.
8. Made **all Playwright guards cross-platform** — they now run on Windows/macOS/Linux without a manual `PLAYWRIGHT_EXECUTABLE_PATH`, removing a real "works only in the Linux container" failure mode.
9. Verified zero `any`, zero `dangerouslySetInnerHTML`, zero stock-palette classes, zero `100vh` across the whole source tree.
10. Verified branding is LUMEX/LX- everywhere (no `ProGorcik`/`PG-` outside the migration path).

## Automated guards (kept in repo, wired into npm)

| Script | Purpose |
| :-- | :-- |
| `npm run check:guards` | Static hygiene: hardcoded hex, raw `<img>`, `100vh`, gray/slate/zinc/neutral/stone, `ProGorcik`/`PG-`, `@ts-ignore`/`eslint-disable`, `any`, `dangerouslySetInnerHTML` |
| `npm test` → `i18nKeys.test.ts` | hy↔ru dictionary parity + every literal `t()` key resolves in both |
| `npm run test:responsive` | Every route × 13 viewports × (hy, ru): no horizontal overflow; screenshots to `docs/responsive/<viewport>` |
| `npm run test:a11y` | axe-core (WCAG AA) + CLS + touch-target + 16px-input + keyboard + reduced-motion; screenshots to `docs/ux/after` |
| `npm run test:e2e` / `test:realtime-e2e` | Functional + realtime journeys |

## Screenshots

Before/after evidence uses the repo's established capture convention (regenerated this pass):
- `docs/ux/before/` — 40 captures (10 routes × hy/ru × 1280/375), pre-UX-pass baseline.
- `docs/ux/after/` — 44 captures (11 routes incl. `/dev/styleguide` × hy/ru × 1280/375), current state.
- `docs/responsive/<viewport>/` — 6 routes × hy/ru per viewport across the 13-viewport matrix.

See FINAL_AUDIT.md → B-002 for why a duplicate `docs/final/` tree was not created.

## Migration notes

None. No schema, seed-version, storage, or contract changes. `i18n.ts` additions are purely additive (2 keys × 2 languages). Existing IndexedDB data and the v7→v8 seed migration path are untouched.

## Demo limitations

- Data layer is the in-browser **IndexedDB mock** (`apiClient` → `mockApi`); no real backend. Emails/SMS are mock outbox records. Payments are simulated (`/payment-simulator/:orderId`).
- Realtime defaults to **BroadcastChannel** (same-browser, cross-tab). WebSocket transport activates only when `VITE_WS_URL` is set (dev relay: `npm run relay`).
- `RANDOM_ERROR_RATE` chaos is gated to `DEV && VITE_MOCK_ERRORS === "true"`; production builds never emit random 503s.

## Connecting a real backend

1. Implement the server against `docs/API_CONTRACT.md` (REST) and `docs/REALTIME.md` (WS topics/payloads).
2. Swap the `api` implementation in `src/services/apiClient.ts` for HTTP calls — **keep the exported signatures unchanged** (UI imports only `api` from here; never `mockApi`).
3. Set `VITE_WS_URL` to the realtime endpoint; the existing transport layer handles reconnect/backoff, dedupe, ordering and topic RBAC.
4. Replace the seed bootstrap (`src/services/seed.ts`) with server-side seeding; drop the IndexedDB `db.ts` layer.
5. Re-run the full gate suite (`lint`, `check:guards`, `test`, `build`, `test:e2e`, `test:responsive`, `test:a11y`, `test:realtime-e2e`) against the live backend.

## BLOCKED items

- **B-001 — Full Lighthouse CLI:** would require the forbidden `lighthouse` dependency. Compensated by programmatic CLS < 0.1 assertions (Home/Catalog) and axe-core WCAG-AA (0 serious/critical) as a deterministic a11y proxy.
- **B-002 — `docs/final/` screenshot tree:** before/after captures live in the established `docs/ux/{before,after}` + `docs/responsive/` locations (regenerated this pass) rather than a duplicated `docs/final/` tree.
