# Documentation & tooling

## Guides

- [API_CONTRACT.md](API_CONTRACT.md) — API boundary, IndexedDB schema, RBAC.
- [REALTIME.md](REALTIME.md) — realtime topics, transports and the dev relay.
- [DELIVERY.md](DELIVERY.md) — single-source delivery estimate rules.
- [CONTENT.md](CONTENT.md) — CMS content engine (draft/publish/schedule).
- [ADMIN.md](ADMIN.md) — admin roles, permissions and capabilities.
- [CHANGELOG.md](CHANGELOG.md) — dated summary of every phase.
- [../DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md) — design tokens and primitives.

## Generated artifacts

Screenshots and reports are **not committed**; they are produced on demand and
ignored by git.

| Command                      | Output                                                    |
| ---------------------------- | --------------------------------------------------------- |
| `npm run test:a11y`          | axe audit + `docs/ux/after/*.png`                         |
| `npm run verify:ux:before`   | `docs/ux/before/*.png` (baseline captures)                |
| `npm run test:responsive`    | Responsive matrix report (console; no files)              |
| `npm run test:e2e`           | Storefront/admin E2E (build first, then run)              |
| `npm run test:e2e:delivery`  | Delivery E2E suite                                        |
| `npm run test:realtime-e2e`  | Realtime relay E2E suite                                  |
| `npm run assets:studio`      | `src/assets/images/*.webp` from the JPEG originals        |
| `npm run prebuild`           | `public/sitemap.xml` (also runs automatically on build)   |

Notes:

- Browser-driven scripts (verify-ux, test-responsive, E2E) serve `dist/`, so
  run `npm run build` first or they audit stale assets.
- `docs/ux/` is regenerated output and is git-ignored.
- The WebP studio images are build inputs; regenerate them with
  `npm run assets:studio` only when the JPEG originals change.
