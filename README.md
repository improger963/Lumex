# LUMEX — Լույս քո աշխատանքին

Professional construction-tool storefront and operations console for the
Armenian market. Bilingual (Armenian / Russian), responsive, and running
entirely in the browser on IndexedDB behind a single demo API boundary.

## Stack

React 19 · TypeScript · Vite · Tailwind CSS v4 · TanStack Query ·
Zustand · React Router 7 · i18next · Base UI + shadcn primitives ·
Recharts · `idb`.

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
```

Node 20+ is recommended. The demo catalog is seeded into IndexedDB on first
load; clearing site data re-seeds it.

## Demo accounts

| Role     | Email               | Password     |
| -------- | ------------------- | ------------ |
| Admin    | `admin@lumex.am`    | `admin123`   |
| Manager  | `manager@lumex.am`  | `manager123` |
| Customer | `customer1@lumex.am`| `customer123`|

Customers `customer2@lumex.am` … `customer8@lumex.am` share the same password.
Admin login lives at `/admin/login`.

## Commands

| Script                   | What it does                                                  |
| ------------------------ | ------------------------------------------------------------- |
| `npm run dev`            | Vite dev server on port 3000                                  |
| `npm run build`          | Regenerates the sitemap, then builds `dist/`                  |
| `npm run preview`        | Serve the production build                                    |
| `npm run lint`           | Type-check (`tsc --noEmit`)                                   |
| `npm test`               | Vitest unit + integration suites                              |
| `npm run guards`         | Repo hygiene / token / i18n guards (`check-guards.mjs`)       |
| `npm run test:e2e`       | Playwright end-to-end suite (build first)                     |
| `npm run test:e2e:delivery` | Delivery-focused E2E suite                                 |
| `npm run test:realtime-e2e` | Realtime relay E2E suite                                   |
| `npm run test:responsive`| Responsive matrix across viewports and locales                |
| `npm run test:a11y`      | axe WCAG AA audit + screenshots (`docs/ux/after`)             |
| `npm run assets:studio`  | Regenerate the WebP studio images from the JPEG originals     |
| `npm run assets:brand`   | Regenerate favicon, install icons and the 1200×630 share card |
| `npm run assets:social`  | Regenerate the editable social templates in `docs/brand/social` |
| `npm run relay`          | Dev-only WebSocket relay on port 3001                         |

`check:guards` remains as an alias of `guards`.

## Architecture

- `src/main.tsx` boots `RouterProvider` inside `Providers` (React Query, i18n).
- `src/router.tsx` lazy-loads the route trees: `src/app/public/**` for the
  storefront and account area, `src/app/admin/**` for the console.
- `src/services/apiClient.ts` is the **single API boundary**. The
  `mockApi*.ts` modules implement it over IndexedDB (`src/services/db.ts`,
  `src/services/seed.ts`, `src/services/contentSeed.ts`).
- `src/lib/**` holds pure domain logic: pricing, delivery estimation,
  validation, permissions, content rules, i18n and formatting helpers.
- `src/services/realtime/**` provides cross-tab / WebSocket synchronisation;
  `server/dev-relay.mjs` is a local relay for development and E2E only.

## Switching to a real backend

1. Implement REST endpoints matching `docs/API_CONTRACT.md`.
2. Replace the `mock` spread in `src/services/apiClient.ts` with real requests.
   Keep the exported function signatures and `src/services/types.ts` contracts
   unchanged so hooks and components need no edits.
3. Point `VITE_WS_URL` at a WebSocket server implementing `docs/REALTIME.md`,
   or drop the relay and keep the built-in cross-tab transport.
4. Replace the demo session/auth helpers with real authentication and remove
   the demo passwords before shipping.

## Demo limits

- No server: all data lives in the browser (IndexedDB, per profile).
- No real payments, email or SMS — notifications are simulated through an
  in-browser outbox, and checkout uses a payment simulator.
- Realtime works across tabs of the same browser, or cross-device through the
  **dev-only** Node relay, which is not hardened for production.
- Demo credentials are for evaluation only and must never be used in
  production.

## Documentation

- [docs/API_CONTRACT.md](docs/API_CONTRACT.md) — API surface, schema, RBAC.
- [docs/REALTIME.md](docs/REALTIME.md) — event topics, transports, relay.
- [docs/DELIVERY.md](docs/DELIVERY.md) — delivery-estimate rules.
- [docs/CONTENT.md](docs/CONTENT.md) — CMS content engine.
- [docs/ADMIN.md](docs/ADMIN.md) — admin roles and capabilities.
- [LUMEX_SEO_GUIDELINES.md](LUMEX_SEO_GUIDELINES.md) — metadata engine,
  structured data, sitemaps and verification.
- [LUMEX_SEO_INDEXING_POLICY.md](LUMEX_SEO_INDEXING_POLICY.md) — robots,
  canonical and environment matrix.
- [LUMEX_SEO_KEYWORD_MAP.md](LUMEX_SEO_KEYWORD_MAP.md) — category, brand and
  page keyword ownership.
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) — design tokens and primitives.
- [docs/CHANGELOG.md](docs/CHANGELOG.md) — dated phase history.
- [docs/README.md](docs/README.md) — how to regenerate screenshots and reports.
