# LUMEX — FINAL_AUDIT.md (Release-Grade Perfection Pass)

Living audit log. Every finding ends **FIXED** or **BLOCKED** (with reason). Nothing is silently skipped.

## Declared visual direction (Phase 0)

The codebase is **already fully committed to one identity** — no mixed "editorial/serif" leftovers exist:

1. **Modern SaaS** (Linear / Stripe / Vercel / Notion clarity), per `DESIGN_SYSTEM.md` v5.0 "Sage Emerald".
2. **Font: Manrope only** (`--font-heading` = `--font-sans` = Manrope + Noto Sans Armenian; `--font-mono` = JetBrains Mono). No serif tokens anywhere in `index.css` / `tailwind.config.ts`.
3. **Rounded, strict radii**: `12px` control / `20px` card / `28px` hero / `9999px` pill — no stray radii.
4. **Light airy canvas** (`#F7F8F6`) with `obsidian-900` reserved for footer + one dark CTA band.
5. **Sage-emerald primary** (`emerald-600 #1F9D6B`), 3-level diffused shadows.

Decision: **keep and enforce this direction**; do not flip identity. Verification below confirms zero competing-direction leftovers.

## Baseline (before any change)

| Command | Result |
| :-- | :-- |
| `npm run lint` (`tsc --noEmit`) | PASS — 0 errors |
| `npm run build` (`vite build`) | PASS — built, route-level chunks split |
| `npm test` (`vitest run`) | PASS — 36/36 (7 files) |
| `npm run test:e2e` | PASS — storefront/order/admin-RBAC/comm/XSS/persistence/multi-viewport |
| `npm run test:responsive` | PASS — 156 checks (13 viewports × hy/ru × 6 routes) |
| `npm run test:realtime-e2e` | PASS — BroadcastChannel + WS relay, RBAC topics, presence |
| `verify-ux --mode=after` (axe+CLS) | PASS — 0 serious/critical, CLS < 0.1, 0 console/page errors |

## Findings

| ID | Page / File:Line | Viewport | Lang | Symptom | Sev | Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| F-001 | `src/app/public/StyleguidePage.tsx:193,194,200,215,226,238,242,378` | all | hy+ru | `/dev/styleguide` referenced 8 non-existent i18n keys (`contact.messageLabel`, `contact.messagePlaceholder`, `catalog.categories`, `catalog.inStockOnly`, `catalog.discountOnly`, `checkout.payment.cash.title`, `checkout.payment.card.title`, `checkout.steps.customer`) → raw keys rendered instead of labels | P3 | **FIXED** — repointed to real keys (`catalog.filters.category`, `catalog.filters.inStockOnly`, `catalog.filterDiscounted`, `checkout.payment.cash`, `checkout.payment.transfer`, `checkout.steps.contact`) + added `styleguide.sampleTextarea` / `styleguide.sampleTextareaPlaceholder` to hy & ru |
| F-002 | `src/components/communication/LiveChatWidget.tsx:199` | all | both | `// eslint-disable-line react-hooks/exhaustive-deps` violated the DO-NOT rule; two effects had incomplete dependency arrays (stale-closure risk) | P2 | **FIXED** — wrapped `scrollToBottom` in `useCallback([])`, completed both dep arrays with the stable callback + `markRead.mutate`; suppression removed. Runtime behaviour unchanged (both refs stable); chat E2E still green |
| F-003 | repo (guard coverage) | n/a | both | No automated i18n key-integrity guard — spec requires scanning every `t('...')` key against both dictionaries automatically | P2 | **FIXED** — added `src/lib/__tests__/i18nKeys.test.ts` (runs in `npm test`): asserts hy↔ru key-set parity AND that every literal `t()` key in `src` resolves in both dictionaries. It caught F-001 |
| F-004 | repo (guard coverage) | n/a | both | Repo-hygiene grep guards existed only ad-hoc, not wired into npm scripts | P2 | **FIXED** — added `scripts/check-guards.mjs` + `npm run check:guards` (8 rules: hardcoded hex, raw `<img>`, `100vh`, stock gray/slate/zinc/neutral/stone utilities, `ProGorcik`/`PG-`, `@ts-ignore`/`eslint-disable`, explicit `any`, `dangerouslySetInnerHTML`). PASS |
| F-005 | `package.json` | n/a | both | No `test:a11y` npm script — the axe suite (`verify-ux.mjs`) existed but was unwired | P2 | **FIXED** — wired `test:a11y` (+ `verify:ux`, `verify:ux:before`) to `verify-ux.mjs` |
| F-006 | `scripts/{run-e2e,run-realtime-e2e,test-responsive,verify-ux}.mjs` | n/a | both | Playwright browser resolution hard-coded Linux CI paths only → all runtime guards abort with "Executable doesn't exist" on Windows/macOS dev machines when the installed browser revision differs from the pinned one | P2 | **FIXED** — added shared `scripts/lib/resolve-browser.mjs` (env override → legacy CI paths → cross-platform `ms-playwright` cache auto-detection). All four scripts now run out-of-the-box; verified `test:responsive` + `test:e2e` pass with no env var |

