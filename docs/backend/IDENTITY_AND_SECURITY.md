# LUMEX — Identity, Authentication, Security & RBAC (Backend V2)

Authoritative reference for the identity subsystem implemented in
`server/app/`. This document complements
[`ARCHITECTURE.md`](./ARCHITECTURE.md),
[`API_CONVENTIONS.md`](./API_CONVENTIONS.md) and
[`DATABASE_CONVENTIONS.md`](./DATABASE_CONVENTIONS.md).

---

## 1. Scope & goals

Backend V2 turns the LUMEX server from a read-only catalogue stub into a
real multi-tenant commerce platform by adding:

- A first-party SPA session (Laravel Sanctum stateful, HttpOnly cookies).
- Argon2id password hashing with transparent rehashing.
- A single, cache-aware permission resolver used by Policies, Gates, Blade
  `@can` and Reverb channel authorisation.
- Persistent security audit trail (append-only) with credential redaction.
- Account lifecycle: active / suspended / archived + soft delete.
- Session metadata table for "sign out other devices" flows.
- Email verification and password recovery via single-use hashed tokens.
- Rate limiting on every credential-touching endpoint.
- `php artisan lumex:admin:create` for the initial operator (never seeded).

Design principles: **deny by default**, **no implicit super-admin bypass**,
**never trust the client** (roles are stripped from public registration),
**every capability change revokes sessions and cache immediately**.

---

## 2. Data model

| Table               | Purpose                                                    | Notes                                    |
|---------------------|------------------------------------------------------------|------------------------------------------|
| `users`             | Framework user extended with identity columns              | Soft-deleted, `status`, `locale`, phone |
| `customer_profiles` | Optional 1:1 profile fields (name split, language, prefs) | Never leaks admin fields                |
| `roles`             | Named roles (system + custom)                             | `is_system` protects seed roles         |
| `permissions`       | 45 capability strings mirroring `client/src/lib/permissions.ts` | Domain tag for grouping          |
| `role_permission`   | Composite PK pivot (role_id, permission_id)               | Cascade delete                          |
| `user_role`         | Composite PK pivot with `granted_at`, `granted_by`        | Audit-friendly                          |
| `user_sessions`     | Shadow metadata (Redis owns the actual payload)           | Destroyed together with Redis           |
| `audit_logs`        | Append-only security history                              | ORM refuses update/delete               |
| `identity_tokens`   | Password reset + email verification single-use tokens     | SHA-256 hashed, atomically consumed     |

Migration files are stamped `2026_12_16_000[1-6]00_*` and are additive:
running them against a V1 database preserves existing rows.

### Column highlights (`users`)

- `phone` — normalised Armenian shape `+374XXXXXXXX` (RegisterCustomer
  helper); foreign numbers are stored verbatim after digit stripping.
- `locale` — `hy` | `ru` | `en`; consumed by `SetLocale` middleware.
- `status` — `App\Enums\AccountStatus` (active / suspended / archived).
- `blocked_at`, `blocked_reason` — set by UpdateUser; `blocked_reason`
  is in `$hidden`.
- `password_changed_at`, `must_change_password` — drive "rotate on next
  login" and prevent reuse in `ChangePassword`.
- `admin_note` — internal staff annotation (only surfaced when the caller
  holds `users`).
- Soft delete keeps `orders.user_id` FK integrity intact.

---

## 3. Authentication flow

```
Browser (SPA)                             Laravel API
────────────────                          ───────────────
GET /sanctum/csrf-cookie        ─────►   IssueCsrfCookie (readable twin)
◄──── lumex_csrf + XSRF-TOKEN cookies

POST /api/v1/auth/login         ─────►   LoginUser:
{email, password}                          1. User::where(email)->first()
                                           2. Hash::check(Argon2id)
                                           3. needsRehash → rotate params
                                           4. Session::migrate(false)
                                           5. Auth::guard('web')->login()
                                           6. last_login_at, user_sessions
                                           7. event IdentityEvent::LoginSuccess
◄──── 200 AuthResultResource {
        user, permissions,
        token: "",                         // credential lives in cookie
        csrfToken: <readable twin>,        // double-submit mirror
        expiresAt: <now+idle>,
        absoluteExpiresAt: <now+absolute>
      }
      Set-Cookie: laravel_session (HttpOnly, SameSite=Lax)
```

