# LUMEX — Լույս քո աշխատանքին

Monorepo for the LUMEX construction-tool storefront and operations console
serving the Armenian market. Bilingual (Armenian / Russian), responsive, and —
in demo mode — running entirely in the browser on IndexedDB behind a single API
boundary, with a Laravel API + Reverb realtime backend ready alongside it.

```
Lumex/
├── client/     React 19 · TypeScript · Vite storefront + admin console
│   └── devtools/dev-relay.mjs   dev-only WebSocket relay (local + E2E)
├── server/     Laravel 12 · PHP 8.5 · Sanctum · Reverb backend
├── docs/       All project documentation (see docs/README.md)
├── scripts/    Local development orchestration helpers (used by `make`)
├── compose.yaml Docker infra: MySQL 8.4 · Redis 7.4 · Mailpit
└── Makefile    One-command dev workflow
```

---

## 1. Prerequisites

| Tool              | Version (this project) | Notes                                   |
| ----------------- | ---------------------- | --------------------------------------- |
| Node.js           | 22.x                   | `client/` Vite build + dev server       |
| PHP               | 8.5.x                  | `server/` (Laravel 12)                  |
| Composer          | 2.9.x                  | PHP dependencies                        |
| Docker Engine +   | Compose v2             | MySQL, Redis, Mailpit                   |
| GNU Make          | 4.x                    | drives `scripts/`                       |

> **Docker + sudo.** On this host Docker requires `sudo`. The `make` targets
> detect whether the daemon is reachable without a password and fall back to
> `sudo docker` automatically. You may be prompted for your password once.

---

## 2. Quick start

```bash
make setup        # env files + client/server deps + APP_KEY (idempotent, safe)
make infra-up     # Docker: MySQL :3306, Redis :6379, Mailpit :1025/:8025
make migrate      # php artisan migrate (never fresh/wipe/reset)
make dev          # React :3000 · Laravel :8000 · Reverb :8080 · queue worker
```

Then open **http://127.0.0.1:3000**. Check what is running with `make status`,
read logs with `make logs`, and stop the app tier with `make stop`.

### Demo accounts

| Role     | Email                | Password      |
| -------- | -------------------- | ------------- |
| Admin    | `admin@lumex.am`     | `admin123`    |
| Manager  | `manager@lumex.am`   | `manager123`  |
| Customer | `customer1@lumex.am` | `customer123` |

Customers `customer2@lumex.am` … `customer8@lumex.am` share the same password.
Admin login lives at `/admin/login`. Demo credentials are for evaluation only
and must never be used in production.

---

## 3. Make commands

Run from the repository root. `make help` lists them all.

| Command           | What it does                                                              |
| ----------------- | ------------------------------------------------------------------------- |
| `make setup`      | Idempotent, non-destructive bootstrap: creates missing `.env` files, installs `client` + `server` deps, generates `APP_KEY` if empty. Never overwrites existing secrets. |
| `make dev`        | Ensures infra is up, then starts **react, laravel, reverb, queue** in the background with PID tracking. |
| `make stop`       | Gracefully stops every tracked app service (Docker keeps running).        |
| `make restart`    | Stops then restarts the app services.                                     |
| `make status`     | Shows app-service state, port listeners and Docker container status.      |
| `make logs`       | Tails all service logs. `make logs SERVICE=reverb` tails one.             |
| `make relay`      | Starts the optional dev-only realtime relay on **:3001** (`client/devtools`). |
| `make infra-up`   | `docker compose up -d` (volumes are **preserved**).                       |
| `make infra-down` | `docker compose down` — **never** removes persistent volumes.             |
| `make infra-status` | Docker container status.                                                 |
| `make migrate`    | `php artisan migrate`. Pass args: `make migrate MIGRATE_ARGS=--seed`.     |
| `make clean-run`  | Removes local runtime state (`.run/`: PID files + logs). No data touched. |

### Managed services & ports

| Service          | URL                     | Source dir  | Command                        |
| ---------------- | ----------------------- | ----------- | ------------------------------ |
| React (Vite)     | `127.0.0.1:3000`        | `client/`   | `npm run dev`                  |
| Laravel (http)   | `127.0.0.1:8000`        | `server/`   | `php artisan serve`            |
| Reverb (WS)      | `127.0.0.1:8080`        | `server/`   | `php artisan reverb:start`     |
| Queue worker     | —                       | `server/`   | `php artisan queue:work`       |
| Dev relay (opt)  | `127.0.0.1:3001`        | `client/devtools/` | `npm run relay`         |
| MySQL            | `127.0.0.1:3306`        | Docker      | `compose.yaml`                 |
| Redis            | `127.0.0.1:6379`        | Docker      | `compose.yaml`                 |
| Mailpit          | `127.0.0.1:1025` / `:8025` (UI) | Docker | `compose.yaml`          |

### How process management stays safe

`scripts/dev.sh` gives each service its own **process group** (`setsid`) and
records the leader PID under `.run/pids/`. Consequences:

- **Duplicate prevention** — a service that is already tracked is skipped.
- **Port-conflict detection** — if a port is held by a process we did not
  start, the service is *not* launched and the foreign process is left alone.
- **Graceful shutdown** — `make stop` sends `SIGTERM` to the group, waits, then
  escalates to `SIGKILL`. It only ever signals PIDs it started.
- **Volumes are sacred** — `make infra-down` never passes `-v`.

