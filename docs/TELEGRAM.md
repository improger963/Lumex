# LUMEX — Telegram Business Notification Center

Staff-facing operational alerts delivered through the official Telegram Bot
API. Telegram is a **channel of the existing notification system**: every
message rides the durable `outbox_messages` ledger (channel `telegram`), so
retries, backoff, rate-limit handling, delivery history and honest
`sent`/`failed` statuses are shared with the rest of the platform — there is
no second notification engine.

Notifications work independently of whether the storefront or the admin panel
is open: domain events enqueue outbox rows, the queue worker delivers them,
and the scheduler produces stock sweeps, supplier deadlines and the daily
summary.

> **Wholesale applications:** LUMEX has no wholesale-application workflow, so
> no such event exists. Nothing is fabricated to fill the gap.

---

## 1. BotFather setup

1. In Telegram, open **@BotFather** and send `/newbot`.
2. Choose a display name (e.g. `LUMEX Ops`) and a username ending in `bot`
   (e.g. `lumex_ops_bot`). Record the **bot username** — you will need it for
   `TELEGRAM_BOT_USERNAME`.
3. BotFather replies with the **bot token**. Paste it into **Admin → Settings
   → Integrations → Telegram** (recommended — §3) or put it in the server env
   as `TELEGRAM_BOT_TOKEN`. Treat it like a database password: server-side
   only, never in the client, never in logs, never committed.
4. Recommended BotFather settings:
   - `/setdescription` — short description shown before a staff member starts
     the bot.
   - `/setcommands` — register the staff commands so Telegram shows them:
     ```
     start - Start / bind guidance
     connect - Bind this chat with a one-time code
     status - Show binding status
     disconnect - Unbind this chat
     help - Help
     ```

## 2. Environment configuration (legacy / bootstrap)

All values live in the **server** `.env` (never `VITE_`-prefixed). See
`server/.env.example`, `deploy/server.prod.env.example` and
`deploy/.env.prod.example`.

**This env block is the legacy/bootstrap path.** When credentials are saved
from the Admin Panel (§3), the database-managed configuration takes precedence
over everything here, and a **Disconnect** from the panel locks the env
fallback out permanently — a leftover `TELEGRAM_BOT_TOKEN` can never silently
reactivate a disconnected installation.

| Variable | Purpose |
| --- | --- |
| `LUMEX_TELEGRAM_ENABLED` | Master switch (`false` keeps everything dark). |
| `TELEGRAM_BOT_TOKEN` | BotFather token. Empty ⇒ integration disabled. |
| `TELEGRAM_BOT_USERNAME` | Bot username (used in linking instructions). |
| `TELEGRAM_WEBHOOK_SECRET` | Shared secret echoed back by Telegram; **required** for webhook authenticity. Generate e.g. `openssl rand -hex 32`. A panel-saved secret (`webhook_secret_cipher`) always wins over this value. |
| `LUMEX_TELEGRAM_PUBLIC_URL` | Public HTTPS origin for the webhook callback (nginx/tunnel hostname). Empty falls back to `APP_URL`; localhost is never registered as a public webhook. |

Optional tuning (defaults shown):

| Variable | Default | Meaning |
| --- | --- | --- |
| `LUMEX_TELEGRAM_BINDING_TTL_MIN` | `15` | Binding code lifetime. |
| `LUMEX_TELEGRAM_ALERT_THROTTLE_MIN` | `30` | Same event+entity collapses to one alert per window. |
| `LUMEX_TELEGRAM_CHAT_THROTTLE_MIN` | `5` | Per-conversation chat throttle. |
| `LUMEX_TELEGRAM_RATE_MAX` | `25` | Outbound ceiling per minute; bursts degrade into outbox backoff. |
| `LUMEX_TELEGRAM_SUMMARY_TIME` | `09:00` | Daily summary time (business timezone). |
| `LUMEX_TELEGRAM_SUPPLIER_DUE_DAYS` | `3` | Supplier deadline sweep horizon. |

**Fail-closed by design:** with `LUMEX_TELEGRAM_ENABLED=false` or an empty
token, no outbox rows are created at all — the system never claims a delivery
it could not make. Credentials are never serialized to the frontend, never
logged, and the admin status endpoint reports only whether credentials are
*present*.

After changing env: `php artisan config:clear` (and `config:cache` in prod).

## 3. Admin panel configuration (recommended)

The whole integration is configurable from **Admin → Settings → Integrations
→ Telegram** — no `.env` edits, no terminal commands, no server restarts.

### Saving a token

1. Paste the BotFather token into the **Bot token** field (password input;
   the value travels once and is never returned by any endpoint).
