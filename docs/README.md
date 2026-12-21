# LUMEX Documentation Index

All project documentation lives under `docs/`. The repository root `README.md`
is the central entry point for setup and daily commands; this file indexes the
reference material.

## Architecture & contracts (living reference)

- [backend/ARCHITECTURE.md](backend/ARCHITECTURE.md) — Laravel modular monolith (Backend V1 foundation): domains, layers, security, queues, realtime, storage.
- [backend/API_CONVENTIONS.md](backend/API_CONVENTIONS.md) — `/api/v1` request/response, error contract and stable codes.
- [backend/DATABASE_CONVENTIONS.md](backend/DATABASE_CONVENTIONS.md) — MySQL/InnoDB migration, money, locking and idempotency rules.
- [backend/DOMAIN_MAP.md](backend/DOMAIN_MAP.md) — bounded domains, dependency graph and layer ownership.
- [backend/FRONTEND_CONTRACT_MAP.md](backend/FRONTEND_CONTRACT_MAP.md) — client HTTP contracts mapped to Laravel domains.
- [backend/IMPLEMENTATION_ROADMAP.md](backend/IMPLEMENTATION_ROADMAP.md) — Backend V2+ slice order, scope and exit criteria.
- [API_CONTRACT.md](API_CONTRACT.md) — API boundary, contract shapes and RBAC.
- [REALTIME.md](REALTIME.md) — realtime topics and the Reverb transport.
- [DELIVERY.md](DELIVERY.md) — single-source delivery estimate rules.
- [CONTENT.md](CONTENT.md) — CMS content engine (draft/publish/schedule); §12 covers the server-backed authoritative mode.
- [ADMIN.md](ADMIN.md) — admin roles, permissions and capabilities.
- [TELEGRAM.md](TELEGRAM.md) — Telegram Business Notification Center: BotFather setup, webhook config, staff linking.
- [FINANCE.md](FINANCE.md) — pricing, tax and finance rules.
- [CHANGELOG.md](CHANGELOG.md) — dated summary of every phase.
- [SYNC_MATRIX.md](SYNC_MATRIX.md) — authoritative sync/invalidation matrix.

## Design & brand — `design/`

- [design/DESIGN_SYSTEM.md](design/DESIGN_SYSTEM.md) — design tokens and primitives.
- [design/LUMEX_BRAND_GUIDELINES.md](design/LUMEX_BRAND_GUIDELINES.md) — strategic brand reference.
- [design/LUMEX_CONTENT_GLOSSARY.md](design/LUMEX_CONTENT_GLOSSARY.md) — messaging hierarchy and voice.
- [design/LUMEX_MERCHANDISING.md](design/LUMEX_MERCHANDISING.md) — merchandising engine and claim rules.
- [design/LUMEX_VISUAL_ASSET_MANIFEST.md](design/LUMEX_VISUAL_ASSET_MANIFEST.md) — asset id/path/rights manifest.
- [brand/README.md](brand/README.md) — social/brand template assets.

## SEO — `seo/`

- [seo/LUMEX_SEO_GUIDELINES.md](seo/LUMEX_SEO_GUIDELINES.md) — metadata engine, structured data, sitemaps.
- [seo/LUMEX_SEO_INDEXING_POLICY.md](seo/LUMEX_SEO_INDEXING_POLICY.md) — robots, canonical and environment matrix.
- [seo/LUMEX_SEO_KEYWORD_MAP.md](seo/LUMEX_SEO_KEYWORD_MAP.md) — category, brand and page keyword ownership.

## Progress — `progress/` (historical phase logs)

- [progress/PROGRESS.md](progress/PROGRESS.md)
- [progress/LUMEX_V8_PROGRESS.md](progress/LUMEX_V8_PROGRESS.md)
- [progress/LUMEX_UIUX_V11_PROGRESS.md](progress/LUMEX_UIUX_V11_PROGRESS.md)
- [progress/LUMEX_DYNAMIC_EXPERIENCE_V12_PROGRESS.md](progress/LUMEX_DYNAMIC_EXPERIENCE_V12_PROGRESS.md)
- [progress/INTERACTION_PROGRESS.md](progress/INTERACTION_PROGRESS.md)

## Ledgers & reports — `ledgers/` (point-in-time audit records)

- [ledgers/BUG_LEDGER.md](ledgers/BUG_LEDGER.md)
- [ledgers/FINAL_LEDGER.md](ledgers/FINAL_LEDGER.md)
- [ledgers/FINAL_QA_LEDGER.md](ledgers/FINAL_QA_LEDGER.md)
- [ledgers/FINAL_AUDIT_NOTES.md](ledgers/FINAL_AUDIT_NOTES.md)
- [ledgers/CLEANUP_REPORT.md](ledgers/CLEANUP_REPORT.md)
- [ledgers/SYNC_LEDGER.md](ledgers/SYNC_LEDGER.md)
- [ledgers/SYNC_NOTES.md](ledgers/SYNC_NOTES.md)

> Note: the earlier `ledgers/SYNC_MATRIX.md` snapshot was removed as a stale
> duplicate — [../SYNC_MATRIX.md](../SYNC_MATRIX.md) is the live matrix.

> Note: `ledgers/` and `progress/` files are historical records. Their inline
> prose may reference older paths and the retired mock/demo layer (removed in
> the real-backend migration). The living reference guides describe the current
> HTTP-only layout.

## Generated artifacts

Screenshots and reports are **not committed**; they are produced on demand and
ignored by git (`client/` is the working directory for these npm scripts).

| Command                      | Output                                                    |
| ---------------------------- | --------------------------------------------------------- |
| `npm run test:a11y`          | axe audit + `docs/ux/after/*.png`                         |
| `npm run verify:ux:before`   | `docs/ux/before/*.png` (baseline captures)                |
| `npm run test:responsive`    | Responsive matrix report (console; no files)              |
| `npm run test:e2e`           | Storefront/admin E2E (build first, then run)              |
| `npm run test:e2e:delivery`  | Delivery E2E suite                                        |
| `npm run test:sync`          | Sync E2E suite (backend-driven)                           |
| `npm run assets:studio`      | `src/assets/images/*.webp` from the JPEG originals        |
| `npm run prebuild`           | `public/sitemap.xml` (also runs automatically on build)   |

Notes:

- Run npm scripts from `client/` (or use the root `make` targets, which do this
  for you). Browser-driven scripts serve `dist/`, so build first or they audit
  stale assets.
- `docs/ux/` is regenerated output and is git-ignored.
- The WebP studio images are build inputs; regenerate them with
  `npm run assets:studio` only when the JPEG originals change.