Runtime state lives under `.run/` (git-ignored): `.run/pids/*.pid`,
`.run/logs/*.log`.

---

## 4. Environment management

Three environment files, all git-ignored; `make setup` creates any missing one
from its `.example` **without overwriting** existing files.

| File                | Template                  | Purpose                                            |
| ------------------- | ------------------------- | -------------------------------------------------- |
| `.env` (root)       | `.env.example`            | Docker/`compose.yaml` MySQL + Redis credentials    |
| `client/.env`       | `client/.env.example`     | Vite `VITE_*` public config                        |
| `server/.env`       | `server/.env.example`     | Laravel secrets: DB, Redis, Reverb, Mail, `APP_KEY` |

**Credential sync.** The Docker MySQL/Redis passwords in the **root** `.env` must
match the connection values in **`server/.env`** (`DB_PASSWORD`, `REDIS_PASSWORD`).
The templates use obvious `change-me-*` placeholders; your real local values are
preserved as-is by `make setup`.

> Secrets are never printed by the `make` targets or committed. `.env*`, keys,
> `*.sql`/`*.dump`, and backups are ignored by Git.

For the full variable reference and integration notes see
[`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) and
[`docs/REALTIME.md`](docs/REALTIME.md).

---

## 5. Architecture

- **`client/` — React application.** `src/app` holds routes (`public/` storefront,
  `admin/` console). `src/services/**` is a single API boundary; `mockApi*.ts`
  implement it over IndexedDB (`src/services/db.ts`, `seed.ts`). `src/lib/**`
  holds pure domain logic (pricing, delivery, validation, permissions, i18n).
  `src/services/realtime/**` provides cross-tab / WebSocket sync.
- **`client/devtools/dev-relay.mjs` — dev-only relay.** Fans typed realtime events
  across browsers/devices for local development and E2E (`VITE_WS_URL=ws://localhost:3001`).
  Not hardened for production; never deploy it.
- **`server/` — Laravel backend.** API under `/api/v1`, Sanctum auth, Reverb
  broadcasting, Redis queues, MySQL persistence. See [`docs/ADMIN.md`](docs/ADMIN.md),
  [`docs/FINANCE.md`](docs/FINANCE.md).
- **`docs/` — documentation.** Index at [`docs/README.md`](docs/README.md);
  living guides at the top level, with `design/`, `seo/`, `progress/` and
  `ledgers/` subfolders for brand, SEO and historical records.

---

## 6. Daily development

```bash
# Frontend checks (run inside client/)
cd client
npm run lint          # tsc --noEmit
npm test              # Vitest unit + integration
npm run guards        # repo hygiene / token / i18n guards
npm run build         # regenerate sitemap, then build dist/

# Backend (run inside server/)
cd server
php artisan test
php artisan tinker
```

E2E (Playwright) suites build and serve `dist/`, so build first. They are driven
from `client/`:

```bash
cd client
npm run test:e2e            # storefront / admin
npm run test:e2e:delivery   # delivery focus
npm run test:realtime-e2e   # spins up the dev relay automatically
npm run test:responsive     # viewport × locale matrix
npm run test:a11y           # axe WCAG AA audit + screenshots
```

---

## 7. Deployment

The frontend deploys to **Vercel** from the monorepo. Configuration lives in
[`client/vercel.json`](client/vercel.json) (framework `vite`, `npm run build`,
output `dist`, SPA rewrites that preserve routing while excluding
`assets/`, `src/assets/` and `api/`, plus `noindex` headers on `*.vercel.app`).

**Required Vercel dashboard settings (monorepo):**

- **Root Directory** → `client`
- **Framework Preset** → Vite (auto-detected)
- **Build Command** → `npm run build` · **Output Directory** → `dist`
  (already provided by `client/vercel.json`)
- Set the production environment variables (`VITE_SITE_URL`, etc. — mirror
  `client/.env.example`) under **Settings → Environment Variables**.

No backend is deployed here — `server/` (Laravel + Reverb) deploys separately,
and the dev relay is **never** deployed. This repo performs no deploys
automatically.

### Self-hosted production (V12)

For a single-server Docker deployment (Laravel + Reverb + MySQL + Redis + Nginx/TLS)
see **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. It uses `compose.prod.yaml` and the
`make prod-*` targets (`prod-deploy`, `prod-backup`, `prod-restore`, `prod-status`, …),
kept fully separate from this local dev flow. Vercel remains the static-frontend option.

---

## 8. Documentation

Start at the [**docs index**](docs/README.md). Key guides:

- [docs/API_CONTRACT.md](docs/API_CONTRACT.md) — API surface, schema, RBAC.
- [docs/REALTIME.md](docs/REALTIME.md) — topics, transports, the dev relay.
- [docs/DELIVERY.md](docs/DELIVERY.md) — delivery-estimate rules.
- [docs/CONTENT.md](docs/CONTENT.md) — CMS content engine.
- [docs/ADMIN.md](docs/ADMIN.md) — admin roles and capabilities.
- [docs/FINANCE.md](docs/FINANCE.md) — pricing / finance rules.
- [docs/design/DESIGN_SYSTEM.md](docs/design/DESIGN_SYSTEM.md) — design tokens.
- [docs/seo/LUMEX_SEO_GUIDELINES.md](docs/seo/LUMEX_SEO_GUIDELINES.md) — SEO engine.
- [docs/CHANGELOG.md](docs/CHANGELOG.md) — dated phase history.
