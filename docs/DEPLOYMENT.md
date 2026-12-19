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
| Boot script | `deploy/docker/entrypoint.sh` | waits for DB/both Redis, `storage:link`, **additive** `migrate --force`, caches |
| PHP runtime tuning | `deploy/docker/php.ini` | errors off, 16 MiB upload cap matching `config/lumex.php` |
| PHP-FPM pool tuning | `deploy/docker/www-lumex.conf` | dynamic pool sized for 4 vCPU / 6 GB (§7) |
| Production stack | `compose.prod.yaml` | nginx, app, reverb, queue, scheduler, mysql, **redis + redis-cache** + named volumes + memory limits |
| Nginx edge | `deploy/nginx/lumex.conf` | HTTPS+HSTS, security headers, SPA, FastCGI→php-fpm, Reverb WS, public media |
| Build-context ignore | `.dockerignore` | keeps secrets, `node_modules`, `vendor`, `.run`, dumps out of images |
| Compose interpolation | `deploy/.env.prod.example` | ports (incl. `EDGE_BIND_IP` panel mode), MySQL/Redis creds, tuning knobs |
| Laravel runtime env | `deploy/server.prod.env.example` | production secrets, hardened cookies, providers **disabled** |
| Client reference env | `client/.env.production.example` | documents the `VITE_*` build args baked into the bundle |
| TLS material | `deploy/tls/` (see `README.md`) | `fullchain.pem` + `privkey.pem` (git-ignored), renewal hook + panel mode |
| Log rotation | `deploy/logrotate/lumex.conf` | daily/size rotate, keep 14, `copytruncate`, host volume path |
| Ops scripts | `deploy/scripts/{deploy,backup,restore,prod}.sh` | fail-closed rollout, manifest backup, paired restore + rollback |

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

**Rollback** a bad migration/release (manifest-driven, audit F04):

```bash
ls -1t backups/manifests/*.manifest | head    # find the pre-deploy set
# data-only restore (newest paired db + both media sets, checksum-validated):
make prod-restore                              # = deploy/scripts/restore.sh --latest
# full release rollback — data AND the exact images that produced it:
deploy/scripts/restore.sh --backup <stamp>-pre-deploy --with-images
```

Restore prevalidates every artifact (sha256 + gzip integrity) BEFORE touching
anything live, takes its own `pre-restore` safety backup first, and is gated
behind a typed `RESTORE` confirmation (or `--yes`). The app entrypoint runs
additive `migrate --force` on restart; to restore WITHOUT migrating, temporarily
add `LUMEX_SKIP_MIGRATE=1` to `deploy/server.prod.env` (see restore.sh header).

---

## 4. Backups

```bash
make prod-backup                          # db + public media + private storage, keep 14d
make prod-backup RETENTION_DAYS=30
```

Writes under `./backups/` (git-ignored): `db/*.sql.gz`, `media/*.tar.gz`,
`media/*-private.tar.gz` and `manifests/*.manifest` (sha256 of every artifact +
the exact backend/client image IDs — audit F03/F04). mysqldump uses
`--single-transaction` (no table locks, consistent snapshot); every archive is
integrity-tested (`gzip -t`) before the backup is declared complete. Retention
prunes only files older than the window. **Copy the dumps off-host** — the
server disk is not an off-site backup.

### Encrypted off-site backup (prepared workflow)

Encrypt before anything leaves the host — the plaintext archives contain the
full database. Using age (or GPG symmetric) over ssh/rsync:

```bash
# one-time: install age and create the key OUTSIDE this repo
sudo apt-get install -y age
age-keygen -o ~/lumex-offsite.key   # prints "public key: age1..." — note it

# nightly push (extend the cron below): RECIP = the age1... public key above
RECIP=age1replacewithyourpublickey
for f in backups/db/*.sql.gz backups/media/*.tar.gz backups/manifests/*.manifest; do
  age --encrypt -r "$RECIP" -o "/offsite/lumex/$(basename "$f").age" "$f"
done
```

