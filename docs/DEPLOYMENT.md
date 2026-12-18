# LUMEX — Production Deployment (V12)

This is the deployment-ready production configuration for LUMEX. It does **not**
rebuild anything: it packages the existing Laravel 12 backend, React SPA, Reverb,
queue and scheduler into a containerized stack with Nginx/TLS, backups and
rollout tooling. No hosting provider, domain or server credentials are assumed —
you supply them.

> The development workflow (`make dev`, `compose.yaml`) is unchanged and separate.
> Production lives in `compose.prod.yaml` + `deploy/`.

---

## 1. What ships

| Piece | File | Notes |
| --- | --- | --- |
| Backend image (PHP-FPM) | `deploy/docker/Dockerfile.php` | PHP 8.5, Laravel 12, `--no-dev`, opcache, ext: pdo_mysql/redis/bcmath/gd/intl/zip |
| Frontend + edge image (Nginx) | `deploy/docker/Dockerfile.client` | multi-stage `vite build` → Nginx 1.27 (static SPA + reverse proxy) |
| Boot script | `deploy/docker/entrypoint.sh` | waits for DB/Redis, `storage:link`, **additive** `migrate --force`, caches |
| PHP runtime tuning | `deploy/docker/php.ini` | errors off, 16 MiB upload cap matching `config/lumex.php` |
| Production stack | `compose.prod.yaml` | nginx, app, reverb, queue, scheduler, mysql, redis + named volumes |
| Nginx edge | `deploy/nginx/lumex.conf` | HTTPS+HSTS, security headers, SPA, FastCGI→php-fpm, Reverb WS, public media |
| Build-context ignore | `.dockerignore` | keeps secrets, `node_modules`, `vendor`, `.run`, dumps out of images |
| Compose interpolation | `deploy/.env.prod.example` | ports, MySQL/Redis creds, public site + Reverb identity |
| Laravel runtime env | `deploy/server.prod.env.example` | production secrets, hardened cookies, providers **disabled** |
| Client reference env | `client/.env.production.example` | documents the `VITE_*` build args baked into the bundle |
| TLS material | `deploy/tls/` (see `README.md`) | `fullchain.pem` + `privkey.pem` (git-ignored) |
| Log rotation | `deploy/logrotate/lumex.conf` | daily/size rotate, keep 14, `copytruncate` |
| Ops scripts | `deploy/scripts/{deploy,backup,restore,prod}.sh` | rollout, backup+retention, restore, status/logs |

Service topology: **only nginx publishes ports (80/443)**. MySQL and Redis are
reachable solely on the internal Compose network. Media is split so the private
disk is never mounted into the edge container.

---

## 2. First deploy

```bash
# 0. On the production host: Docker Engine + Compose v2, git, the repo cloned.

# 1. Production secrets (from the templates) — review every value.
cp deploy/.env.prod.example        deploy/.env.prod
cp deploy/server.prod.env.example  deploy/server.prod.env
#    fill: LUMEX_SITE_URL / domain, MYSQL_*, REDIS_*, and (server.prod.env)
#    APP_KEY, REVERB_APP_ID/KEY/SECRET. Generate the two secret sets with:
make prod-shell 2>/dev/null || true   # (or run after step 4)
#    php artisan key:generate --show        → APP_KEY
#    php artisan reverb:install             → REVERB_* (or set your own)

# 2. TLS (see deploy/tls/README.md). Let's Encrypt webroot is pre-wired:
#    sudo certbot certonly --webroot -w ./deploy/certbot -d your-domain.example
#    cp /etc/letsencrypt/live/your-domain.example/{fullchain,privkey}.pem deploy/tls/

# 3. Align nginx server_name to your domain:
#    edit deploy/nginx/lumex.conf → server_name your-domain.example;

# 4. Roll out (builds images, starts infra, runs additive migrations, verifies):
make prod-deploy        # = deploy/scripts/deploy.sh

# 5. First administrator (bootstrap admin is OFF in prod by design):
make prod-artisan ARGS="lumex:admin:create"
```

Check it:

```bash
make prod-status                 # containers healthy
curl https://your-domain.example/api/v1/health/ready   # {"status":"ok",...}
```

---

## 3. Update / rollback

**Update** (safe, additive):

```bash
git pull
make prod-deploy      # takes a pre-deploy backup first, then rebuild + migrate
```

`deploy.sh` order: backup → build → infra healthy → `app` (runs `migrate --force`)
→ nginx/reverb/queue/scheduler → readiness probe. The queue worker runs with
`--max-time=3600` and Docker `restart: unless-stopped`, so it picks up new code on
its own cycle; `make prod-deploy` also recreates it.