Subsequent requests include the cookie; `auth:sanctum` resolves the user,
`active` middleware refuses non-active or absolutely-expired sessions, and
per-route `can.permission:{name}` enforces the capability.

Logout destroys both the metadata row and the underlying Redis session via
`Session::getHandler()->destroy($id)`; `Auth::guard('web')->logout()` then
clears the current request context.

### Why Argon2id

`config/hashing.php` sets `driver=argon2id`, memory 64 MiB, threads 2, time 4.
These parameters sit above OWASP 2024 recommendations but under the ~1s
latency budget documented in the V1 architecture. `Hash::needsRehash`
transparently migrates legacy bcrypt hashes on the next successful login,
so demo/imported accounts upgrade without a maintenance window.

---

## 4. Authorization (RBAC)

### 4.1 Single authoritative resolver

`App\Support\RbacResolver::permissionsFor(User)` is the **only** code path
that translates a user into a set of capability strings. It queries:

```sql
SELECT DISTINCT p.name
FROM permissions p
JOIN role_permission rp ON rp.permission_id = p.id
JOIN roles r            ON r.id = rp.role_id AND r.is_active = true
JOIN user_role ur       ON ur.role_id = r.id
WHERE ur.user_id = ?
```

Results are cached per user id in Redis with a 300-second TTL and a version
key so `forgetAll()` (used after catalog mutations) is O(1).

Every consumer of permissions goes through `User::permissions()` or
`User::canPermission($name)`:

- Laravel Policies (`UserPolicy`, `RolePolicy`, `PermissionPolicy`,
  `AuditLogPolicy`).
- `PermissionMiddleware` (`can.permission:{name}` alias).
- `routes/channels.php` for Reverb authorisation.
- `AuthResultResource` embeds the array for the SPA's `PERMISSION_MATRIX`.

### 4.2 Capability catalog

`App\Enums\Permission` mirrors `client/src/lib/permissions.ts`:

- 45 constants grouped by domain (dashboard, orders, inventory, suppliers,
  purchases, products, categories, brands, discounts, coupons, promoRules,
  priceListImport, chats, inbox, moderation, outbox, customers, content.*,
  users, roles, settings, audit, backup, finance, reports, notifications,
  …).
- `managerDefaults()` returns the same set as the frontend
  `MANAGER_CAPABILITIES` list; the seeder uses it to populate the manager
  role and the admin role receives `Permission::all()`.
- Any string not declared here is rejected by `UpsertRoleRequest` and
  `UpsertRole::assertGrantable`, so an operator cannot grant a capability
  the server has never heard of.

### 4.3 Deny-by-default

`Gate::before()` in `AppServiceProvider` returns `null` — never `true`.
This makes it structurally impossible to reintroduce a super-admin bypass
without editing the provider.

Role assignment requires the caller to hold both `users` and `roles`; a
manager promoting someone to `admin` is refused by `UpdateUser::applyRoleList`.

`UpsertRole::assertGrantable` further refuses to grant permissions the actor
does not themselves hold, so a manager cannot elevate their own custom role.

### 4.4 Last-admin protection

`UpdateUser::guardAgainstLastAdmin` queries for another active admin before
allowing a demotion or suspension. If none exists the request fails with
`409 LAST_ADMIN_PROTECTED`. The rule is deliberately in the Action (not just
the UI) so the API contract enforces it.

---

## 5. Sessions

- Laravel stores the payload in Redis (`SESSION_DRIVER=redis`).
- `user_sessions` rows carry the metadata the SPA needs (device label, IP,
  timestamps). They are **not** the source of truth for authentication.
- On login the recorder upserts one row keyed by the (post-rotation) session
  id and stamps an absolute expiry = now + `lumex.auth.session.absolute_seconds`.
- `EnsureAccountActive` runs after `auth:sanctum`: it refuses non-active
  users and, if the row is past absolute expiry, destroys the session and
  throws `401 SESSION_EXPIRED`. Idle timeout is delegated to the framework.
- Revocation paths:
  - `POST /auth/logout` → destroy one session.
  - `POST /auth/logout-all` → delete every other row + Redis keys.
  - `DELETE /auth/sessions/{id}` → revoke a specific device.
  - `POST /admin/users/{id}/revoke-sessions` → admin-driven, keeps caller's
    own session.