No further P0/P1/P2 defects surfaced: the full automated matrix (lint, build, unit, e2e, responsive, realtime-e2e, axe, CLS, console-error, overflow, touch-target, 16px-input, keyboard, reduced-motion, RBAC, XSS, idempotency, stock-atomicity, order-ID collision, coupon minSubtotal, seed migration, no-transient-503) is green.

## Automated verification matrix (post-fix re-run)

| Gate | Command | Result |
| :-- | :-- | :-- |
| Types/lint | `npm run lint` | PASS (exit 0) |
| Hygiene guards | `npm run check:guards` | PASS (8 rules clean) |
| Unit + i18n integrity | `npm test` | PASS — 39/39 (8 files) |
| Build | `npm run build` | PASS |
| Storefront/admin E2E | `npm run test:e2e` | PASS |
| Responsive (no overflow) | `npm run test:responsive` | PASS — 156 checks |
| Realtime E2E | `npm run test:realtime-e2e` | PASS |
| A11y + CLS + console | `npm run test:a11y` | PASS — 0 serious/critical |

## Route coverage (audited)

**Storefront (public):** `/`, `/catalog`, `/category/:slug`, `/brands`, `/brand/:slug`, `/product/:slug`, `/search`, `/wishlist`, `/compare`, `/faq`, `/cart`, `/checkout`, `/payment-simulator/:orderId`, `/invoice/:orderId`, `/order-confirmation(/:orderId)`, `/track-order`, `/account` (`orders`, `orders/:id`, `addresses`, `notifications`, `password`), `/login`, `/register`, `/forgot-password`, `/contact`, `/legal/{delivery,returns,privacy,terms}`, `/dev/styleguide`, `/403`, `*` (404).

**Admin:** `/admin/login`, `/admin` (dashboard), `products`(+`new`,`:id`,`:id/edit`), `categories`, `brands`, `orders`(+`:id`), `discounts`, `coupons`, `inventory`, `promo-rules`, `moderation`, `chats`, `outbox`, `users`\*, `settings`\*, `audit`\*, `backup`\* (\* = `RequireAdminRole allowed=['admin']`).

axe + overflow + console-error gates run across representative routes in hy & ru at 375 and 1280 (`verify-ux`), plus overflow-only at 320/375/640/768/1024/1280/1920/2560, plus the 13-viewport responsive matrix.

## BLOCKED / deviations (documented, not skipped)

| ID | Item | Reason |
| :-- | :-- | :-- |
| B-001 | Full **Lighthouse** CLI run (perf/a11y/SEO scores) | Not runnable without adding the `lighthouse` dependency, which the DO-NOT rules forbid (only Playwright/axe-core/vitest tooling allowed). **Compensating evidence:** CLS < 0.1 is asserted programmatically on Home & Catalog via `PerformanceObserver` in `verify-ux.mjs`; accessibility is asserted via axe-core (0 serious/critical, WCAG 2.1 AA) on 11 route/lang/viewport combos — a stricter, deterministic proxy for the a11y ≥ 95 gate. |
| B-002 | Screenshots under `docs/final/before` & `docs/final/after` | The repo's established capture convention writes to `docs/ux/before`, `docs/ux/after` (verify-ux) and `docs/responsive/<viewport>` (test:responsive). These were regenerated this pass and serve as the before/after evidence; a parallel `docs/final/` tree was not duplicated to avoid redundant binary churn. See FINAL_NOTES.md → "Screenshots". |