2. The server validates the shape, then calls Telegram **`getMe`** with the
candidate token *before anything is stored*. An invalid token is refused with
a named error and stored nowhere — a working credential is never replaced by
an unverified one.
3. On success the real **bot ID, username and name** are recorded, a
cryptographically secure webhook secret (`random_bytes(32)`, hex) is
generated, and — when a trusted public HTTPS URL is available
(`LUMEX_TELEGRAM_PUBLIC_URL` or `APP_URL`) — the webhook is registered via
**`setWebhook`** and verified via **`getWebhookInfo`**. The reported state is
observed, never claimed.

### Integration states

The credentials card always renders (every state is accessible) and shows one
of: **Not configured**, **Invalid credentials**, **Token validated**, **Webhook
awaiting public HTTPS URL**, **Webhook registration failed**, **Connected**,
**Disabled** — plus validation status/time, webhook URL, last error and a
**Verify**, **Reconnect** and **Disconnect** action.

### Local development

Token validation works on localhost. Without a public HTTPS URL the validated
configuration is stored encrypted and the screen shows **Webhook awaiting
public HTTPS URL**; localhost is never registered as a webhook and there is no
competing polling engine. Point `LUMEX_TELEGRAM_PUBLIC_URL` (or `APP_URL`) at
a real HTTPS origin and press **Reconnect webhook**.

### Bot replacement and disconnect

- **Replacing** a token cleans up the OLD bot's webhook (best effort) and —
  because the bot identity changed — revokes every staff binding, so staff
  must relink through the new bot. Bindings stamped with an older bot ID are
  never eligible for delivery, so a queued message can never be delivered by
  a replacement bot to a stale chat.
- **Disconnect** removes the webhook, revokes all bindings, clears the stored
  credentials and sets `credentials_source = 'none'`, which locks the env
  fallback out.

### Security properties

- Tokens and webhook secrets are encrypted at rest (Laravel `Crypt` /
  `APP_KEY`); plaintext never reaches the database, an API response, a log,
  an audit row, an exception or the browser.
- The API exposes only credential *presence* and safe metadata.
- Credential management is gated on the admin-only `telegram.credentials`
  permission — managers read the state but never hold the credentials.
- Every configuration change is audited **without secret values**.
- One authoritative resolver (`TelegramConfig`) is shared by the Bot API
  client, transport, recipients, webhook handler, notifier and scheduled
  commands; its cache is invalidated immediately on every change, so
  long-running queue workers pick up new credentials without a restart.

## 4. Webhook configuration

Staff commands (`/start`, `/connect`, …) and chat-message events arrive via
Telegram webhook. The panel (§3) registers and re-registers the webhook
automatically; the artisan command below is the manual/legacy path for
env-configured installations:

```bash
# Point the bot at this server (requires HTTPS + credentials + webhook secret)
php artisan lumex:telegram-webhook

# Custom URL if the public host differs from APP_URL
php artisan lumex:telegram-webhook --url=https://shop.example.com/api/v1/webhooks/telegram

# Remove the webhook (e.g. before decommissioning)
php artisan lumex:telegram-webhook --delete
```

The endpoint is `POST /api/v1/webhooks/telegram`. Authenticity is verified
with the `X-Telegram-Bot-Api-Secret-Token` header (`hash_equals` against the
resolved webhook secret — the panel-stored secret wins over
`TELEGRAM_WEBHOOK_SECRET`); a mismatch or a missing secret answers **403** and
nothing is processed. Once verified, the handler always answers `200` so
Telegram does not retry-storm on business-level issues. Caller-supplied
Telegram identities are never trusted for anything beyond binding: a binding
only becomes active through a code issued from an authenticated staff account.

## 5. Staff account linking

1. A staff member (admin **or** manager) opens
   **Admin → Settings → Integrations → Telegram** (`/admin/settings/telegram`)
   and, in the *My Telegram chat* card, clicks **Create linking code**.
2. The code is short-lived (default 15 min) and **single-use**. Only its hash
   is stored; the plaintext is shown once.
3. In Telegram, the staff member opens the bot and sends:
   ```
   /connect <CODE>
   ```