- On every revocation, `AuthSessionRecorder::revokeForUser` also calls
  `RbacResolver::forget([$user->id])` so permission changes take effect
  immediately even if a session somehow survives.

---

## 6. Password & token security

- Policy enforced in `Concerns\HasPasswordRules`: min length (default 10),
  max 4096, `uncompromised()` (HIBP via Redis cache), mixed case + number
  toggles from `lumex.auth.password.*`.
- `ChangePassword` verifies current, prevents reuse (`Hash::check($new, $old)`),
  stamps `password_changed_at`, revokes every other session.
- `RequestPasswordReset` is enumeration-safe: unknown emails return the same
  `202 { delivery: queued }` shape with no user-side audit row.
- `ResetPassword` consumes the token atomically (single UPDATE with WHERE on
  `consumed_at IS NULL AND expires_at > now`), resets password, revokes all
  sessions.
- `ResetPasswordNotification` links to the public SPA route
  `<frontend>/reset-password#token=…` (declared in `client/src/router.tsx`,
  outside the auth-guarded `/account` tree). The token rides in the URL
  **fragment**, which browsers never send to the server, so it cannot appear in
  nginx/Laravel access logs; `App\Support\LogRedactor` additionally masks any
  `token` key in log context.
- `IdentityToken` never stores raw values; SHA-256 hashed at issue and
  compared with `hash_equals` at consumption.
- Sensitive endpoints (`/auth/password/change`, admin role mutations) run
  `throttle:sensitive`.

---

## 7. Email verification

- Registration sets `email_verified_at = null` for real customers; the admin
  CLI command pre-sets it (§19 below) so bootstrapping never needs to wait
  for a mail round trip.
- `VerifyEmailNotification` builds a link to `<frontend>/verify-email#token=…`
  (public SPA route, same fragment rule as the reset link) where the SPA
  forwards the token to `POST /auth/email/verify`; the page also offers
  `POST /auth/email/resend` when the link is missing, expired or already used.
- `VerifyEmailAction::consume` (token in body) and `consumeByUserId`
  (Laravel signed URL fallback) both stamp the same audit event.
- `POST /auth/email/resend` is enumeration-safe: unknown emails still return
  `202`, no audit row.

---

## 8. Rate limiting

Configured in `config/lumex.php → lumex.auth.rate_limits`, wired by
`AppServiceProvider::registerRateLimiters()`:

| Bucket         | Default            | Key                             |
|----------------|--------------------|---------------------------------|
| `api`          | 60/min             | user id else IP                 |
| `auth` (wrap)  | 10/min             | IP                              |
| `login`        | 5/min              | `ip|email`                      |
| `register`     | 3/hour             | IP                              |
| `password`     | 5/hour             | `ip|email`                      |
| `verification` | 6/hour             | `ip|email`                      |
| `sensitive`    | 10/min             | authenticated user id else IP   |

The compound `ip|email` key prevents an attacker from rotating IPs to
brute-force a single account. Responses use the standard `429` envelope with
`code=RATE_LIMITED` and the `Retry-After` header set by Laravel.

---

## 9. Audit trail (identity §16)

Every authentication or account-mutation event dispatches an
`App\Events\IdentityEvent` with:

```
AuditEvent enum       LoginSuccess, LoginFailed, Logout, LogoutAll,
SessionRevoked, CustomerRegistered, StaffCreated, ProfileUpdated,
PasswordChanged, PasswordResetRequested, PasswordResetCompleted,
EmailVerificationRequested, EmailVerified,
RoleAssigned, RoleRevoked, RoleCreated, RoleUpdated, PermissionChanged,
AccountSuspended, AccountReactivated, AccountArchived
```

`App\Listeners\RecordAuditEvent` writes an `audit_logs` row synchronously
(so the audit survives even if the Redis queue is unreachable). Before
insert, `sanitize()` strips any key matching
`password|currentPassword|newPassword|password_confirmation|token|csrf|session|cookie|authorization`
— this is the second layer of defence; the Action is still responsible for
not passing secrets.

`App\Models\AuditLog` overrides `booted()` so `updating` / `deleting` throw
`ApiException(409, 'AUDIT_IMMUTABLE', …)`. In production the DB role
serving the API should be granted `INSERT, SELECT` only on this table.