Restore from off-site: `age --decrypt -i ~/lumex-offsite.key file.age > file`,
place it back under `backups/`, then `deploy/scripts/restore.sh --backup <set>`
— the manifest checksums verify the decrypted copy automatically. GPG works the
same way (`gpg --symmetric --cipher-algo AES256`). Whatever tool you pick, the
key must never live on the LUMEX host or in the repo.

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

### Resource budget (4 vCPU / 6 GB VPS)

Every container limit and tuning knob is sized for the purchased server; the
sums leave ~1.5 GB headroom for the OS, Docker itself and backup bursts.

| Component | Setting | Where |
| --- | --- | --- |
| php-fpm pool | dynamic, max 16 children, idle shrink, `max_requests=500` | `deploy/docker/www-lumex.conf` |
| app container | 1536M limit | `compose.prod.yaml` |
| MySQL | buffer pool 1G (`MYSQL_BUFFER_POOL`), 60 connections, 2G limit | `compose.prod.yaml` + `.env.prod` |
| Redis (durable) | `noeviction` + AOF, 512mb, 640M limit — sessions/queue/Reverb can never be evicted | `compose.prod.yaml` |
| Redis (cache) | `allkeys-lru`, no AOF, 256mb, 320M limit — disposable cache only (`REDIS_CACHE_HOST`) | `compose.prod.yaml` |
| queue worker | `--memory=256`, 512M limit; scale to 2 if job volume grows | `compose.prod.yaml` |
| reverb / scheduler | 512M / 256M limits | `compose.prod.yaml` |
| logs | logrotate daily/100M, keep 14, compress (§4 host install) | `deploy/logrotate/lumex.conf` |

Watch the durable Redis headroom during operations:
`docker compose exec redis redis-cli -a "$REDIS_PASSWORD" info memory | grep used_memory_human`.
If it approaches `maxmemory`, writes will start failing loudly (by design — the
alternative is silently dropping queued jobs).

### Hosting-panel mode

If an existing panel already owns ports 80/443, do not stop it: set
`EDGE_BIND_IP=127.0.0.1`, move `HTTP_PORT`/`HTTPS_PORT` to free ports and let
the panel reverse-proxy in front — full steps in `deploy/tls/README.md`
(panel mode). Extend `TRUSTED_PROXIES` in `deploy/server.prod.env` for the
extra hop.

### General

- More queue throughput: `make prod-status` then
  `deploy/scripts/prod.sh scale queue 2` (budget above).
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

## 8. Staging acceptance runbook (U01–U13)

Staging = the purchased VPS (or an identical isolated host) with the real domain,
real TLS and seeded NON-production data. Legend:
**[repo]** = remediated and verified locally here; **[server]** = requires the
deployed stack — these are the checks that need actual server access.

**Required operator inputs:** domain + DNS A/AAAA records; TLS (Let's Encrypt or
CA cert); strong secrets for `deploy/.env.prod` + `deploy/server.prod.env`
(`APP_KEY` via `php artisan key:generate --show`, `REVERB_*` via
`php artisan reverb:install`); first admin via `make prod-artisan ARGS="lumex:admin:create"`;
real payment/SMS/email credentials when the business provisions them; off-site
backup destination + encryption key (§4).