4. The bot verifies the code, binds the chat to that staff account and
   confirms. `/status` shows the current binding; `/disconnect` (or the admin
   UI's *Unlink* button) removes it.

An admin can also revoke any connected account from the *Connected staff
accounts* card. Blocked or deactivated staff stop receiving protected
notifications: eligibility is rechecked at delivery time, not only at
selection, so a revoked binding or a changed role parks subsequent deliveries
instead of leaking them.

## 6. Bot commands

| Command | Effect |
| --- | --- |
| `/start` | Greeting + binding guidance (or status when already linked). |
| `/connect <code>` | Bind this chat using a one-time code. |
| `/status` | Show binding state and locale. |
| `/disconnect` | Unbind this chat. |
| `/help` | Command help. |

## 7. Event catalogue

Fourteen real domain conditions, each with hy/ru templates and an admin deep
link that requires normal authentication:

| Event | Category | Deep link |
| --- | --- | --- |
| `order_new` | orders | `/admin/orders/{orderNumber}` |
| `order_cancelled` | orders | `/admin/orders/{orderNumber}` |
| `payment_confirmed` | payments | `/admin/payments` |
| `payment_failed` | payments | `/admin/payments` |
| `return_requested` | returns | `/admin/returns/{rmaNumber}` |
| `refund_completed` | returns | `/admin/refunds` |
| `chat_message` | chat | `/admin/chats` |
| `low_stock` / `out_of_stock` | inventory | `/admin/inventory` |
| `supplier_payment_due` | procurement | `/admin/suppliers` |
| `finance_posting_failed` | finance | `/admin/finance` |
| `app_failure` | operations | `/admin/audit` |
| `backup_failure` | operations | `/admin/settings` |
| `daily_summary` | summary | `/admin/finance/reports` |

New-order messages carry only minimal customer identification, product count,
the **actual** order total and currency, payment method/status, delivery
method, order status, creation time and the deep link — never passwords,
tokens or sensitive payment data.

Operational commands (also usable from cron if you prefer):

```bash
php artisan lumex:telegram-stock-alerts       # scheduled every 30 min
php artisan lumex:telegram-supplier-due       # scheduled daily 08:30 Yerevan
php artisan lumex:telegram-daily-summary      # scheduled at LUMEX_TELEGRAM_SUMMARY_TIME
php artisan lumex:telegram-daily-summary --date=2026-12-19   # manual backfill of one day
php artisan lumex:telegram-alert --message="..."             # ad-hoc operational alert
```

## 8. Daily business summary

Built exclusively from server-authoritative records: new / completed /
cancelled orders, confirmed payments, recognized sales revenue, refunds,
pending orders and low-stock products. **Revenue is shown as recognized
revenue, never as cash receipts.** Financial figures are included only for
recipients whose account holds the finance capability; others receive the
non-financial lines. Delivery time is configurable and runs in
`Asia/Yerevan` (`LUMEX_BUSINESS_TIMEZONE`).

## 9. Admin interface

**Admin Settings → Integrations → Telegram** (`/admin/settings/telegram`):

- Bot credentials card (§3): token save/replace, connection verification,
  automatic webhook registration, webhook status + last error, reconnect,
  disconnect, and the honest integration-state pill.
- Installation status (live / inactive / missing credentials), enable switch.
- Event-category toggles, daily summary switch + time.
- Per-user preferences: locale, categories, summary, unlink, **test
  notification** (a real Bot API round trip, never simulated).
- Connected staff accounts with revoke.
- hy/ru template editor with optimistic locking (a stale editor gets
  `409 VERSION_CONFLICT` and writes nothing).
- Delivery history (the telegram slice of the shared outbox ledger) with
  failure details and an authorized **resend** action.

Permissions: reads use the `outbox` capability, installation writes use
`settings`, and credential management (token save/verify/reconnect/disconnect)
uses the admin-only `telegram.credentials` permission; own-chat management
(link, preferences, test, unlink) is open to any authenticated active staff
account. Managers see the ledger and their own chat; only admins flip
installation switches, manage credentials, edit copy or unlink others.

## 10. Reliability notes

- Delivery is asynchronous through the durable outbox with stable
  event-recipient idempotency keys — duplicate scheduling is prevented.
- Telegram `429` / `Retry-After`, network failures and auth errors are retried
  with backoff; exhausted rows are parked with the real error recorded.
- Ambiguous outcomes are recorded honestly; the platform does **not** claim
  exactly-once delivery.
- Repeated errors, chat bursts and stock churn are deduplicated/throttled
  (per event+entity windows) to prevent notification storms.
- Telegram failures never block orders, payments or any business operation —
  the outbox row simply stays queued/failed and can be resent by an authorized
  operator.

## 11. Verification checklist for operators

Panel workflow (§3):

1. Open **Admin → Settings → Integrations → Telegram**, paste the BotFather
   token and save — the server validates it with a real `getMe`.
2. With a public HTTPS origin the webhook registers and verifies itself; the
   card shows **Connected**. On localhost it shows **Webhook awaiting public
   HTTPS URL** until `LUMEX_TELEGRAM_PUBLIC_URL`/`APP_URL` is a real HTTPS host
   (then press **Reconnect webhook**).
3. Send yourself a linking code, `/connect` it, press **Send test
   notification** — a real message arrives.
4. Place/cancel a test order or trigger a stock transition — the alert
   appears in Delivery history as `sent`.

Legacy env workflow:

1. Env values set, `config:cache` done.
2. `php artisan lumex:telegram-webhook` succeeds (Telegram accepts HTTPS URL).
3. Admin UI shows **Live** with the bot username.