The Admin UI reads the trail via `GET /admin/audit-logs` which is gated by
the `audit` permission.

---

## 10. HTTP surface

All routes are prefixed `/api/v1`. See `routes/api.php` for the source of
truth; the table below summarises the contract the SPA depends on
(`client/src/services/http/auth.ts`):

| Verb   | Path                                    | Guard                          | Permission   | Notes                                       |
|--------|-----------------------------------------|--------------------------------|--------------|---------------------------------------------|
| POST   | `/auth/register`                        | public, throttle:register      | —            | always `customer` role                      |
| POST   | `/auth/login`                           | public, throttle:login         | —            | returns AuthResultResource                  |
| GET    | `/auth/me`                              | auth:sanctum, active           | —            | `{user, permissions}`                       |
| POST   | `/auth/logout`                          | auth:sanctum, active           | —            | 204                                         |
| POST   | `/auth/logout-all`                      | auth:sanctum, active           | —            | 204                                         |
| POST   | `/auth/password/change`                 | auth:sanctum, active, sensitive| —            | keeps current session                       |
| POST   | `/auth/password/forgot`                 | public, throttle:password      | —            | enumeration-safe                            |
| POST   | `/auth/password/reset`                  | public, throttle:password      | —            | consumes token                              |
| GET    | `/auth/email/verify`                    | auth:sanctum, active           | —            | status of the current user                  |
| POST   | `/auth/email/verify`                    | public, throttle:verification  | —            | SPA flow — consumes token                   |
| GET    | `/auth/email/verify/{id}/{hash}`        | signed, verification throttle  | —            | Laravel signed URL fallback                 |
| POST   | `/auth/email/resend`                    | public, throttle:verification  | —            | enumeration-safe                            |
| GET    | `/auth/sessions`                        | auth:sanctum, active           | —            | list current user's sessions                |
| DELETE | `/auth/sessions`                        | auth:sanctum, active           | —            | logout from other devices                   |
| DELETE | `/auth/sessions/{id}`                   | auth:sanctum, active           | —            | revoke one device                           |
| GET    | `/account/profile`                      | auth:sanctum, active           | —            | combined user + profile + security          |
| PATCH  | `/account/profile`                      | auth:sanctum, active           | —            | whitelisted customer fields                 |
| GET    | `/admin/users`                          | auth:sanctum, active           | `users`      | paginated directory                         |
| POST   | `/admin/users`                          | auth:sanctum, active           | `users`      | creates manager/admin (must_change_password)|
| GET    | `/admin/users/{id}`                     | auth:sanctum, active           | `users`      | admin fields included                       |
| PATCH  | `/admin/users/{id}`                     | auth:sanctum, active           | `users`      | role/status/note updates                    |
| POST   | `/admin/users/{id}/revoke-sessions`     | auth:sanctum, active           | `users`      | kick all devices                            |
| GET/POST/PATCH/DELETE | `/admin/roles[/{id}]`   | auth:sanctum, active           | `roles`      | custom roles + permission set               |
| GET    | `/admin/permissions`                    | auth:sanctum, active           | `roles`      | read-only catalog                           |
| GET    | `/admin/audit-logs`                     | auth:sanctum, active           | `audit`      | filterable trail                            |

Errors follow the shared machine-readable envelope
(`docs/backend/API_CONVENTIONS.md`). Identity codes include
`INVALID_CREDENTIALS`, `USER_BLOCKED`, `EMAIL_TAKEN`, `PHONE_TAKEN`,
`WRONG_PASSWORD`, `PASSWORD_REUSED`, `TOKEN_INVALID`, `SESSION_EXPIRED`,
`LAST_ADMIN_PROTECTED`, `AUDIT_IMMUTABLE`, `UNKNOWN_ROLE`,
`UNKNOWN_PERMISSION`, `INVALID_STATUS`, plus the framework codes
(`FORBIDDEN`, `UNAUTHENTICATED`, `VALIDATION_ERROR`, `RATE_LIMITED`).

Messages come from `lang/{hy,ru,en}/auth.php` and honour the `SetLocale`
middleware contract.

---

## 11. Frontend contract

The SPA already ships an auth adapter
(`client/src/services/http/auth.ts`) that expects exactly these shapes:

- `BackendAuthUser` — camelCase ids as strings, ISO-8601 UTC timestamps,
  `roles: string[]`, `role: 'customer' | 'manager' | 'admin'`,
  `blocked: boolean`, `emailVerified: boolean`.
