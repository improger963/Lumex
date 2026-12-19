# LUMEX — Final System, Security, and Production Audit

## 1. Executive assessment

**Commercial launch recommendation: NO-GO in the audited state.** The repository has substantial implemented domain architecture, but confirmed deployment, collection, return, refund, privacy, and accounting defects prevent an evidence-backed launch approval. Completing an audit report does not certify every route or operation.

The most consequential findings are:
- The production frontend's default API URL cannot be constructed by the HTTP client (F02), and the MySQL 8.4 service receives a removed startup option (F01).
- Media backups and restores target different volumes from the running application; archive paths are also incorrect (F03). The documented rollback can restart the current image and immediately reapply migrations (F04).
- Public notification ownership is established from caller-supplied identifiers, not verified possession (F08). The common staff realtime channel bypasses capability-level confidentiality (F09).
- Bank confirmation and supplier invoice submission contain deterministic PHP runtime defects (F11, F17).
- Payment/refund settlement lacks locked, semantic exactly-once boundaries and aggregate funds limits (F13, F26, F27).
- Returns can reuse completed quantities, accept excessive quantities, and associate dispositions with another RMA's items (F20–F22).
- Known acquisition costs do not reach fulfillment consumption movements or COGS. Existing data corroborates this accounting discrepancy (F28).
- The backend lockfile has 26 dependency advisory entries affecting seven packages (F07). Advisory presence is confirmed; exploitability of every advisory is not.

Finding inventory: 35 source/configuration findings (29 P1, five P2, one P3), six conditional/suspected risks, and 13 verification gaps. Counts refer to report entries, not independently reproduced incidents; F07 groups dependency advisories and F16 describes an incomplete provider.

No confirmed P0 is assigned: this audit did not demonstrate an active critical compromise or actual destructive loss. P1 recovery and money-integrity defects still block launch. Absence of a P0 is not a security clearance.

| Assessment | Verdict | Basis |
| --- | --- | --- |
| Security readiness | Not ready | Notification ownership, realtime confidentiality, dependency advisories; authenticated adversarial verification incomplete. |
| Backend completeness | Substantial, not commercially complete | Concrete invoice, payment, return, refund, and accounting defects; Idram is a placeholder adapter. |
| Frontend completeness | Not verified; confirmed integration defects | Production API URL mismatch; guest settings call an administrative endpoint; inspected screenshots did not establish completed rendering. |
| Data integrity | Not ready | Missing known-cost COGS; unsafe quantity/funds boundaries; migration-history discrepancy requires reconciliation. |
| Performance | Not certified | Whole-collection fetching and request amplification; no representative production benchmark. |
| Production readiness | Not ready | MySQL startup incompatibility, broken media recovery, weak rollout gates, Redis eviction risk. |
| Commercial launch readiness | No-go | Fix launch blockers, reconcile accounting, and complete staging acceptance gates before real transactions. |

## 2. Scope, method, and evidence limits

Workspace: `/home/pc/Develop/Lumex`. Source baseline: Git commit `1f7423593433e88a20ce757118584770918fc059`. Working tree was clean before writing this report. All source paths below are relative to this workspace, and line references refer to the inspected baseline.

The work combined source/configuration inspection, route/contract tracing, existing migration and live MySQL metadata/data inspection, non-mutating HTTP checks, browser observation, local language-level reproductions, and dependency advisory checks. Historical completion reports and remembered fixes were not accepted as proof.

No application code or business records were changed. No branch, deployment, dependency installation, destructive security test, or source-code cloud upload was performed. This report is the only intended project-file change. Ordinary diagnostic HTTP/browser requests can produce normal logs or session activity; no business-operation form was submitted.

Evidence labels used below:
- **Source-confirmed:** the code/configuration defect is present. This does not assert that an affected production operation was executed.
- **Runtime/data-observed:** a read-only check or inspected screenshot established the stated observation.
- **Conditional/suspected:** impact depends on prerequisites or an unproven execution path.
- **Unverified:** insufficient safe runtime evidence; neither a pass nor a defect claim.

Severity: P0 critical security/data-loss risk; P1 high-priority commercial/security defect; P2 functional/performance issue; P3 minor quality/maintenance issue. Complexity estimates are engineering effort bands, not promises: S approximately one day or less; M approximately two to four days; L five or more days including focused tests/reconciliation. Dependencies and staging access may extend elapsed time.

### Evidence register

| ID | Observation | Interpretation / boundary |
| --- | --- | --- |
| E01 | Local `/api/v1/health/ready` and `/api/v1/settings` returned HTTP 200. | Those reads were available locally; not production readiness, authenticated behavior, or full checkout proof. |
| E02 | Live MySQL 8.4.13 contained four orders, six products, eight users, four inventory balances, four payment transactions, and zero refunds. Payment and delivery method tables each contained zero rows. | Small local dataset; absence of methods requires provisioning before commerce acceptance. Record provenance is not established by counts. |
| E03 | Captured intents showed 20,000,000 minor units collected and zero refunded. Existing order-item fulfilled cost snapshots totaled 12,000,000 minor units. Four consumption movements had null unit cost. Receivables recognized 20,000,000 minor units with COGS zero. | Concrete accounting discrepancy consistent with F28; not a claim that all historical periods or statutory reports were audited. |
| E04 | Opening stock was 40 quantity units; reservations created eight and consumption removed eight; on-hand was 32 and reserved zero. No negative or oversubscribed balances were found in the checked balances. All four balances had known average costs. | Checked stock aggregates reconcile. This does not validate every reservation/transfer/count race or valuation history. |
| E05 | Twelve financial posting jobs were posted. Checked journal-line groups were balanced; checked order-item/order relations had no orphans; checked payment intent/attempt/type transaction groups had no duplicates. | Structural balance is not economic correctness. It does not exclude F13/F27 under concurrency or F28's missing COGS. |
| E06 | Live migration history included `2026_12_18_007000_complete_storefront_integration`, absent from the inspected 52-file migration directory. PK/unique/FK constraints were present across many tables. | History/repository discrepancy is observed; its origin and resulting schema equivalence remain unverified. Constraint presence is not a comprehensive orphan/index certification. |
| E07 | Earlier client TypeScript `--noEmit` check passed. Client `npm audit` reported zero advisories across 479 dependencies. Selected PHP and deployment shell syntax checks passed. | These checks do not execute business paths, demonstrate production rendering, or prove absence of vulnerabilities. No full fresh production build/test suite is claimed. |
| E08 | Rechecked `composer audit --locked --no-interaction --format=plain` returned 26 advisory entries affecting seven packages and a nonzero exit. | Lockfile exposure confirmed; no packages were changed. See F07. |
| E09 | Browser continuation visited `/`, `/catalog`, `/login`, and `/admin/login` without login or form submission. It reported guest 401s for admin settings/auth-me, some 429s, and successful catalog/content/chat/wishlist reads. Aggregate log: 427 network requests including Vite resources, 111 console resource failures. | These totals are not a production API-load benchmark; an unauthenticated auth-me 401 alone is not a defect. |
| E10 | Inspected `/tmp/lumex_home_desktop.png` and `/tmp/lumex_catalog.png` showed the full-screen Armenian catalog-preparation loader. | The delegate's description of settled pages was not supported by the inspected images. Completed home/catalog rendering remains unverified; an infinite loader was not proven. Screenshots are transient local evidence, not bundled deliverables. |
| E11 | Docker socket access was denied, and noninteractive sudo required authentication. | Production container startup, nginx validation, resource measurements, restore, and worker behavior were not runtime-verified. No permission escalation or deployment was performed. |
| E12 | `git ls-files` checks found no tracked actual environment/private TLS-key targets in the checked paths. | No credential disclosure is reported. This is not a complete Git-history, image-layer, or external secret inventory. |
| E13 | JavaScript URL reproduction: `/api/v1` throws `TypeError: Invalid URL`; `https://shop.example/api/v1` produces a doubled API prefix; an origin-only absolute base produces the intended path. PHP reproduction confirmed an array-return closure rejects an object with `TypeError`. | Non-mutating language-level corroboration of F02/F17; not execution of invoice writes. |

### Coverage matrix

| Area | Source-level coverage | Runtime assurance |
| --- | --- | --- |
| Auth, Sanctum, CSRF/CORS, RBAC | Bootstrap, middleware/route/policy boundaries and cookie/configuration architecture assessed. | Guest reads only; login, recovery, verification, revocation, cross-account escalation matrix unverified. |
| Catalog, pricing, promotions, cart, checkout | HTTP mappings, settings, pricing snapshots and reservation/order boundaries assessed. | Catalog/content reads observed; order placement and promotional edge-case acceptance not executed. |
| Inventory, warehouses, procurement | Movement/reservation/fulfillment and invoice matching inspected; live aggregate stock checked. | No transfer, receipt, invoice, stock-count, or concurrent mutation executed. |
| Orders, payments, delivery | Lifecycle and manual settlement/provider paths assessed. | Existing records inspected; collection, delivery transition, failure recovery not executed. |
| Returns, refunds, finance | Eligibility, receipt/disposition, restock, funds settlement, receivable and posting boundaries inspected. | Aggregate accounting discrepancy observed; no real return/refund or accounting mutation performed. |
| CRM, reporting, CMS, media | Route/service surfaces and their authorization/integration architecture assessed. | No complete authenticated CRUD/report reconciliation or adversarial upload/private-file matrix. |
| Chat, notifications, Reverb | Identity, conversation binding, event payloads and channel authorization traced. | Guest reads observed; privacy and capability findings are source-confirmed, not tested against third-party records. |
| Storefront routes | Router covers home/catalog/category/brand/product/search, wishlist/compare, cart/checkout, order views/tracking, account, auth, contact/legal/CMS and development pages. | Broad earlier guest pass encountered failures; focused continuation did not establish settled home/catalog. Not every route rendered successfully. |
| Admin routes | Router includes dashboard/action center, catalog, orders/RMA, customers, promotion/coupon, warehouse/procurement/inventory, chat/outbox, content/media, finance/treasury/reports, payments/refunds, CRM/users/settings/audit. | Visiting admin login is not authenticated admin verification. Mutating actions were intentionally not submitted. |
| Database and infrastructure | Migrations/live metadata, selected integrity aggregates, production Compose/Docker/nginx/deploy/recovery scripts assessed. | Local MySQL available; production Docker, backup/restore drill and representative load unavailable. |
| Cleanliness | Public dev tooling, bulk-loading compatibility layer, placeholders, configuration and legacy comments assessed. | No deletion/rewrite recommended without ownership/usage checks. |