| ID | What to verify on staging | Procedure | Local status |
| --- | --- | --- | --- |
| U01 | Auth/session matrix | Create isolated test accounts; exercise login/logout, session regeneration, token revocation, blocked user, password recovery + email verification (enable SMTP or `MAIL_MAILER=log`), bearer-vs-cookie interaction; probe cross-account IDOR (`GET /api/v1/orders/<other-id>` → 403/404) and capability escalation | **[repo]** policies + 273-test suite green |
| U02 | CSRF/CORS/proxy | Over HTTPS: stateful Sanctum cookie flow, `x-csrf-token` on POST, CORS allowlist rejects foreign origins, spoofed `X-Forwarded-*` from non-trusted IPs ignored | **[repo]** middleware/config; runtime check owed |
| U03 | Injection/XSS/uploads | Adversarial writes in isolation: SQLi probes on filters, stored-XSS attempts in content fields, mass-assignment on admin update endpoints, active-content upload rejection, private-media direct-URL bypass → 403/404 | **[repo]** validation layers; adversarial run owed |
| U04 | Frontend rendering | Screenshot matrix of every public route in hy/ru at mobile/tablet/desktop widths; keyboard navigation; settled empty/error states | **[repo]** build clean, no dev chunks; visual pass owed |
| U05 | Commerce lifecycle | Seed REAL delivery/payment methods (operator input — never invent options); full guest order with cash/bank transfer, coupon matrix, stock expiry, delivery transitions, partial collection, cancellation, return→refund | **[server]** |
| U06 | Financial coverage | Supplier debt, treasury, expenses, tax-inclusive pricing, journal reconciliation, refund outcomes | **[server]** |
| U07 | Production runtime | `make prod-deploy` clean build; `docker compose exec nginx nginx -t`; certbot issue + `certbot renew --dry-run`; `docker compose restart redis` → queued jobs survive (AOF); 24 h queue/scheduler/Reverb longevity; `docker compose down && up -d` (NO `-v`) → data persists; modest load test | **[repo]** F01/F06/pool/limits fixed; all runtime steps owed |
| U08 | Recovery/rollback | Deploy v1 → change → deploy v2; `restore.sh --latest`; tamper a copy of an artifact → checksum gate must fail; `restore.sh --backup <pre-deploy> --with-images` full rollback; off-site encrypt/decrypt drill | **[repo]** manifests/prevalidation/retag implemented; drill owed |
| U09 | External services/monitoring | Real SMTP/SMS delivery when provisioned; install logrotate from `deploy/logrotate/lumex.conf` against `docker volume inspect lumex-prod_lumex_storage --format '{{.Mountpoint}}'`; disk-growth watch; outbox retries | **[repo]** rotation config ready; install owed |
| U10 | Schema cleanliness | Fresh-vs-upgraded parity: migrate an old snapshot forward and diff schema (read-only queries; never delete rows by appearance) | **[server]** |
| U11 | Performance | p95 under representative load (k6/autocannon modest), `docker stats` memory profile vs the §7 budget, bundle transfer budget | **[server]** (R03 removed the bulk-walk hot paths) |
| U12 | Test fidelity | Full suites rerun in CI/local: server 273 tests/2314 assertions, client vitest 380+, pint, tsc, guards — green but SQLite/null-driver; production integration proven by U05–U07 | **[repo]** rerun at every release |
| U13 | Image secrets | After build: `docker history lumex/backend:latest` and `docker history lumex/client:latest` show no secret layers; `.dockerignore` keeps env/keys out | **[repo]** verified; history inventory owed |

---

## 9. Genuine launch blockers (what is NOT covered)

1. **TLS + domain are placeholders.** `example.invalid` in `lumex.conf` / env files
   and empty `deploy/tls/` must be replaced before serving real traffic.
2. **No external provider credentials.** Payments (card/Idram/Telcell/ArCa), SMS and
   transactional email remain disabled by design until the business supplies accounts.
3. **Off-site backup destination** is the operator's responsibility; the scripts write
   local `./backups/` only (the encrypted off-site workflow in §4 is prepared, the
   destination + key are operator inputs).
4. **Error tracking / APM / centralised log aggregation** are not wired (simple
   structured logs + rotation are). Add a tracker + DSN when one is provisioned.
5. **`server/docs/openapi.yaml`** still documents only health endpoints (carried over
   from V10) — not a runtime blocker, but stale for external integrators.