- `BackendAuthResult` — `{ user, permissions, token, csrfToken, expiresAt, absoluteExpiresAt }`
  with `token` always `""`.
- `BackendProfile` — `{ preferredLanguage, firstName, lastName, companyName, taxId, preferences }`.
- `BackendAccountSecurity` — `{ emailVerified, passwordChangedAt, lastLoginAt, activeSessions }`.
- `AccountSession` — `{ id, createdAt, lastUsedAt, expiresAt, ipAddress, userAgent, current }`.

`UserResource`, `AuthResultResource`, `AccountSessionResource` and
`AccountProfileResource` produce those payloads verbatim. The permission
array in every auth response is exactly `RbacResolver::permissionsFor(user)`;
the frontend rehydrates its `PERMISSION_MATRIX` from it, so server and UI
never drift.

Auth is backend-only: the client has no demo mode or auth mode selector —
every login round-trips the Laravel backend. The backend never falls back
silently; a request without a valid session
cookie receives `401 UNAUTHENTICATED`.

---

## 12. Bootstrapping & operations

First run after `php artisan migrate --seed`:

```
php artisan lumex:admin:create
# prompts: email, display name, password (twice), no defaults
```

The command:

- Refuses to run in production unless `LUMEX_BOOTSTRAP_ADMIN=true`.
- Validates the password against the same rules as the SPA.
- Never writes the raw password anywhere; the audit row records only
  `{email, role: admin, source: cli}`.
- Attaches the `admin` role if it exists, or throws a clear message asking
  the operator to seed the RBAC catalog first.

Environment knobs (`config/lumex.php → lumex.auth`):

| Key                                       | Default      | Purpose                             |
|-------------------------------------------|--------------|-------------------------------------|
| `password.min`                            | 10           | Minimum password length             |
| `password.require_mixed_case`             | true         | `Password::mixedCase()`             |
| `password.require_number`                 | true         | `Password::numbers()`               |
| `session.idle_seconds`                    | 7200         | Framework idle timeout              |
| `session.absolute_seconds`                | 1_209_600    | Absolute session expiry (14 d)      |
| `tokens.password_reset_minutes`           | 60           | Reset link lifetime                 |
| `tokens.email_verification_minutes`       | 1440         | Verify link lifetime                |
| `rate_limits.*`                           | see §8       | Bucket definitions                  |
| `bootstrap_admin_enabled`                 | false        | Allow `lumex:admin:create` in prod  |
| `confirm_password_timeout_seconds`        | 5400         | Sensitive-action password window    |

Database grants (production):

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON lumex.* TO 'lumex_api'@'%';
REVOKE UPDATE, DELETE ON lumex.audit_logs FROM 'lumex_api'@'%';
```

The `AuditLog` model already refuses mutation at the ORM layer; the DB
grant provides defence in depth against direct SQL.

---

## 13. Testing

`tests/Feature/IdentityContractTest.php` covers:

- Registration yields `customer` regardless of smuggled role fields.
- Login returns identical `INVALID_CREDENTIALS` for unknown email and wrong
  password (enumeration defence).
- Suspended account refuses login with `USER_BLOCKED`.
- A plain customer calling `/admin/users` receives `403`.
- Admin can list users.
- Suspending the only active admin returns `409 LAST_ADMIN_PROTECTED`.
- Password change rehashes and keeps the current session alive.
- Audit rows cannot be updated or deleted.
- Forgot-password is enumeration-safe for both existing and unknown emails.

`tests/Feature/AuthEmailLinkContractTest.php` pins the auth-email link contract:
both notifications must point at a path the React router actually declares, and
the token must sit in the URL fragment (never in the query string).

Combined with the V1 error contract / health / request-context suites the
server now runs 27 tests / 83 assertions in ~2 s.

---

## 14. What is *not* in V2

Deliberately out of scope:

- OAuth / social login (planned V3).
- MFA / TOTP.
- Multi-tenant workspace isolation.
- Bulk user import UI (the `CreateStaffUser` Action already supports the
  workflow; a CSV endpoint will land in V3).
- Password history beyond the immediate "cannot reuse" check.

These are tracked in `docs/backend/IMPLEMENTATION_ROADMAP.md`.