**Rollback** a bad migration/release:

```bash
ls -1t backups/db/*.sql.gz | head      # find the pre-deploy dump
make prod-restore DB=backups/db/lumex-<stamp>-pre-deploy.sql.gz \
                MEDIA=backups/media/lumex-<stamp>-pre-deploy.tar.gz PRIV=backups/media/lumex-<stamp>-pre-deploy-private.tar.gz
# re-checkout the previous code (git revert/retag), then: make prod-deploy --skip-backup
```

Restore is intentionally gated behind a typed `RESTORE` confirmation (or `YES=1`).

---

## 4. Backups

```bash
make prod-backup                          # db + public media + private storage, keep 14d
make prod-backup RETENTION_DAYS=30
```

Writes under `./backups/` (git-ignored): `db/*.sql.gz`, `media/*.tar.gz`,
`media/*-private.tar.gz`. mysqldump uses `--single-transaction` (no table locks,
consistent snapshot). Retention prunes only files older than the window. **Copy
the dumps off-host** — the server disk is not an off-site backup.

Automate with a host cron, e.g. nightly:

```cron
0 2 * * * cd /srv/lumex && make prod-backup >> /var/log/lumex-backup.log 2>&1
```

---

## 5. Security posture (already applied)

- `APP_ENV=production`, `APP_DEBUG=false` — the API only ever returns the
  machine-readable error contract (`ApiExceptionRenderer`); traces stay in logs.
- Session cookies: `SESSION_SECURE_COOKIE=true`, `HttpOnly`, `SameSite=lax`,
  `SESSION_ENCRYPT=true`, domain pinned to the site.
- Sanctum stateful first-party auth; CORS is a strict allowlist (`CORS_ALLOWED_ORIGINS`),
  never a wildcard; `TRUSTED_PROXIES=nginx` so only the edge sets forwarding headers.
- Rate limiting is engine-driven (`config/lumex.php` + `throttle:api`), unchanged.
- Private media (invoices/evidence) lives on the `private` disk, never mapped by
  Nginx — only `/storage` → public media is served; `deploy/tls/*.pem` are git-ignored.
- MySQL/Redis publish no host ports; strong `REPLACE_*` secrets must be filled.
- `LUMEX_BOOTSTRAP_ADMIN=false`; demo/seeders are not part of the boot path.

---

## 6. Providers stay explicitly disabled

No payment/SMS/email provider is configured, matching the current codebase:

- `LUMEX_EMAIL_ENABLED=false`, `LUMEX_SMS_ENABLED=false` → the outbox records a
  real failure instead of simulating a delivery.
- Online payment methods remain unavailable; **cash and bank-transfer workflows stay
  fully operational** (staff-recorded), needing no gateway.
- Provider credential placeholders (`LUMEX_IDRAM_*`, `LUMEX_CARD_*`, `LUMEX_BANK_*`,
  SMTP `MAIL_*`) are present but empty. When you have real credentials, fill them
  **and** flip the matching enable flag. Never commit them; never invent values.

---

## 7. Scaling & operations

- More queue throughput: `make prod-status` then
  `deploy/scripts/prod.sh scale queue 4`.
- Scheduled jobs run via the `scheduler` service (`schedule:work`) — no host cron
  needed for Laravel's schedule (only for backups/logrotate if you choose the host path).
- Failed jobs persist to the `failed_jobs` table: `make prod-artisan ARGS="queue:retry all"`.
- Reverb availability is supervised by Docker restart; scale later with a load
  balancer + `REVERB_SCALING_ENABLED` (Redis) if it becomes a bottleneck.
- Resource monitoring: keep the Docker daemon's default logging driver capped
  (`/etc/docker/daemon.json` `log-opts`), and install node_exporter/Grafana or a
  hosted error tracker (Sentry/Bugsnag) out of scope here — add the SDK + DSN env
  when an error tracker is provisioned.

---

## 8. Genuine launch blockers (what is NOT covered)

1. **TLS + domain are placeholders.** `example.invalid` in `lumex.conf` / env files
   and empty `deploy/tls/` must be replaced before serving real traffic.
2. **No external provider credentials.** Payments (card/Idram/Telcell/ArCa), SMS and
   transactional email remain disabled by design until the business supplies accounts.
3. **Off-site backup destination** is the operator's responsibility; the scripts write
   local `./backups/` only.
4. **Error tracking / APM / centralised log aggregation** are not wired (simple
   structured logs + rotation are). Add a tracker + DSN when one is provisioned.
5. **`server/docs/openapi.yaml`** still documents only health endpoints (carried over
   from V10) — not a runtime blocker, but stale for external integrators.