## 3. Confirmed findings

### F01 — P1 — Production MySQL receives a removed startup option
- Module / status: Production database; source-confirmed configuration incompatibility.
- Location: `compose.prod.yaml:142–147`, especially line 145.
- Evidence / root cause: `mysql:8.4` is launched with `--default-authentication-plugin=caching_sha2_password`. MySQL removed `default_authentication_plugin` in 8.4.0; see the official [removed-options documentation](https://dev.mysql.com/doc/refman/8.4/en/added-deprecated-removed.html).
- Impact: The intended database service cannot reliably start with this option, blocking dependent application services. Actual production startup was not executed.
- Concrete fix: Remove the obsolete option, retain the supported 8.4 authentication default, and verify existing account/plugin compatibility in an isolated copy before upgrading persistent data.
- Complexity: S for configuration; M with upgrade/startup acceptance.
- Remediation status (Remediation 04, 2026-12-20): RESOLVED in code. The `--default-authentication-plugin` flag is removed from the `mysql` command in `compose.prod.yaml`; MySQL 8.4's default `caching_sha2_password` is retained (supported by pdo_mysql/PHP 8.x), and the command now carries the tuned buffer-pool/connection flags for the 6 GB VPS. `docker compose config` validates. REMAINING: [server] fresh isolated MySQL startup + account/plugin compatibility verification on the purchased VPS (U07; Docker daemon was unavailable locally).

### F02 — P1 — Production API-base configuration breaks every constructed API URL
- Module / status: Client production integration; source-confirmed and language-reproduced.
- Location: `compose.prod.yaml:47`; `deploy/docker/Dockerfile.client:25`; `client/src/services/http/client.ts:105–107,139–140`.
- Evidence / root cause: Build defaults supply `/api/v1`; `buildApiUrl` appends `/api/v1` and calls one-argument `new URL`. A relative result throws; an absolute base already containing the prefix doubles it (E13).
- Impact: The default production bundle cannot issue its normal API requests. Development using an absolute origin does not establish production compatibility.
- Concrete fix: Define the base contract as an origin or resolve relative configured bases against the browser origin, append the API prefix exactly once, and align Compose, Dockerfile, examples and tests.
- Complexity: S; test same-origin relative, absolute-origin, trailing-slash and prefixed inputs.
- Remediation status (Remediation 04, 2026-12-20): RESOLVED in code and tested. `client.ts` now defines the base contract as an ORIGIN or empty (same-origin default): the exported pure `normalizeApiBase()` trims trailing slashes and a trailing `/api/v1` so `buildApiUrl` appends the prefix exactly once, and `buildApiUrl` resolves a relative result against `window.location.origin` instead of throwing. `compose.prod.yaml`, `Dockerfile.client`, `deploy/.env.prod.example` and `client/.env.production.example` all default to the empty same-origin value. `apiBaseUrl.test.ts` (8 contract tests) green; full client suite 384/384. REMAINING: [server] U02/U04 — real HTTPS calls through the edge on staging.

### F03 — P1 — Media backup/restore use wrong volumes and archive paths
- Module / status: Recovery; source-confirmed, no recovery operation executed.
- Location: `deploy/scripts/backup.sh:55–66`; `deploy/scripts/restore.sh:62–78`; `compose.prod.yaml:17,33–36,188–193`.
- Evidence / root cause: Scripts address `lumex-prod_media_public`/`lumex-prod_storage`; Compose declares `lumex_media_public`/`lumex_storage`, normally producing `lumex-prod_lumex_media_public`/`lumex-prod_lumex_storage`. Backup mounts the volume at `/src` but passes `.` or `app/private` to `tar -C` without anchoring them there.
- Impact: Public media can be archived from the throwaway container's working directory/root instead of the upload volume; private media archiving can fail. Restore writes a different volume from the application's, so a database-only dump is not proof of recoverable uploads.
- Concrete fix: Resolve actual Compose volume names, anchor archive paths to `/src` and extraction paths to `/dst`, validate volume existence and archive contents, and test paired public/private recovery in isolated volumes.
- Complexity: M. Do not test against live volumes.
- Remediation status (Remediation 04, 2026-12-20): RESOLVED in code. `_prod_common.sh` gained `resolve_volume()` — it derives the real Compose-prefixed name (`lumex-prod_lumex_media_public` etc. from the compose `name:` key, overridable via `COMPOSE_PROJECT_NAME`) and fails loudly if the volume does not exist. `backup.sh` mounts the resolved volume at `/src`, anchors `tar -C` inside it, checks the subpath exists, and integrity-tests every dump/archive (`gzip -t` + size floor). `restore.sh` mounts the resolved volume at `/dst` and extracts into the anchored subpath. `bash -n` + `compose config` green. REMAINING: [server] U08 — isolated paired public/private recovery drill (Docker daemon unavailable locally).

### F04 — P1 — Documented restore is not a coherent release rollback
- Module / status: Recovery/rollout; source-confirmed workflow defects.
- Location: `deploy/scripts/restore.sh:25–27,55–59,72–84`; `deploy/docker/entrypoint.sh:49–58`; `compose.prod.yaml:55,77,96,114`.
- Evidence / root cause: `--latest` selects only a DB dump despite documenting paired media; media validation happens after DB import; restart uses current mutable image tags and the entrypoint migrates the restored database forward again.
- Impact: A failed release can remain unrecoverable even after a dump import, or DB/media can represent different snapshots. No actual data loss or successful restore is claimed.
- Concrete fix: Use a manifest tying DB/media checksums to immutable image digests; prevalidate all artifacts; restore into an isolated environment first; select the matching prior release and explicitly control migration execution during recovery.
- Complexity: L including a measured recovery drill and operator runbook correction.
- Remediation status (Remediation 04, 2026-12-20): RESOLVED in code. Every backup now writes a manifest (`backups/manifests/*.manifest`) with sha256 of all three artifacts plus the exact backend/client image IDs. `restore.sh --latest|--backup <set>` selects a PAIRED db+media set, PREVALIDATES checksums and gzip integrity before touching anything live, takes its own `pre-restore` safety backup, and `--with-images` retags `lumex/backend:latest`/`lumex/client:latest` to the recorded image IDs so code and data roll back together. Migration execution is explicitly controlled: additive `migrate --force` runs on restart, and `LUMEX_SKIP_MIGRATE=1` (entrypoint opt-out) covers restore-against-old-code. `docs/DEPLOYMENT.md` §3/§4, the Makefile `prod-restore` target and the U08 runbook row were corrected. REMAINING: [server] U08 measured drill incl. checksum-tamper and immutable-release rollback.

### F05 — P1 — Deployment proceeds after failed safety gates and checks liveness as readiness
- Module / status: Production rollout; source-confirmed.
- Location: `deploy/scripts/deploy.sh:32–35,41–43,68–76`; `compose.prod.yaml:69–70`.
- Evidence / root cause: Missing TLS only warns; backup failure warns and continues; success probes `/up`, not `/api/v1/health/ready`. Successful `migrate:status` execution is labeled “migrations in sync” without checking pending status.
- Impact: A rollout can proceed without recovery material or TLS and announce success without business dependencies being ready. Loopback HTTP redirects/TLS hostname behavior are additionally unverified.
- Concrete fix: Fail preflight on required TLS/artifact failures; make any explicit emergency bypass visible and separately approved; probe HTTPS readiness using the intended host; verify pending migrations, worker and scheduler operation before success.
- Complexity: M.
- Remediation status (Remediation 04, 2026-12-20): RESOLVED in code. `deploy.sh` is fail-closed: missing TLS aborts unless the explicit `--allow-missing-tls` emergency bypass is passed (warned loudly); a failed pre-deploy backup aborts the deploy unless `--skip-backup` is explicit; success now requires `/api/v1/health/ready` through the edge (not just `/up` liveness), an explicit pending-migration check (`migrate:status --json` → no `"pending":true`), and queue/scheduler/reverb actually running. REMAINING: [server] U07 — live rollout, HTTPS hostname/redirect behaviour and the intended-host probe on the purchased VPS.

### F06 — P1 — Cache eviction policy also applies to queue/session data
- Module / status: Redis durability; source-confirmed configuration risk.
- Location: `compose.prod.yaml:165–177`; `deploy/server.prod.env.example:55,67,69–72`.
- Evidence / root cause: One Redis instance uses `allkeys-lru` and a default 512 MB maxmemory while sessions, queue and cache use Redis. Logical DB numbers do not isolate memory or eviction policy.
- Impact: Under memory pressure, queued work and sessions can be evicted like cache entries. AOF does not prevent policy-driven deletion. No eviction incident was observed.
- Concrete fix: Isolate disposable cache from durable queue/session state, or use a deliberately sized no-eviction durable instance with monitored headroom and controlled failure behavior; preserve authentication and persistence.
- Complexity: M; validate restart, backlog and memory-pressure behavior in staging.
- Remediation status (Remediation 04, 2026-12-20): RESOLVED in code. The stack now runs TWO Redis services: `redis` (durable — sessions, queue, Reverb; `noeviction` + AOF, 512mb, 640M container limit, requirepass kept) and `redis-cache` (disposable — application cache only; `allkeys-lru`, no AOF, 256mb, 320M limit). Wiring: `REDIS_CACHE_HOST` in the shared Laravel env → `config/database.php` 'cache' connection (falls back to `REDIS_HOST`); the entrypoint waits for both hosts. Env examples updated. Eviction can now only ever drop rebuildable cache entries. REMAINING: [server] U07 — restart/backlog/memory-pressure validation on staging.

### F07 — P1 — Backend lockfile contains published security advisories
- Module / status: Dependencies; advisory presence confirmed by E08, application exploitability conditional.
- Location: `server/composer.lock:825–826,4596–4597,4914–4915,4997–4998,5116–5117,5200–5201,6266–6267`.
- Evidence / root cause: Guzzle 7.18.0 and Symfony error-handler/http-foundation/http-kernel/mailer/mime/routing 7.4.26 are affected by 26 advisory entries. Examples: Guzzle [GHSA-jxpx-53gf-mvvw](https://github.com/guzzle/guzzle/security/advisories/GHSA-jxpx-53gf-mvvw), Symfony [CVE-2026-149628](https://symfony.com/cve-2026-149628), [CVE-2026-149602](https://symfony.com/cve-2026-149602), [CVE-2026-149610](https://symfony.com/cve-2026-149610) and [CVE-2026-149606](https://symfony.com/cve-2026-149606).
- Impact: Unpatched HTTP/proxy/signature, session/cache and mail-processing issues create avoidable security exposure. Advisory entries may overlap across packages; they are not 26 independently demonstrated application exploits. PostgreSQL session and Symfony HttpCache/access-control prerequisites, for example, were not established here.
- Concrete fix: Perform a compatible targeted dependency update to patched releases (the audited ranges indicate Guzzle 7.19.1 and Symfony 7.4.27 on these lines), re-audit, and regression-test proxy/IP handling, signed URLs, uploads, sessions and mail. Do not suppress advisories as remediation.
- Complexity: M; no dependency update was performed in this audit.
- Remediation status (Remediation 01, 2026-12-19): RESOLVED in code. Targeted compatible updates landed; `composer audit` now reports zero advisories and the full server suite (253 tests, 2117 assertions) is green. REMAINING: the U02 staging regressions (proxy/IP handling, signed URLs, uploads, sessions, mail) still require HTTPS staging verification after the dependency updates.

### F08 — P1 — Guest notification identifiers are treated as ownership proof
- Module / status: Notifications/privacy; source-confirmed authorization weakness.
- Location: `server/app/Services/Communication/NotificationCenter.php:87–111`; `server/app/Http/Controllers/Api/V1/NotificationController.php:36–43,51–64,70–76`; `server/app/Http/Requests/NotificationIdentityRequest.php:26–45`.
- Evidence / root cause: Guests supply email/visitor identity; the query ORs these buckets. An authenticated account's email is fixed, but its visitor ID is still supplied by the caller. Filtering on a claimed identifier is not proof of ownership.
- Impact: Knowledge of a matching email or visitor ID can expose another recipient's notifications; the same identity is used for read-state changes. No real third-party data was retrieved to demonstrate this.
- Concrete fix: Scope authenticated access to account identity and securely bound guest identities; use a signed, expiring server-issued guest capability or verified contact-ownership flow. Do not accept arbitrary email as a read credential.
- Complexity: M with guest/account and cross-recipient regression tests.
- Remediation status (Remediation 01, 2026-12-19): RESOLVED in code. `NotificationIdentityRequest` deleted; bell identity now derives only from the server-verified session (account email) and a new `GuestAccess` service that issues an encrypted, expiring, HttpOnly cookie at the moments a guest identity is genuinely established (guest checkout placement, visitor chat start/message). Caller-supplied `email`/`visitorId` query and body params are no longer read by the bell; guest-order bell rows are keyed by the order's server-side `visitor_id`. The client no longer sends identity claims (`notification.ts`, `notificationTransport.ts`, `facadeContracts.ts`, `useCommunication.ts`). Regression tests: `NotificationContractTest` (claims yield nothing; bound cookie reads and marks its own bucket). REMAINING: pre-fix bell rows written keyed by a claimed email are not reachable through the bell for guests (no data mutation was performed — non-destructive constraint); a verified contact-ownership recovery flow remains future work.

### F09 — P1 — Any staff capability grants access to sensitive common-channel events
- Module / status: Reverb/RBAC; source-confirmed confidentiality failure.
- Location: `server/routes/channels.php:34–38`; `server/app/Services/Communication/ChatEngine.php:767–797`; `server/app/Events/ChatEvent.php:55–64,77–90`.
- Evidence / root cause: The `admin` channel accepts `isStaff()`, while complete chat message payloads are sent to it. Capability filtering after delivery in the client cannot enforce confidentiality.
- Impact: A staff member without chat/inbox permission can receive support transcripts through the shared channel. Other common-channel event classes require the same capability review; this is not public anonymous broadcasting.
- Concrete fix: Separate capability-authorized channels or send only nonconfidential invalidation signals on the common channel and fetch details through authorized APIs. Apply deny-by-default authorization to each sensitive audience.
- Complexity: M.
- Remediation status (Remediation 01, 2026-12-19): RESOLVED in code. `routes/channels.php` now authorizes `admin.chats` (chats/inbox capability) and `admin.commerce` (any of orders/payments/delivery/returns/finance) alongside the retained non-confidential `admin` (isStaff). `ChatEvent` staff envelopes moved to `admin.chats`; `CommerceEvent`, the `OrderEvent` admin side and `FinanceEvent` moved to `admin.commerce`; `admin` keeps only non-confidential operational events. The client mirrors the capability gate (`permissions.ts`), carries the session's permission list into the realtime session context (`providers.tsx`), maps the new channels (`ReverbTransport.ts`) and joins each confidential topic only when the session holds a capability (`AdminLayout.tsx`). Tests: `BroadcastingAuthContractTest` (per-capability channel authorization, both directions) and client realtime tests. REMAINING: channel authorization was verified with the null broadcast driver (U12); a live Reverb staging check is still owed.

### F10 — P1 — Return restock acquisition costs are broadcast to the customer audience
- Module / status: Commercial confidentiality; source-confirmed payload exposure.
- Location: `server/app/Http/Controllers/Api/V1/Admin/AdminReturnController.php:319–334`; `server/app/Events/CommerceEvent.php:59–65,73–89`.
- Evidence / root cause: The restock hint includes `cost_minor` and sets `customerUserId`. CommerceEvent sends the same hint to admin and owner customer channels, without an audience-specific projection.
- Impact: A subscribed owning customer can receive internal acquisition/restock costs. This does not mean unrelated customers or anonymous visitors can subscribe.
- Concrete fix: Remove internal costs from customer events and construct separate staff/customer payload projections; review other hints and actor metadata for the same audience mismatch.
- Complexity: S–M.
- Remediation status (Remediation 01, 2026-12-19): RESOLVED in code. `CommerceEvent` is staff-only (`admin.commerce`); the owning customer now receives a separate `CustomerCommerceEvent` on `customer.{userId}` projected through an ALLOWLIST (`orderId`, `rma`, `status`) with a `system` actor, so `cost_minor` and any future hint key can never reach the customer projection. `RecordsCommerceMutation` dual-dispatches both projections; `RecordCommerceAudit` still records one audit row per mutation. Tests: `CommerceContractTest`, `FinanceIntegrationContractTest` (full suite green). REMAINING: none identified for this finding; the staff hint itself remains confidential by design and rides only the capability-gated channel.

### F11 — P1 — Bank confirmation transaction omits a required closure capture
- Module / status: Bank collection; source-confirmed deterministic failure.
- Location: `server/app/Actions/Payment/ConfirmBankTransfer.php:50–54,67–71`; caller `server/app/Http/Controllers/Api/V1/Admin/AdminPaymentController.php:273–285`.
- Evidence / root cause: The transaction closure does not capture `$receivedMinor`, but uses it in metadata and logging. A valid bank confirmation reaches an undefined-variable error under Laravel's error handling.
- Impact: Authorized reconciliation cannot reliably complete; the transaction can roll back instead of recording received funds. No confirmation was executed during this audit.
- Concrete fix: Capture the variable explicitly, test exact/partial/excess received amounts and rollback, and ensure reported received money remains distinct from applied capture money.
- Complexity: S; partial-payment continuation also requires F15.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. The `ConfirmBankTransfer` transaction closure now explicitly captures attempt, actor, received amount, capture amount, reference and notes; the capture amount is `min(received, attempt amount)` and metadata keeps `received_minor` distinct from the applied capture money, so reported received funds never get conflated with captured funds. The partial-bank remainder path (F15) is exercised end-to-end in `AuditRemediation02ContractTest`. REMAINING: none for this finding.

### F12 — P2 — Payment-intent cancellation omits its reason from the closure
- Module / status: Payment lifecycle; source-confirmed deterministic failure.
- Location: `server/app/Services/Payments/PaymentEngine.php:390–403`.
- Evidence / root cause: The transaction captures intent/actor but reads uncaptured `$reason` in the status transition.
- Impact: Cancelling a nonterminal intent can fail and roll back pending-attempt cancellation.
- Concrete fix: Capture the reason and test custom/default reasons and terminal no-op behavior.
- Complexity: S.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `cancelPaymentIntent` captures the reason in the transaction closure and `transitionIntentStatus` uses `$reason ?: 'cancelled'`; open pending/authorized attempts are cancelled with the intent. Contract test covers a custom-reason cancellation cascading to open attempts. REMAINING: none for this finding.

### F13 — P1 — Payment capture is not serialized or semantically idempotent
- Module / status: Collection/data integrity; source-confirmed race boundary, no concurrent settlement executed.
- Location: `server/app/Services/Payments/PaymentEngine.php:186–212,266–295,445–477`.
- Evidence / root cause: Capture checks a model's status before the transaction, without a locked recheck/CAS; each ledger execution gets a random UUID. Intent counters use refresh/read/add/save. Multiple pending attempts can also be opened before a capture without an active-attempt invariant.
- Impact: Concurrent confirmation can append duplicate economic capture records, overcollect an intent through distinct attempts, or lose counter increments. Finance source keys based on newly created transaction IDs do not deduplicate the underlying economic event. Existing checked rows had no duplicate capture groups; actual provider double charging is not demonstrated.
- Concrete fix: Lock intent/order/attempt in a consistent order, recheck status and aggregate outstanding funds, claim capture once, enforce a stable semantic ledger key and provider idempotency, and atomically update counters.
- Complexity: L with MySQL concurrent-process and retry tests.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `capturePayment`/`createAttempt` now lock intent first then attempt in a consistent order, recheck the locked status, enforce the active-attempt invariant (no open sibling while capturing), revalidate the aggregate outstanding cap (`capture_exceeds_outstanding`), claim the capture once via CAS, and carry the stable semantic ledger key `capture:attempt:{id}` so a replayed confirmation can never append a second economic record; counters are updated atomically under the lock. Tests: capture cap, replay idempotency, single open attempt, overcollection refusal. REMAINING: concurrent-process MySQL acceptance tests under real parallel workers are owed on staging; the logic-level serialization is proven in the contract suite.

### F14 — P1 — Explicit failure can overwrite a captured attempt
- Module / status: Payment lifecycle; source-confirmed reachable administrative defect.
- Location: `server/app/Services/Payments/PaymentEngine.php:369–377`; `server/app/Http/Controllers/Api/V1/Admin/AdminPaymentController.php:315–321`.
- Evidence / root cause: The authorized fail endpoint unconditionally changes attempt status to failed without terminal guards or a compensating monetary transition.
- Impact: Captured ledger/intent facts can conflict with failed attempt state; the captured-attempt guard can stop protecting against later attempts. This is not an unauthenticated endpoint.
- Concrete fix: Enforce an explicit transition matrix under lock; reject late failure of captured attempts and represent actual money corrections through refund/reversal/reconciliation workflows.
- Complexity: M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `failPayment` applies an explicit transition matrix under lock: a captured attempt throws (the admin endpoint returns 409 `ATTEMPT_NOT_FAILABLE`; money corrections go exclusively through refund/reversal reconciliation), terminal failed/cancelled replays are a no-op, and pending/authorized attempts fail cleanly. The fix also corrected a genuine defect the new tests exposed: the failure log referenced a nonexistent `$attempt->intent_id` attribute, which was caught by the controller's RuntimeException handler and turned every legitimate pending-attempt failure into a misleading 409. Tests: captured refusal, clean pending failure, terminal replay. REMAINING: none for this finding.

### F15 — P1 — Legitimate partial collection cannot open the remainder attempt
- Module / status: Partial payment; source-confirmed.
- Location: `server/app/Services/Payments/PaymentEngine.php:186–201`; `server/app/Actions/Payment/ConfirmBankTransfer.php:46–48,57–61`.
- Evidence / root cause: Bank confirmation is designed to capture only the received portion, but `createAttempt` rejects any intent with any captured attempt, even when collected is less than its amount.
- Impact: After a partial collection, the remaining debt cannot use the ordinary same-intent attempt path. F11 currently blocks that bank path earlier; fixing F11 alone is insufficient.
- Concrete fix: Permit a new serialized remainder attempt when aggregate outstanding is positive, while enforcing F13's active-attempt and funds invariants.
- Complexity: M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `createAttempt`'s only collection guard is now the aggregate outstanding (`amount_minor - collected_minor`), so a partially collected intent can open its remainder attempt while F13's open-attempt invariant and funds cap still hold. Tested: partial collection → remainder attempt → remainder confirmation reaches fully collected; a third attempt after full collection is refused (`PAYMENT ALREADY COLLECTED FOR THIS INTENT`). REMAINING: none for this finding.

### F16 — P1 — Idram configuration presence does not mean an implemented payment provider
- Module / status: Online payments/completeness; source-confirmed missing implementation, launch impact conditional on offering Idram.
- Location: `server/app/Services/Payments/Providers/IdramPaymentProvider.php:45–69,84–112,115–154`.
- Evidence / root cause: Initialization invents a local reference with no redirect; callback validity and signature verification always fail; cancel/refund/status are placeholders. `isConfigured` only checks configuration presence, while capabilities advertise operations.
- Impact: Supplying merchant credentials alone cannot make online payments functional. The adapter must remain disabled; the audit does not claim successful online payment or exploitable Idram callback processing.
- Concrete fix: Require implemented-and-tested readiness before activation; use official merchant specifications for signatures, reference/amount/currency binding, redirect, capture, reconciliation and supported refunds. Otherwise visibly offer only supported methods.
- Complexity: L, dependent on provider documentation and sandbox access.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED honestly — the provider now cannot masquerade as configurable. `IdramPaymentProvider::isImplemented()` returns false, `isConfigured()` requires an implementation in addition to credentials, and every advertised capability (initialize/capture/authorize/callback/refund/status) is false even with full merchant configuration present. The provider stays visibly disabled; no fabricated provider responses exist anywhere. Contract test asserts all-false capabilities with complete credentials. REMAINING: activation remains blocked on official merchant specifications and sandbox access; S01 webhook hardening is a prerequisite before any online-provider activation. The client never consumes provider capabilities, so no frontend change was required.

### F17 — P1 — New supplier invoice transaction returns the wrong declared type
- Module / status: Procurement; source-confirmed deterministic TypeError.
- Location: `server/app/Actions/Procurement/PostSupplierInvoice.php:64,167–179`.
- Evidence / root cause: Transaction closure is declared `: array` but returns a SupplierInvoice model. The surrounding code expects that model. PHP syntax lint passes, but the equivalent array-return/object-return reproduction fails (E13).
- Impact: A new invoice reaching this return fails and rolls back its writes; replaying an already-existing idempotency key is a different branch and does not establish new submission works.
- Concrete fix: Make the closure return SupplierInvoice and keep the outer array contract coherent; test new submissions and idempotent replay.
- Complexity: S.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. The transaction closure of `PostSupplierInvoice` is declared and returns `SupplierInvoice`, matching the surrounding contract. Procurement contract tests cover new submissions and idempotent replay of an existing key. REMAINING: none for this finding.

### F18 — P1 — Supplier receipt matching uses a multirow subquery as a scalar
- Module / status: Procurement; source-confirmed SQL construction defect.
- Location: `server/app/Actions/Procurement/PostSupplierInvoice.php:89–94`.
- Evidence / root cause: `where('goods_receipt_id', subquery)` compares one value to every posted receipt ID rather than using membership or a receipt relationship.
- Impact: With multiple posted receipts, MySQL can raise “Subquery returns more than 1 row,” blocking invoice matching even after F17 is fixed. That multi-receipt mutation was not executed here.
- Concrete fix: Use a correctly scoped posted-receipt relationship/membership query, bind it to the invoice supplier and relevant purchase order, and test multiple posted receipts.
- Complexity: S–M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. Posted-receipt matching now uses a correctly scoped membership (`whereIn`) over receipts bound to the invoice's supplier and purchase order instead of a scalar multirow subquery; multiple posted receipts no longer raise "Subquery returns more than 1 row". Procurement tests cover the multi-receipt path. REMAINING: none for this finding.

### F19 — P1 — Fractional invoiced quantities are truncated during eligibility matching
- Module / status: Procurement quantities; source-confirmed arithmetic defect.
- Location: `server/app/Actions/Procurement/PostSupplierInvoice.php:100–110`.
- Evidence / root cause: The sum of decimal invoice quantities is cast to integer before subtraction from accepted quantity. Example: already invoiced 1.5 becomes 1, overstating remaining eligibility by 0.5.
- Impact: Matching can fail to flag over-invoicing of measured goods. This action records discrepancies and does not itself post a liability; actual duplicated supplier debt was not established.
- Concrete fix: Use the shared fixed-precision quantity representation throughout matching; account for current-batch quantities and serialize matching with the authoritative receipt item.
- Complexity: M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. Invoice quantity eligibility matching now compares decimal quantities through the shared fixed-precision (bcmath SCALE 3) representation; the integer cast that truncated e.g. 1.5 invoiced to 1 is gone, so fractional over-invoicing is correctly flagged. Procurement tests cover fractional quantities. REMAINING: none for this finding.

### F20 — P1 — Completed returns become eligible again
- Module / status: Return eligibility; source-confirmed.
- Location: `server/app/Services/Returns/ReturnEngine.php:78–80,399–425`; `server/app/Http/Requests/CreateReturnRequest.php:26–28`.
- Evidence / root cause: Committed quantity calculation excludes completed requests. Validation runs before transaction/row locking, and same-input duplicate items are not cumulatively reserved by this loop.
- Impact: The same fulfilled goods can be requested again after completion; concurrent or repeated-input requests can exceed the remaining quantity. No repeat return was created during the audit.
- Concrete fix: Track cumulative accepted/returned quantities across completed and active RMAs, aggregate duplicate input lines, and validate/reserve eligibility under order-item locks within the creation transaction.
- Complexity: M–L.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. Return creation locks the order items inside the transaction, aggregates duplicate input lines into one return item, and computes committed quantity across completed requests (`received ?? approved ?? requested`) and active requests (`max(requested, approved)`); over-eligibility is refused with `quantity_exceeds_eligible` under the lock. Tests: duplicate-line aggregation and a completed RMA permanently consuming its eligible units. REMAINING: none for this finding.

### F21 — P1 — Return approved/received quantities are not bounded by authoritative quantities
- Module / status: Return authorization/receipt; source-confirmed.
- Location: `server/app/Services/Returns/ReturnEngine.php:130–138,178–198`; `server/app/Http/Requests/AuthorizeReturnRequest.php:25–26`; `server/app/Http/Requests/RecordReturnReceiptRequest.php:24–25`.
- Evidence / root cause: Approval accepts caller quantities without requested/remaining caps; receipt accepts nonnegative quantities without an approved cap. The receipt request comment claiming the engine rejects over-receipt is not implemented.
- Impact: Operator error or an authorized malicious actor can record goods beyond authorized/fulfilled quantities and distort refund/restock decisions.
- Concrete fix: Enforce item membership and approved <= requested/remaining, received <= approved, with fixed-precision quantities and locked state checks; reject unknown keys and cumulative over-receipt.
- Complexity: M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. Approval rechecks under the request lock: unknown keys are refused (`unknown_order_item`), approved quantities are fenced by requested (`approved_exceeds_requested`) and by eligible units (`approved_exceeds_eligible_units`); receipt is fenced by approved (`received_exceeds_approved`). Tests cover all three fences plus the full-approval default. REMAINING: none for this finding.

### F22 — P1 — Dispositions can reference another RMA's item and overstate physical goods
- Module / status: Returns/inventory; source-confirmed relational and quantity integrity defect.
- Location: `server/app/Http/Requests/RecordReturnDispositionsRequest.php:25–27`; `server/app/Services/Returns/ReturnEngine.php:249–268`; `server/app/Actions/Order/RestockReturnItems.php:53–58,74–98`.
- Evidence / root cause: The disposition stores an unrestricted item ID and quantity alongside the current RMA ID. Restock filters dispositions by RMA but follows the referenced returnItem/orderItem without enforcing that item's RMA membership. Cumulative disposition quantities are not capped to receipt, and repeated disposition creation is allowed while under inspection.
- Impact: An authorized disposition/restock operation can return unrelated goods to stock or fabricate excessive resellable quantities. A simple FK to an existing item does not enforce the two parent IDs agree.
- Concrete fix: Resolve items through the current RMA relationship, lock their quantity budgets, cap total dispositions/restocked quantities to received goods, and enforce stable operation identities and suitable relational constraints.
- Complexity: L including sequential and concurrent tests.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. Dispositions resolve items through the locked current RMA's own items (`disposition_item_not_owned` for foreign items), seed cumulative usage from existing disposition rows, and cap totals at received quantity (`disposition_exceeds_received`). `RestockReturnItems` additionally defends membership (foreign rows are skipped with an audit log). The fix also corrected a genuine production bug the tests exposed: restock referenced a nonexistent `returnItem` relation, so every restock request failed with "CALL TO UNDEFINED RELATIONSHIP [RETURNITEM]"; it now uses the actual `item` relation. Tests: ownership scoping, received cap, cross-RMA refusal. REMAINING: concurrent disposition/restock tests under real MySQL workers are owed on staging.

### F23 — P2 — Optional return approval input is read as a mandatory key
- Module / status: RMA API contract; source-confirmed deterministic failure.
- Location: `server/app/Http/Requests/AuthorizeReturnRequest.php:23–26`; `server/app/Http/Controllers/Api/V1/Admin/AdminReturnController.php:102–106`.
- Evidence / root cause: `approvedQuantities` is `sometimes`/nullable, but controller reads `$data['approvedQuantities']` without a default. A valid omission, including a rejection request, can produce an undefined-key error.
- Impact: Otherwise valid authorization/rejection requests can fail instead of returning a domain result.
- Concrete fix: Normalize the absent value explicitly and define required approval quantities versus rejection semantics; test omitted/null/empty and partially supplied maps.
- Complexity: S.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `AdminReturnController` explicitly normalizes an absent `approvedQuantities` (undefined/null → `null`), which carries full-approval semantics; rejection requests without quantities no longer raise an undefined-key error. Tests cover omitted vs partially supplied maps. REMAINING: none for this finding.

### F24 — P1 — Refund math discounts an already-discounted unit and can exclude tax
- Module / status: Refund calculation; source-confirmed arithmetic defect.
- Location: `server/app/Services/Returns/ReturnEngine.php:300–309`; `server/app/Services/Pricing/PricingEngine.php:145–149,207–227`; mirrored allocation logic in `server/app/Services/Returns/RefundEngine.php:352–398`.
- Evidence / root cause: Pricing's applied unit already reflects the line discount, but return math subtracts proportional line discount again. The final refund is capped to pre-tax line total after adding tax.
- Impact: Customers can be under-refunded. For one unit with base 1,000 and applied 900 plus line discount 100, the formula yields 800 before tax/cart allocation. A 900 line plus 90 exclusive tax is capped at 900 instead of its 990 paid share.
- Concrete fix: Derive refund shares once from the immutable net line and separately allocated tax/cart/delivery policy; share the same allocator across return/refund paths, with cumulative rounding conservation tests.
- Complexity: M. Ordinary exclusive-tax revenue recognition was not found to double-count tax; inclusive-tax edge cases remain unverified.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. A new shared `RefundAllocator` (per-line share + breakdown) is the single allocator used by both `ReturnEngine::calculateRefund` and `RefundEngine::buildAllocations`; the unit share derives from the applied (already-discounted) unit and never subtracts the line discount twice, and the cap is the tax-inclusive paid line (`line_total + tax_alloc`). Tests: exact allocator math (base 10000 / applied 8000 / discount 2000 / cart 500 / tax 1000 → 8500 full, 4250 half) and an end-to-end refund row of 8500. REMAINING: inclusive-tax edge cases remain unverified, exactly as the audit stated; ordinary exclusive-tax recognition was not found to double-count.

### F25 — P1 — RMA completion commits before its refund obligation exists
- Module / status: Returns/refund recovery; source-confirmed transaction gap.
- Location: `server/app/Http/Controllers/Api/V1/Admin/AdminReturnController.php:357–382`; `server/app/Services/Returns/ReturnEngine.php:335–355`.
- Evidence / root cause: Completion commits first; obligation creation is a separate operation. The failure branch reports that the RMA is already closed, while ordinary completion retries fail the state guard.
- Impact: A customer can have a completed refund-resolution RMA without a durable payable obligation. Reporting the error does not supply an implemented recovery path.
- Concrete fix: Atomically persist completion plus the obligation, or persist a durable pending-obligation task before completion and expose an authorized idempotent recovery path; test failure injection and retries.
- Complexity: M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `AdminReturnController::completeAction` wraps completion and refund-obligation creation in ONE `DB::transaction` with idempotency key `return:{id}`; if the obligation cannot be raised (e.g. no captured funds) the whole completion rolls back, the endpoint returns 422 (`NO_CAPTURED_FUNDS_FOR_REFUND`) and the RMA stays at `under_inspection`, so an authorized retry is the recovery path. Test: failure injection leaves zero refunds and unchanged status. REMAINING: none for this finding.

### F26 — P1 — Outstanding refund obligations do not reserve eligible funds
- Module / status: Refund funds integrity; source-confirmed.
- Location: `server/app/Services/Returns/RefundEngine.php:72–96,194–216`.
- Evidence / root cause: Each obligation checks collected minus already executed refunds, ignoring other outstanding obligations; execution does not revalidate a locked eligible balance.
- Impact: Two sequential obligations can both claim the same funds and later execute beyond collections even without a concurrency race. No such obligations were created here.
- Concrete fix: Lock the authoritative funds record, reserve outstanding approved/requested funds under a clear policy, and revalidate the execution cap atomically. Release reservations on cancellation/failure with auditable transitions.
- Complexity: M–L.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `createObligation` locks the settled intent and subtracts all reserved sums (requested/approved/pending_execution/processing) before accepting a new obligation (`refund_exceeds_eligible_funds`), with a deterministic idempotency-key replay; `getRefundableAmount` subtracts the same reserves, so two sequential obligations can never claim the same funds. Tests: 10000 collected → one 6000 obligation succeeds, a second 6000 is refused, and the refundable amount correctly reports the 4000 unreserved remainder. REMAINING: none for this finding.

### F27 — P1 — Refund execution can be claimed and settled more than once
- Module / status: Refund settlement; source-confirmed unsafe retry/concurrency boundary.
- Location: `server/app/Services/Returns/RefundEngine.php:159–179,194–224`.
- Evidence / root cause: Execution accepts `processing`; state is changed before the settlement transaction without a locked claim; the ledger gets a new random idempotency key; intent refunded counters use read/add/save. Provider work precedes durable settlement.
- Impact: Concurrent or interrupted retries can duplicate manual settlement records, lose counters, or leave uncertain external outcomes. Real provider duplicate refunds are not demonstrated, and Idram's refund implementation is currently unsupported.
- Concrete fix: Claim execution once under lock/CAS, use stable refund/provider operation keys, persist an execution record before external work, reconcile ambiguous results, and make ledger/counter finalization idempotent and funds-capped.
- Complexity: L with interruption, retry and MySQL concurrency acceptance tests.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. Execution is claimed once by CAS (pending_execution/processing → processing) persisting the execution method; a provider refund already in flight is refused with `provider_refund_reconciliation_required` instead of double-paying; the ledger row carries the stable key `refund_execution:{refund->id}`; the refunded counter is revalidated under the locked intent (`refund_exceeds_collected_funds`); and a replayed succeeded refund returns an honest success with exactly one settlement record. Tests: single execution + replay, provider-in-flight refusal, funds-capped settlement. REMAINING: interruption/retry MySQL acceptance tests under real parallel workers are owed on staging.

### F28 — P1 — Fulfillment drops known historical cost and omits COGS
- Module / status: Inventory valuation/finance; source-confirmed and existing-data corroborated (E03).
- Location: `server/app/Actions/Order/FulfillOrder.php:92–105`; `server/app/Services/Inventory/InventoryEngine.php:153`; `server/app/Services/Finance/Integration/ReceivableLedger.php:114–135`.
- Evidence / root cause: Fulfillment does not pass unit cost into the consumption movement; InventoryEngine stores absent option cost as null. Fulfillment then reads that null movement cost and enqueues no COGS. Existing balances/order snapshots have known costs, while the four consumption movements are uncosted and receivables show zero COGS.
- Impact: Profitability and inventory/COGS accounting can be materially misleading despite balanced journals. The checked fulfilled cost snapshots total 12,000,000 minor units; this is a reconciliation reference, not authorization to post an automatic correction.
- Concrete fix: Capture the authoritative historical issue cost at the locked inventory consumption boundary and persist it with the movement. Enqueue corresponding COGS once. Design an approved, auditable historical reconciliation using authoritative costs and compensating postings, never invented zero/current prices.
- Complexity: L including historical reconciliation and reporting checks.
- Remediation status (Remediation 02, 2026-12-19): PARTIALLY RESOLVED — the forward path is fixed. `FulfillOrder` now passes the authoritative historical issue cost (`OrderItem.cost_minor`, snapshotted from the reserved average cost at placement) into the `ReservationConsumed` movement via `unit_cost_minor`, accumulates the issued cost, and posts COGS exactly once through `ReceivableLedger` with the stable key `order:{id}:cogs:{newCogs}`. Test: 4-in/2-out fulfillment at cost 3000 stamps the movement, posts a 6000 COGS receivable entry and shows the cost on the receivable. REMAINING: the audited HISTORICAL uncosted movements (E03: 12,000,000 minor units across four pre-fix consumption movements, zero receivable COGS) still require an authorized compensating reconciliation pass using the known original cost snapshots — deliberately not performed here, since silent mutation of historical financial records is forbidden and this environment has no authorized reconciliation run.

### F29 — P1 — Refunded unfulfilled advances remain available for later settlement
- Module / status: Receivables/advance accounting; source-confirmed.
- Location: `server/app/Services/Finance/Integration/ReceivableLedger.php:164–166,188–210,247–275`; `server/app/Models/CustomerReceivable.php:75–77`.
- Evidence / root cause: Refund posting separates revenue and advance parts, but operational bookkeeping only increments refunded by the revenue part and never removes the refunded advance from the available pool. Available advance remains advanced minus allocated.
- Impact: Refunded cash can later be allocated as if still held, understating customer debt and diverging operational receivables from journal facts. Example: advance 100, recognized zero, refund 100 leaves available advance 100.
- Concrete fix: Track refunded advances explicitly or reduce the unallocated pool under the receivable lock, make refund bookkeeping idempotent by refund ID, and reconcile the pool with payment/refund/allocated facts.
- Complexity: M–L.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. `ReceivableLedger::onRefundExecuted` now also decrements `advanced_minor` by the advance part of the refund, guarded at zero, so refunded cash leaves the available pool instead of remaining allocatable. Test: 5000 advance collected, 5000 refunded → `advanced_minor` 0, no phantom available cash. REMAINING: none for this finding.

### F30 — P1 — Equal-cost restock batches collide in financial deduplication
- Module / status: Return COGS reversal; source-confirmed semantic idempotency error.
- Location: `server/app/Actions/Order/RestockReturnItems.php:64–67,105–114`; `server/app/Services/Finance/Integration/ReceivableLedger.php:220–239`, especially line 229.
- Evidence / root cause: Restock sums only this invocation's new cost, but the financial source key is RMA plus that cost amount. Two distinct batches of equal cost produce the same key; the comment describes a running total that is not calculated.
- Impact: Both batches can correctly add physical stock while only one enqueues its COGS reversal. Stable per-disposition inventory keys do not solve financial batch identity.
- Concrete fix: Key reversals by immutable disposition/movement IDs or maintain a locked cumulative restock-cost high-water mark and post only its increment. Test disjoint equal-cost batches, reordered batches and replay.
- Complexity: M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. Each disposition restock posts under the immutable per-disposition operation key `rma:{request->id}:restock_disp:{disposition->id}`, so two equal-cost batches can never collide in financial deduplication. Test: a full exchange RMA with two equal-cost dispositions restocks stock back to baseline and posts TWO COGS reversals (3000 each, in id order), each with its own key. REMAINING: none for this finding.

### F31 — P2 — Public settings consumers call an administrative endpoint
- Module / status: Storefront integration/cache; source-confirmed with guest request failures observed.
- Location: `client/src/hooks/useStoreSettings.ts:6–10,17–19`; `client/src/hooks/useContent.ts:288–306`; `client/src/services/http/engagement.ts:145–150`; `client/src/providers.tsx:292–315`.
- Evidence / root cause: Public gate/branding reads use `adminGetSettings` despite a public `/settings` method. Public/admin projections also share the storeSettings query key.
- Impact: Guests trigger failing privileged requests and retry noise; settings-dependent UX falls back or waits through loading. Shared cache projections can contaminate public/admin consumers in the same client session. An infinite loader is not proven by an error alone.
- Concrete fix: Use the public settings method/projection for public consumers, separate public/admin keys and types, and explicitly handle settings failure without gating unrelated route content indefinitely.
- Complexity: S–M; verify guest, customer and staff navigation plus failure states.
- Remediation status (Remediation 03, 2026-12-20): RESOLVED in code (verified; no new change required). Public consumers read `api.getPublicSettings()` under the dedicated `storeSettings` key; admin reads use `adminGetSettings` under the capability-gated `adminStoreSettings` key, and `useStaffStoreSettings` selects the projection the session can actually read. Guests issue no privileged settings call and the two projections never share a cache key. REMAINING: U04/U07 staged screenshots confirming the settled guest navigation state.

### F32 — P2 — Large-page helper loads entire collections and misstates pagination
- Module / status: Client/API performance; source-confirmed algorithmic behavior, not load-benchmarked.
- Location: `client/src/services/http/client.ts:166–198`; `client/src/components/catalog/CatalogBrowser.tsx:152`; `client/src/components/home/HomeBelowFold.tsx:326`; `client/src/app/admin/OrderDetailPage.tsx:76`.
- Evidence / root cause: Any requested pageSize above 100 causes all server pages to be fetched, starting at page one, up to 200 calls. The helper returns all collected rows while reporting page one and the caller's requested pageSize, ignoring their requested starting page. Several public/admin callers request 500/1,000 or more.
- Impact: Growing datasets amplify API traffic, client memory, rendering and throttling pressure. Collections beyond the hard stop can silently truncate while claiming the original total. The small local dataset cannot certify modest-VPS suitability.
- Concrete fix: Preserve actual server pagination/filter/sort semantics, fetch bounded pages for visible UI, use search endpoints for selectors, and reserve explicit bounded exports for genuine full-data operations.
- Complexity: L across consumers; test page two, cap boundaries, cancellation and large totals.
- Remediation status (Remediation 03, 2026-12-20): RESOLVED in code. Server: `/catalog/filters` now returns real aggregates (category counts, in-stock count, per-option counts with per-option spec keys, price range, total) narrowed by the same category/brand pool the catalog query uses, and the admin product directory accepts an exact `ids[]` filter (max 200) — both covered by contract tests. Client: `requestAllPages` is restricted to genuine full-data admin operations and reports an honest capped envelope; CatalogBrowser and HomeBelowFold derive facets/counts from the aggregate endpoint instead of walking the 1,000-row product directory; order tab badges read the cached `/admin/orders/counters` aggregate (unfiltered) or one `pageSize: 1` probe per tab (filtered); order detail fetches only the products an order references via `ids[]`; coupon usage comes from the row itself; the CRM directory uses real server pagination with URL page state; the admin orders and products lists request single server pages. Remaining walks are bounded full-data pickers/exports only (promo-rule list, supplier/purchase consoles, audit pass-through, CSV export). REMAINING: U11 measured staging budgets against the intended workload; this dataset cannot certify them.

### F33 — P2 — Static/media nginx headers override inherited security headers
- Module / status: Edge hardening; source-confirmed configuration behavior.
- Location: `deploy/nginx/lumex.conf:60–67,124–139`.
- Evidence / root cause: Media/static locations define local `add_header Cache-Control`; ordinary nginx add_header inheritance then omits server-level headers for those locations.
- Impact: Direct static/upload responses can lack intended nosniff, framing, referrer, HSTS and CSP protection. Exploitable active-content upload was not established by this configuration defect alone.
- Concrete fix: Reuse the intended header include in each location that defines headers, or use explicitly supported inheritance controls for the pinned nginx version; verify actual headers on HTML, API, assets, public media and errors.
- Complexity: S–M.
- Remediation status (Remediation 03, 2026-12-20): RESOLVED in code. The security-header set moved to `deploy/nginx/security-headers.conf`, included from the server block and re-included inside the `/storage/` and static-asset locations that declare their own `add_header Cache-Control`, so every response keeps HSTS, nosniff, framing, referrer, permissions-policy and CSP; the client image copies the include to `/etc/nginx/security-headers.conf`. REMAINING: U07 runtime header verification on HTML, API, assets, public media and error responses once the image can be built (Docker access was blocked at audit time).

### F34 — P3 — Development pages are included in the production route definition
- Module / status: Cleanliness/production surface; source-confirmed.
- Location: `client/src/router.tsx:303–317`; `client/src/services/http/client.ts:201–209`.
- Evidence / root cause: Styleguide/backend-sync routes and their lazy imports are unconditionally present; the backend-sync tooling has an in-memory bearer-session path. No production build guard is shown in the router.
- Impact: Unnecessary development UI/legacy integration surface remains reachable. This alone is not a backend authorization bypass, credential leak or proof that fabricated business data is live.
- Concrete fix: Exclude development routes/imports from production builds, retain test tooling only in a deliberate development entrypoint, and verify production route coverage.
- Complexity: S.
- Remediation status (Remediation 03, 2026-12-20): RESOLVED in code. The `dev/styleguide` and `dev/backend-sync` routes are wrapped in an `import.meta.env.DEV` spread, so production builds drop the routes and their lazy chunks; the stale mock/IndexedDB comment was removed. Verified on the production bundle: no Styleguide/BackendSync chunks and no dev-route strings in `dist`. REMAINING: none for this finding.

### F35 — P1 — Payment-to-receivable bookkeeping failures are silently dropped
- Module / status: Finance integration/recovery; source-confirmed failure-handling gap.
- Location: `server/app/Services/Payments/PaymentEngine.php:328–343`.
- Evidence / root cause: Receivable advance tracking is invoked inside a blanket Throwable catch without logging or a durable retry/reconciliation record. The separate payment journal posting intent does not itself establish that this receivable update will be retried.
- Impact: A captured payment can remain recorded while operational advance/debt tracking diverges after a bookkeeping exception. No such exception was injected, and no affected historical payment is asserted from this branch alone.
- Concrete fix: Persist an idempotent receivable integration intent keyed by the immutable payment transaction, surface failure observability, retry safely, and reconcile journal/operational pools. Keep provider settlement failure semantics separate from bookkeeping retry.
- Complexity: M.
- Remediation status (Remediation 02, 2026-12-19): RESOLVED in code. The swallowed Throwable catch is replaced by a durable outbox: additive migration `create_receivable_integration_jobs_table`, `ReceivableIntegrationQueue`/`ProcessReceivableIntegrationJob` commit the intent atomically inside the capture transaction and resolve it after commit on the finance queue with lease/backoff (base 30s, max 8 attempts, 3600s cap), observable failures (`Log::warning`), and the stable key `payment_transaction:{txn->id}:receivable`; a scheduled `finance:process-receivable-integrations` sweep (every five minutes, no overlapping) recovers stranded rows. Tests: cash capture books exactly one Posted intent whose payload matches the transaction; re-enqueue stays idempotent. REMAINING: live queue-worker verification (a running worker consuming the finance queue in staging) is owed.

## 4. Conditional/suspected risks — not demonstrated exploits or incidents

Each entry below is deliberately separate from confirmed findings. Provisional priority is not a claim of demonstrated impact.

### S01 — Provisional P1 — Generic webhook validation and retry semantics are unsafe for a future real adapter
- Module / location: Payments; `server/app/Actions/Payment/ProcessPaymentWebhook.php:57–71,128–149,166–204,210–216`.
- Evidence / root cause: Missing amounts are accepted; missing currency defaults; nonpositive/underpayment values pass an upper-bound-only check; confirmation uses stored attempt amount and ignores its result. Existing failed/ignored events return success on retry. Lookup is not provider-scoped, event ID can be empty, and sanitization is top-level only.
- Conditional impact: A valid real adapter could acknowledge an unsuccessful capture, apply the wrong amount/reference, suppress recoverable retries, or persist nested sensitive data. Idram currently rejects signatures/callbacks, so public exploitation through that adapter is not established.
- Concrete action / complexity: Before enabling an adapter, require a normalized positive amount/exact currency/reference contract, provider-scoped IDs, outcome-aware persistent event states, retry recovery and an allowlisted payload. L including signed sandbox fixtures.

### S02 — Provisional P1 — Chat rebind uses contact knowledge instead of verified ownership
- Module / location: Chat/privacy; `server/app/Services/Communication/ChatEngine.php:532–588`.
- Evidence / root cause: Without a valid binding, a matching supplied contact plus a visitor identifier can queue access to an existing transcript. Ordinary reads use an encrypted expiring ChatAccess cookie, which is a meaningful safeguard.
- Conditional impact: A person who obtains both the visitor identifier and contact may recover someone else's support transcript. Visitor-ID discoverability/entropy and end-to-end access were not tested against other users.
- Concrete action / complexity: Preserve capability-based binding and require verified recovery/OTP rather than contact knowledge alone; test rebind with controlled accounts in isolation. M.
- Remediation status (Remediation 01, 2026-12-19): RESOLVED in code (strict denial). `ChatEngine::resolveThread` no longer accepts contact knowledge as a recovery proof: an existing thread with content that this browser cannot bind (ChatAccess cookie) or own (session) answers 403 `CHAT_ACCESS_DENIED`; an EMPTY shell is deliberately not adopted either, because adopting it would hand the original visitor's profile to whoever claims the visitor id — the browser gets a fresh thread instead. Guest identity is bound server-side at chat start/message (`GuestAccess`). The client surfaces the denial (`LiveChatWidget`, `comm.chat.chatAccessDenied`). Regression test: `ChatContractTest::test_contact_knowledge_alone_never_rebinds_a_thread_with_content`. REMAINING: verified recovery (OTP / account linkage) is still an unbuilt product flow — deliberately not improvised on this surface; until it exists, a customer who loses the binding cannot recover an old transcript from a new browser.

### S03 — Provisional P2 — Allocation completion comparison is suspicious but ordinary partial-line breakage is unproven
- Module / location: Fulfillment; `server/app/Actions/Order/FulfillOrder.php:86,108–118`.
- Evidence / root cause: `take` is selected as a minimum, so `take <= allocation.quantity` is always true, and the whole allocation/reservation is marked consumed.
- Conditional impact: If an allocation can exceed remaining line need, a residual may be lost. Valid allocations equal to outstanding quantity leave no such residual; whole-line partial fulfillment is supported.
- Concrete action / complexity: Establish a reachable residual case, then use equality/residual accounting and locked tests if needed. M. Do not label all partial fulfillment broken from this comparison alone.
- Remediation status (Remediation 02, 2026-12-19): INVESTIGATED — no reachable residual case exists. `OrderInventoryAllocation` rows are created only by `PlaceOrder` with the full line quantity, and no amend/split/partial-reservation path exists in the codebase, so `take` can never exceed remaining line need and the residual branch of the completion comparison is unreachable. Whole-line partial fulfillment remains supported as-is. Documented only; no code change, in line with the audit's own instruction not to label all partial fulfillment broken from this comparison alone.

### S04 — Provisional P1 — Migration-history divergence needs provenance and schema-equivalence reconciliation
- Module / location: Database; live `migrations.name` metadata versus `server/database/migrations/` (E06; no source line exists for the absent file).
- Evidence / root cause: An applied migration name is absent from the inspected repository. It may have been superseded/consolidated or applied out of band; neither explanation was established.
- Conditional impact: Fresh installation and upgraded environments may differ, and historical reproducibility may fail.
- Concrete action / complexity: Compare fresh disposable MySQL schema with the live metadata using migration lineage and schema dumps; recover provenance without editing production migration history blindly. M–L.

### S05 — Provisional P2 — Shared boot initialization and request/refetch pressure need runtime validation
- Module / location: Production boot: `deploy/docker/entrypoint.sh:43,49–58`, shared mounts in `compose.prod.yaml:33–36,89,110,126,138`. Client refetch: `client/src/providers.tsx:266–272`; bulk reads in F32.
- Evidence / root cause: Multiple PHP services run migrations/cache warming against shared paths. Guest browser checks encountered 429s, but Vite traffic, retries, prior activity and settings failures confound request totals.
- Conditional impact: Concurrent boot can race initialization or delay availability; client behavior may exhaust rate budgets at scale. Neither a boot race nor a calibrated production-rate defect was reproduced.
- Concrete action / complexity: Use a single release initialization job with role-aware startup, measure cold boot and settled API traffic, then tune refetch/throttling from evidence without disabling abuse protections. M–L.

### S06 — Provisional P2 — Posting-job lease claim may race, but journal uniqueness constrains financial impact
- Module / location: Finance posting; `server/app/Services/Finance/Integration/FinancialPostingCoordinator.php:92–119`.
- Evidence / root cause: Processing reads nonterminal status, then saves a processing lease without an atomic claim. FinanceEngine and journal source uniqueness provide substantial duplicate-posting protection.
- Conditional impact: Duplicate processing effort or state races may occur; simply asserting duplicate journal entries would ignore the uniqueness safeguard. Multiworker MySQL/Redis behavior was not tested.
- Concrete action / complexity: Test atomic claims, lease expiry and crash recovery with multiple isolated workers; retain journal uniqueness and source-idempotency checks. M.

## 5. Unverified areas and acceptance gaps

These gaps must not be read as working functionality, and they do not authorize destructive checks against the current database.

| ID | Area | Remaining verification and reason |
| --- | --- | --- |
| U01 | Auth/session/security matrix | Controlled isolated accounts needed for login/logout/session regeneration/revocation, inactive users, password recovery, email verification, bearer/session interactions, cross-account IDOR and capability escalation. No real-account mutations performed. |
| U02 | CSRF/CORS/proxy handling | Bootstrap uses stateful Sanctum, explicit permission aliases, CSRF middleware and configured trusted proxies. Exact production origin/cookie/header and forged-forwarded-header behavior needs HTTPS staging verification, especially after F07 updates. |
| U03 | Injection, XSS, mass assignment, uploads/private media | No reproducible SQL injection, stored XSS, mass-assignment escalation or private-file bypass established. This is not an exhaustive negative assurance; adversarial write/upload tests require isolation. Direct static header defect F33 is separate. |
| U04 | Full frontend rendering/localization/responsiveness | Route inventory is not a pass matrix. Home/catalog screenshots showed a loader. Russian copy, Armenian/Russian content parity, mobile/tablet layouts, keyboard/accessibility, settled errors/empty states and every authenticated form remain incomplete. |
| U05 | Commerce acceptance | No complete guest/customer order placement, pricing/coupon edge matrix, stock expiry/release, delivery transition, partial collection, cancellation or return-to-refund lifecycle was executed. Empty local payment/delivery method tables require validated provisioning, not invented successful options. |
| U06 | Financial coverage | Supplier debt recognition/payment, treasury, expenses, tax-inclusive pricing, reporting drilldowns, full-period journal reconciliation, historical corrections and refund-provider outcomes are not certified. Balanced entries do not certify profitability. |
| U07 | Production runtime | Docker access blocked. No clean image build/start, nginx configuration runtime test, TLS/certificate renewal, Redis restart/backlog test, scheduler/queue/Reverb longevity, volume persistence or modest-VPS benchmark was executed. |
| U08 | Recovery/rollback | No backup or restore was run; no artifact checksums, offsite retention, recovery time/point objective, or restore to a prior immutable release was demonstrated. Source defects F03–F05 require an isolated drill. |
| U09 | External services/monitoring | Real mail/SMS/Idram credentials and delivery/reconciliation were not exercised. Log rotation against actual volume paths, alert routing, disk growth, redaction, uptime and outbox retry behavior need deployed evidence. |
| U10 | Comprehensive schema/data cleanliness | Selected constraints/aggregates were inspected, not every relation/index/EXPLAIN plan. Development fixture provenance in business rows, complete duplicate/orphan checks and fresh-versus-upgraded schema parity remain unresolved. Do not delete rows based on their small count or appearance. |
| U11 | Performance/unused code | No representative production workload, p95 latency, query/request count, bundle/image transfer budget, memory/CPU profile or verified dead-dependency inventory. Nested fulfillment lookups and full-data UI consumers warrant measurement, not unsupported outage claims. |
| U12 | Test execution fidelity | Full backend/client suites were not rerun as proof of readiness. `server/phpunit.xml:24–31` uses null broadcast, SQLite in-memory, array cache/session/mail and sync queue; even a green run there does not validate MySQL locking, Redis, Reverb or production service integration. |
| U13 | Image/build-context secrets | Checked actual env/key targets were not tracked. `.dockerignore` and Dockerfile inspection did not establish a leaked image secret. Build-context/image layers and complete Git history require a dedicated non-disclosing inventory. |

## 6. Safeguards worth preserving and rejected overclaims

- Laravel remains the implemented business authority; inspected client consumers use backend APIs. The public development tooling/legacy transport comments do not prove an active alternate production business-data writer.
- Stateful Sanctum, HttpOnly session architecture, explicit capability middleware/policies, request IDs, security/error middleware, private channel checks and encrypted chat binding are meaningful controls. They do not close F08–F10.
- FinanceEngine validates positive balanced postings, accounts/periods and source uniqueness, and uses compensating reversals. The posting coordinator persists durable financial intents. Preserve this design; fix economic inputs and settlement identity instead of replacing the journal system.
- Inventory transactions and stable per-disposition movement keys provide useful safety. They do not validate cross-RMA ownership/quantity or financial restock batch identity.
- Explicit event registration and `withEvents(false)` prevent the historical double-discovery problem. No current duplicate-listener finding is made from old reports.
- Current return inspection controller normalizes notes into an array. A historical optional-string/array mismatch is not a current finding.
- Notification/chat events use private channels; no public transcript/notification broadcast is asserted. The finding is audience authorization or guest identity proof, not simply “Reverb is public.”
- Guessing nonexistent `/payments/methods` or `/delivery/methods` routes and receiving 404 is not a broken-endpoint finding; payment method discovery is order-scoped.
- A guest auth-me 401 is expected. Repeated guest admin-settings failures are a separate integration defect. No JavaScript exceptions were reported by the focused browser delegate, but that does not establish completed rendering.
- Placeholder nginx server_name alone is not proof all requests fail: default-server behavior matters. Intended hostname/certificate validation is still required.
- A syntax check or prior completion ledger cannot establish successful bank collection/invoice submission. No full authenticated or production browser success is claimed.
- Do not “fix” unknown costs by fabricating zero or using today's supplier price. F28 is loss of known authoritative cost, not a demand to invent missing history.

## 7. Prioritized remediation plan

This is a proposed follow-up plan, not remediation performed or authorized by the audit. Keep the modular monolith, journal/inventory authorities and current framework stack; no wholesale rewrite is justified by this evidence.

### Task A — Establish a deployable, recoverable production release first
- Priority: P1 launch gate. Findings F01–F06, F33; investigate S04/S05.
- Changes: Align API-base configuration, remove the MySQL option, fail required TLS/backup/readiness gates, correct media volume/path handling, use coherent artifact manifests and immutable releases, isolate durable Redis state, and make initialization single-owner.
- Acceptance: Fresh isolated MySQL startup and upgrade compatibility; production bundle API calls succeed through HTTPS; DB/public/private media restore together into isolated volumes; restored prior image does not accidentally remigrate; dependency failures prevent a success declaration; queue/session state survives tested restart/backlog pressure.
- Estimated complexity: L, including isolated recovery access and a full drill. Restore correctness precedes any historical data correction.
- Remediation status (Remediation 03, 2026-12-20): F33 — this task's edge item — is fixed in code (shared security-header include re-applied in the static/media locations; see F33). F01–F06 remain open: they require isolated MySQL startup, API-base alignment, backup/restore volume alignment, coherent rollback and readiness gates, which are deployment-drill work.
- Remediation status (Remediation 04, 2026-12-20): F01–F06 are now RESOLVED in code (see per-finding bullets): MySQL startup option removed, API-base contract fixed + tested, backup/restore volume/path alignment with manifests and paired prevalidated restores, fail-closed deploy gates with real readiness probing, and the two-Redis durable/disposable split. Added on top: 4 vCPU/6 GB resource budget (tuned php-fpm pool, MySQL buffer pool, Redis caps, container memory limits, logrotate host path), HTTPS renewal hook + hosting-panel port strategy (`EDGE_BIND_IP`), encrypted off-site backup workflow, and the U01–U13 staging acceptance runbook (`docs/DEPLOYMENT.md` §8). REMAINING acceptance items all require the purchased VPS: isolated MySQL startup (F01), HTTPS bundle calls (F02), paired recovery drill (F03/F04), live rollout gates (F05) and restart/backlog/memory-pressure validation (F06). Verified locally: `compose config`, `bash -n` on all scripts, server 273 tests/2314 assertions, pint, client tsc/guards/vitest 384, prod build clean.

### Task B — Close privacy boundaries and patch vulnerable dependencies
- Priority: P1 launch gate. Findings F07–F10; investigate S02.
- Changes: Update compatible patched dependencies, replace guest notification email claims with bound capabilities, split sensitive staff channels, project customer events safely, and require verified chat recovery.
- Acceptance: Controlled guest/account cross-recipient requests fail; a limited staff capability cannot receive chat/cost events; owner-customer payloads omit internal costs; patched audit is reviewed; proxy, signature, session and mail regressions pass in staging.
- Estimated complexity: L across backend/client/security acceptance; no cloud source upload needed.
- Remediation status (Remediation 01, 2026-12-19): Code-side scope of Task B is remediated. F07 dependency updates landed (`composer audit` clean); F08 replaced caller-supplied identity claims with the server-bound `GuestAccess` cookie and session-scoped bell identity; F09 split `admin.chats`/`admin.commerce` capability-gated channels with a mirrored client gate; F10 introduced the allowlist-projected `CustomerCommerceEvent` for customers; S02 replaced contact-knowledge rebind with strict denial (fresh thread for unbindable browsers). Regression contracts added/updated; full server suite (253 tests, 2117 assertions) and client suites green. Remaining Task B acceptance items: U02 HTTPS staging regressions after the dependency updates (proxy/IP, signed URLs, uploads, sessions, mail), the live Reverb channel authorization check (U12), and the verified chat-recovery (OTP/account-linkage) product flow, which is deliberately unbuilt rather than improvised.

### Task C — Make collection, refunds, and procurement deterministic and exactly-once
- Priority: P1 launch gate. Findings F11–F19, F26/F27/F35; S01 before any online-provider activation.
- Changes: Repair closure/return contracts and receipt matching; preserve fractional quantities; implement locked collection/obligation/execution budgets, stable semantic operation keys, terminal guards, partial remainder attempts and durable bookkeeping recovery. Keep Idram unavailable until officially implemented and sandbox-verified.
- Acceptance: MySQL tests prove one economic settlement under simultaneous confirmation, retry and interrupted execution; two obligations cannot spend the same funds; partial collection settles only the remainder; terminal failures do not rewrite captured facts; new invoices work with multiple posted receipts and fractional quantities.
- Estimated complexity: L, likely multiple iterations. External provider integration is separately gated by documentation/access, not by credential presence.
- Remediation status (Remediation 02, 2026-12-19): Code-side scope of Task C is remediated. F11–F19 and F26/F27/F35 are fixed in code with contract tests (`AuditRemediation02ContractTest`, 18 tests); F16 is honestly disabled (no fabricated provider behavior); F14's fix also repaired a genuine failPayment logging defect. Remaining Task C acceptance items: MySQL concurrent-process/retry acceptance tests on staging, and S01 webhook hardening plus official Idram merchant docs/sandbox before any online-provider activation. Full server suite green (271 tests, 2270 assertions).

### Task D — Repair return invariants and reconcile cost/advance accounting
- Priority: P1 launch gate for these operations and reports. Findings F20–F25, F28–F30; investigate S03/S06.
- Changes: Lock cumulative return budgets, enforce RMA item ownership and approved/received/disposition caps, unify immutable refund allocation, atomically create completion/obligation facts, persist known issue cost, fix refunded advance pools and restock financial keys.
- Acceptance: Completed/concurrent/duplicate-line requests cannot reuse quantity; cross-RMA dispositions fail; repeated receipts/dispositions/restocks conserve goods; discounted and taxed full/partial refunds conserve paid money; equal-cost batches reverse both costs once; refunds of unfulfilled advances leave no phantom available cash.
- Historical reconciliation: Produce a reviewable discrepancy set for existing uncosted issues and receivables. An authorized separate correction must use known original records, compensating entries and before/after reconciliation; never mutate history silently or infer missing costs.
- Estimated complexity: L; accounting review and recovery prerequisites are required before corrections.
- Remediation status (Remediation 02, 2026-12-19): Code-side scope of Task D is remediated. F20–F25 and F28–F30 are fixed in code with contract tests; S03 was investigated and found to have no reachable residual case (documented, no code change). The F28 fix also repaired a genuine production bug: `RestockReturnItems` referenced a nonexistent relation, breaking every restock request. Remaining Task D acceptance item: the authorized historical COGS reconciliation for the pre-fix uncosted movements (E03: 12,000,000 minor units) — a compensating pass using known original snapshots, deliberately not performed silently.

### Task E — Complete bounded frontend integration and staging launch verification
- Priority: P2 work with P1 acceptance gate. Findings F31/F32/F34; U01–U13.
- Changes: Split public/admin settings reads/cache, replace collection-wide page emulation with real pagination/search, remove production dev routes, and complete the route/role/localization/error-state matrix.
- Acceptance: Settled desktop/mobile Armenian and Russian storefront screenshots; every route categorized as passed/blocked/not applicable; authenticated forms exercised only in staging; failed settings/network requests produce usable bounded error/fallback states; no repeated privileged guest calls; measured production API/query/asset budgets and modest-VPS memory/CPU/queue latency meet explicit targets.
- Integration fidelity: Run ordinary suites plus isolated MySQL/Redis/Reverb/HTTPS tests, a full commerce lifecycle, dependency re-audit and a restore drill. Record p95/request/query counts and remaining exceptions; do not count Vite resources as production API calls.
- Estimated complexity: L across UI/API consumers and acceptance. Performance targets must come from the intended VPS and workload, not this six-product dataset.
- Remediation status (Remediation 03, 2026-12-20): Code-side scope remediated. F31 verified fixed; F32 replaced collection-wide page emulation with real server pagination/aggregates across storefront facets, home counts, order badges, order detail, coupon usage, the CRM directory and the admin orders/products lists; F34 removed dev routes from the production bundle. Performance sweep: Reverb subscription sync now keys on the monotonic session revision instead of the permissions-array identity; images already lazy-load with srcset and an LCP priority path; production build verified with dev chunks absent. Cleanliness: the coupon-usage chain, the dead `optionCounts()` helper and stale mock/IndexedDB comments were removed; no runtime mock transport, demo fallback or IndexedDB business authority remains. Verification: server suite 273 tests / 2314 assertions green, pint clean, client tsc/guards/vitest (376 tests) green. REMAINING: U01–U13 staged acceptance — settled hy/ru screenshots, route/role matrix, staging commerce lifecycle, measured VPS budgets, restore drill — plus the Task A deployment gates (F01–F06).

### Release decision after remediation

Do not approve live sales merely because the code compiles, `/up` is green, journals balance or credentials are populated. Require closure of the relevant P1 findings, a verified recovery point and isolated restore, reconciliation of known accounting discrepancies, privacy/capability tests, and a completed representative staging commerce/route matrix. If unsupported online payments or return workflows remain intentionally disabled, document that product limitation and verify the UI/API cannot present them as working. Reassess readiness from new evidence before deployment or financial correction.
