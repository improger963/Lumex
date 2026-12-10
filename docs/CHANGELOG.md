# Changelog

Short, dated summary of every development phase of the LUMEX storefront and
admin console. The detailed per-phase note files (`PHASE*_NOTES.md`,
`*_NOTES.md`, audit and progress reports) were consolidated here during the
final repository cleanup on 2026-12-06.

## 2026-11-30 — Phase 1: Foundation

- React 19 + Vite + TypeScript + Tailwind v4 scaffold with the
  `app / components / hooks / services / store / lib` split.
- Bilingual i18n (`hy` default, `ru`) with persisted locale.
- IndexedDB (`idb`) schema, non-destructive seeding and demo catalog, brands,
  categories and users.
- Design tokens v1 and base UI primitives.

## 2026-12-01 — Phase 1.5 / 2: Brand retrofit & storefront

- Rebranded to LUMEX (SKU prefix `LX-`, legacy `PG-` rows migrated).
- Design System v1.5 tokens kept in sync across `index.css`,
  `tailwind.config.ts` and `DESIGN_SYSTEM.md`.
- Public storefront: home, catalog, category, product, search, wishlist,
  compare, FAQ, contact and auth pages.

## 2026-12-02 — Phase 3–7C: Commerce, admin, design v2/v3

- Cart → checkout → payment simulator → order confirmation → invoice →
  track-order flow.
- Admin panel with RBAC (`admin` / `manager`): products, categories, brands,
  orders, coupons, inventory, users, settings.
- Cost + markup pricing, discount and promo rules, internal product codes.
- Design System v2/v3 iterations and admin/account polish.

## 2026-12-03 — Design System v4/v5, E2E, catalog search

- Design System v5 "Sage Emerald": strict radii, 3-level shadows, semantic
  tokens; every primitive migrated.
- Catalog search moved to `/catalog?q=…`.
- Playwright E2E harness and additional admin features; cart stability fixes.

## 2026-12-04 — Responsive, communication pack, realtime, admin hardening

- Responsive design system across a 13-viewport matrix with mobile bottom
  navigation.
- Communication pack: live chat, context-aware messenger links
  (Telegram / WhatsApp / Viber), outbox, notification centre and back-in-stock
  alerts.
- Admin optimistic concurrency, audit log, CSV exports and saved views.
- Realtime sync framework: `BroadcastChannel` / localStorage transport, a
  WebSocket transport, typed events with topic RBAC and the dev relay
  (`npm run relay`).

## 2026-12-05 — Token refactor & admin polish

- Border-radius token refactor and simplified header/footer structure.
- Admin visual polish pass.

## 2026-12-06 — CMS content engine, admin master plan, UX polish

- CMS content engine: draft/publish/schedule/revert, version history, media
  library, sanitised rich-text AST and aggregated public site content.
- Admin Master plan: single permission matrix, domain invalidation map and
  measured operator jobs.
- UX/UI perfection pass: axe WCAG AA accessibility, CLS, contrast, touch
  targets and hy/ru key parity; responsive matrix re-verified.
- Functional hardening v2 (atomic stock ledger, cart validation, order
  idempotency) and a single delivery-estimate source.
- Final audit and repository cleanup (this changelog).

## 2026-12-11 — V10 interaction refinement pass

- Route progress bar: completion sweep (the indeterminate segment resolves into
  a single left-to-right fill, never a guessed percentage) and a 3px track on
  phones; delay threshold, reduced-motion fade and the single-bar contract are
  unchanged.
- Sticky chrome: new `useScrollThreshold` hook (one passive listener coalesced
  through rAF, enter/exit hysteresis). Header compacts at 72px and releases at
  24px, the admin topbar elevates at 24px and releases at 6px — no per-pixel
  rerenders and no shadow strobe on elastic scroll.
- Positioning copy: `index.html` and `metadata.json` describe LUMEX as a
  multidisciplinary platform (materials, plumbing, sanitary ceramics, bathroom
  furniture, tools) instead of a tool-only shop; the static `og:image` now
  points at a file that exists in the build (`/icon-512.png`) rather than a
  `/src/assets` path that 404s once bundled.
- Tests: `useScrollThreshold` hysteresis/cleanup coverage added.
