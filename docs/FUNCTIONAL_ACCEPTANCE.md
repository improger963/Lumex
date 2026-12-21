# FUNCTIONAL_ACCEPTANCE — Lumex end-to-end business-workflow verification

**Date:** 2026-12-21 · **Scope:** the whole existing application · **Type:** end-to-end
system stabilization audit (feature freeze).

This document records what was **actually executed and verified** — not a design
intent. Every workflow below was driven through the running Laravel API (and, where a
screen exists, through the running browser application) against the **live MySQL
database**, and the result was re-read from the database and after a page reload.

Defects found and fixed during this audit are registered in
[`BUG_TRACKER.md`](./BUG_TRACKER.md) (`AUDIT-01 … AUDIT-19`). This file is the
acceptance side of that work: what works, how it was proven, and what is still
blocked.

---

## 1. Environment and method

| Item | Value |
| --- | --- |
| API | `artisan serve` — `http://127.0.0.1:8000` |
| Frontend | Vite dev server — `http://localhost:3000` |
| Realtime | Reverb WebSocket — `ws://127.0.0.1:8080` |
| Database | MySQL 8.4 — live `lumex` schema |
| Auth | Sanctum stateful cookie session, `Origin: http://localhost:3000` |
| Browser | Chromium via the agent Browser subagent (real session, admin + guest) |

**Method per workflow** — execute the real user action → check the API response
(both status and body) → check the database row → reload and re-read → check the
counterpart screen (admin ↔ storefront) → only then declare it operational.

**Isolation** — every write used throwaway fixture data (prefixed `S9-*`, `STB*`,
`STABILIZE-*`) and every run used unique identifiers (unique phone, unique codes,
unique idempotency keys). No operator credential, existing business record or
financial history was reset, rewritten or deleted.

**Money units** — the wire carries **major** AMD units (cart, quote, order,
coupon); the database and every `*_minor` field carry **minor** units (×100). The
harness asserts against the unit the field actually uses.

---

## 2. Verification gates

| Gate | Command | Result |
| --- | --- | --- |
| Audit harness (9 stages) | `python3 server/.run/audit/s1…s9` | **899 / 899 checks pass** |
| Server unit + feature | `cd server && ./vendor/bin/phpunit --testsuite=Feature` | **344 passed / 3,332 assertions** |
| Client unit | `cd client && npx vitest run` | **485 passed / 42 files** |
| Types | `cd client && npx tsc --noEmit` | **clean (exit 0)** |
| Style | `cd server && ./vendor/bin/pint --test <changed files>` | **PASS** |
| Browser | Chromium, real admin + guest sessions | re-verified (see §5) |

Harness stage breakdown:

| Stage | Area | Checks | Result |
| --- | --- | --- | --- |
| `s1_catalog.py` | Categories, brands, attributes, product, images, publication, stock | 24 | 24/24 |
| `s2_commerce.py` | Cart, checkout, order, allocation, fulfilment, COGS, ledger | 52 | 52/52 |
| `s3_payments.py` | Customer payments, returns, RMA, restock, refunds | 56 | 56/56 |
| `s4_identity.py` | Accounts, roles, permissions, suspension, audit trail | 38 | 38/38 |
| `s5_pricing.py` | Base price, promotions, price lists, coupons | 55 | 55/55 |
| `s6_content.py` | CMS pages, media, settings, SEO, catalog endpoints | 103 | 103/103 |
| `s7_procurement.py` | Warehouses, suppliers, POs, receipts, transfers, returns | 97 | 97/97 |
| `s7_finance_crm.py` | Accounts, journal, payables, receivables, CRM, reports | 265 | 265/265 |
| `s8_chat_realtime_notifications.py` | Chat, WebSocket, bell, templates, Telegram | 101 | 101/101 |
| `s9_lifecycle.py` | Full commercial lifecycle, end to end | 108 | 108/108 |

---

## 3. Workflow acceptance by domain

### 3.1 Authentication, accounts, roles and permissions — **VERIFIED**

- Register → the account is created, active, and can sign in; a phone number already
  in use is refused (`409 PHONE_TAKEN`) rather than silently reusing the account.
- Login with the new password succeeds; **the old password is refused**; a
  **suspended account cannot log in** and a suspended session **loses access
  immediately** (checked on the next request, not on the next login).
- Role administration: a role can be created, renamed, activated/deactivated and
  given a permission list; a **custom role grants exactly its own permission** and
  nothing else.
- A manager holds the operational permissions and **not** the admin-only ones.
- Role assignment is persisted and takes effect on the next request (permission
  cache invalidated on every change).
- The administrative actions are written to the audit trail, and the audit rows are
  present in MySQL.
- **Fixed during this audit:** `AUDIT-01` (role creation answered 201 with no
  permissions), `AUDIT-04` (abilities authorised with a class string — the category
  tree reorder and the bulk product lifecycle returned HTTP 500 and the CRM row
  rules were never evaluated), `AUDIT-16` (revoking another user's sessions signed
  the administrator out).

### 3.2 Categories, brands and dynamic attributes — **VERIFIED**

- Brand creation, category creation and a dynamic attribute each persist **exactly
  once** (no duplicate rows after the write) and are re-read from MySQL.
- The attribute is attached to the product and is stored in the catalogue snapshot.
- Category tree ordering, activation and publication persist and survive a reload.
- **Fixed during this audit:** `AUDIT-04` (the class-level category authorisation).

### 3.3 Product creation, editing, images and publication — **VERIFIED**

- A product is created with its **price snapshot** and its dynamic attributes; the
  row is persisted and re-read.
- An **image** can be attached: the media row is persisted in MySQL.
- A **draft product is not served** on the storefront; after the status change to
  `published` it **is** served, appears in the storefront list and carries the
  published price.
- The admin product screen shows the stock picture (on hand / reserved / available /
  incoming) and the **receipt history** with working links to the purchase order.
- Editing bumps the record version; the version history keeps the earlier snapshot;
  revert restores the previous copy **and** records a new version.
- **Fixed during this audit:** `AUDIT-19` (the receipt history was a permanent
  `501 NOT_IMPLEMENTED` stub that put a red error banner on every product page).

### 3.4 Inventory, stock persistence and availability — **VERIFIED**

- The opening stock is **on hand** and **nothing is reserved**; the inventory
  movement and the balance row are persisted.
- Placing an order **reserves** the units; fulfilling it takes them out of the free
  stock; the movement carries the unit cost (the COGS basis).
- The **storefront availability equals the admin console's `available`** for the
  same product, and the admin console reports the archived stock separately as
  `strandedOnHand` instead of advertising it as sellable.
- A manual stock adjustment into a **deactivated** warehouse is refused with
  `409 WAREHOUSE_INACTIVE` and **nothing is written to the database** — the console
  answers with a named refusal instead of a false "received".
- The admin restock control lands in the **active** default warehouse, persists
  after a reload, and the storefront number moves with it.
- **Fixed during this audit:** `AUDIT-18` (three leaks of the "only active
  warehouses hold sellable stock" rule: the write path accepted a deactivated
  warehouse, the console aggregate contradicted the storefront, and the client
  resolved a deactivated default warehouse).

### 3.5 Pricing, discounts, promotions and coupons — **VERIFIED**

- The base price resolves to the catalogue price.
- A promotion is created `draft`, gets a target and a benefit, reaches `active`,
  **lowers the storefront price**, and stops discounting when it is `paused` or
  `archived` — and is still listed in the admin directory afterwards.
- A price list is created `active`, its item price **drives the storefront price
  down**, and deactivating the list stops it from driving the price.
- A coupon persists with its benefit; a **duplicate is refused without creating a
  second row**; an unknown coupon is reported invalid **without leaking the
  reason**; a valid coupon is worth exactly its percentage.
- Applying the coupon at checkout persists the order **with the discount split
  out**, the redemption anchored on the order, the order line keeping the base
  price and carrying the coupon share; the coupon hold is consumed (not left
  dangling) and the usage counter is incremented; an exhausted coupon is reported
  invalid **with the usage-limit reason**.
- **Fixed during this audit:** `AUDIT-10` (a partial edit that only flipped `active`
  was refused for a missing code), `AUDIT-11` (a price-list clash was reported in
  coupon language).

### 3.6 Storefront, search, filters and product details — **VERIFIED**

- The catalog list answers and is not empty; a **published product slug exists in
  MySQL**; the product detail carries a **numeric price and a currency**.
- The search, filter, category-list and brand-list endpoints all answer.
- The storefront serves the product **after** the whole commercial lifecycle has run
  against it, with the published price and the received stock.
- The published page set is exposed publicly, and the storefront copy of a CMS page
  is the saved version.

### 3.7 Cart, checkout, delivery and order management — **VERIFIED**

- The cart holds the product at the published price; the coupon discounted it by
  exactly its percentage; the cart subtotal is the published price times the
  quantity.
- The checkout session opens; the quote carries the discounted total.
- The order is placed and persists in MySQL **with the discount split out**; the
  total is `subtotal − discount + delivery`; the delivery method is persisted.
- An **idempotent replay returns the same order** (no duplicate order).
- The order is linked to the customer account: the customer sees it in their list
  and in their detail, and **the operator sees the same total**.
- The customer's bell holds an order entry.
- **Fixed during this audit:** `AUDIT-15` (a guest order could carry a claimed
  visitor id).

### 3.8 Payments, fulfilment, returns and refunds — **VERIFIED**

- The customer order is persisted **and linked to the customer account**; the
  customer sees the order in their account list and in their payment history.
- The customer self-service lists the **offline** payment methods, and **unconfigured
  online providers are not offered**.
- A customer-initiated payment intent is persisted with the order total; the cash
  collection is captured on the intent.
- The admin payments console has a **populated method filter** (the catalogue is no
  longer empty).
- The order is fulfilled, the sold units leave the free stock, the order line
  records `fulfilled_qty`, the receivable recognises the **discounted** order total
  and the **cost of the goods delivered**, the ledger holds the revenue + COGS
  postings and **every posting is balanced**.
- A customer is eligible for a return on a fulfilled order: the request and its
  line persist, the customer sees the RMA in their own history, the admin directory
  lists it, the disposition persists with the resellable type, the **restock reports
  the returned quantity and puts the units back into stock**, the movement reference
  is recorded on the disposition, and the RMA reaches `completed`.
- A refund-resolved RMA raises a refund obligation; the refund is approved and
  executed; the refunded amount is recorded on the payment intent; the ledger holds
  both the order and the refund postings, and the restock posted the **COGS
  reversal**.
- **Fixed during this audit:** `AUDIT-13` (the payment-method catalogue was empty),
  `AUDIT-12` (payment-method availability had three sources of truth, so the admin
  Settings toggle did not decide what the checkout accepted), `AUDIT-17` (the RMA
  restock rolled back entirely because a UUID was written into an integer column).

### 3.9 Suppliers, procurement and warehouses — **VERIFIED**

- A warehouse can be created, renamed and read back; it is active. Deleting a
  warehouse that carries inventory history **deactivates** it instead of destroying
  the history.
- A supplier can be created, updated and read back; a supplier product carries a
  purchase price and a lead time.
- A purchase order is created `draft`, **persisted with its line**, survives the
  reload with its total, and walks `pending_approval → approved → ordered` with the
  status, the approver and the totals persisted at each step.
- A goods receipt is posted into the warehouse: the receipt and its line persist,
  the receipt list holds it, the closed and cancelled transitions persist.
- A supplier return is issued against the receipt.
- **Fixed during this audit:** `AUDIT-09` (supplier payment, supplier return and
  goods receipt all died with HTTP 500 because the document-number probe read a
  column that does not exist).

### 3.10 Finance, accounting, CRM and reports — **VERIFIED**

- The finance block of the settings document is a mapping and the cost input is
  present; the **public projection hides both** the finance block and the markup
  input while keeping the store name.
- The chart of accounts answers: an account is created, persisted, active, read back
  and deleted; the settlement-account list answers; the cash and bank accounts are
  created and persisted and the cash account is mapped to the cash ledger; a rename
  persists.
- The treasury category list answers; an income and an expense category are created
  and mapped to their ledgers; the categories keep their **Armenian and Russian
  names**; a rename persists.
- The financial period list answers; a period is created, persists and starts open;
  it can be **closed** (status persisted) and **reopened**.
- The journal: the list answers; the **preview reports a balanced entry** and its
  debit total, and **reports an unbalanced entry** as such; an entry is created,
  persists, lands in the period and its debits equal its credits; a **replay is
  flagged as a replay and creates no second entry**; a **refused unbalanced entry
  reports the balance invariant**; a **reversal** carries its own id, is described
  as a reversal, is a second entry, flags the original as reversed and is balanced.
- The treasury movement list answers; an income and an expense movement persist and
  keep their amount; a replay is the same row and creates no second movement; the
  cash account appears in the treasury balances, the balance counts the income and
  the expense, the position is income minus expense; a voided movement reports
  `voided`, the status persists and it no longer counts as an expense.
- An internal transfer carries an id, starts `pending`, **a pending transfer moves
  nothing**, and a posted transfer reports `posted`.
- A settlement account that carries history is **deactivated**, not deleted.
- The payable starts open; the goods receipt recognises the GRNI balance; the
  payable list and read answer.
- An advance payment carries a number and can be **confirmed**; an unallocated
  payment opens a supplier advance; an allocation settles part of the payable and
  the advance records it; a confirmed settlement reports `confirmed`; the payable
  reaches `settled`; the payment allocation is recorded.
- The supplier statement reports the supplier; the supplier payment and receivable
  lists answer.
- The posting job list answers, the **posting outbox is not empty**, and the
  simulation answers with a payload and **refuses an unknown scope**.
- The queue worker consumes **every** queue the application dispatches to
  (`default`, `finance`, `imports`, `notifications`) — before the audit it consumed
  `default` only, so the imports, the financial postings and the outbox delivery
  never ran (`AUDIT-20`).
- CRM: the customer list answers; a note is created, persisted and keeps its body;
  a pinned note reports the pinned state; a tag is created, **assigned, persisted
  and detached**; a follow-up is created, persisted, completed and persisted; the
  profile answers and reports the segment; the classification persists; the
  directory and the overview answer; a contact update and a contact note persist;
  the follow-up and the note are removed.
- The reports answer: sales, inventory value and customer statistics.
- **Fixed during this audit:** `AUDIT-02` (CRM tag assignment died with HTTP 500 —
  the pivot has no `created_at`), `AUDIT-03` (the customer profile read died with
  HTTP 500 — `last_contacted_at` had no cast), `AUDIT-05` (a cleared profile field
  was dropped and reported as saved), `AUDIT-06` (an undated CRM follow-up died
  with HTTP 500), `AUDIT-07` (a financial period could be created past the
  journal's own timestamp range), `AUDIT-08` (deleting a settlement account died
  with HTTP 500 instead of deactivating).

### 3.11 CMS, banners, SEO and all admin settings — **VERIFIED**

- The public content payload is an object and every expected section is present.
- The published legal pages are exposed publicly; the brand name is set in both
  locales and is the same proper noun in both; **no replacement characters** in the
  site-info or SEO blocks; `hreflang` declares both storefront locales; **no
  Armenian slot holds Cyrillic copy and vice versa**; **every published page
  carries both Armenian and Russian titles**.
- A page can be created (`draft`), updated (version bumped), published, read back
  from the storefront aggregate, unpublished, reverted (restoring the first copy
  **and** recording a new version) and deleted — with the row, the version and the
  history all verified in MySQL.
- The staff preview and the media library answer; a media create returns the
  derived key.
- The admin settings document carries the finance block and the cost input; the
  public projection hides them. A threshold can be saved (version bumped, value
  persisted), **restored to the original** (restoration persisted), and a refused
  save **does not touch the document**.
- **Fixed during this audit:** `AUDIT-14` (an empty published CMS record blanked the
  four legal pages; eight seeded pages shipped with empty hy/ru titles and the
  completeness checker never looked at pages).

### 3.12 Chat, WebSocket, notifications and Telegram — **VERIFIED**

- The empty thread carries no conversation and no messages; the widget knows whether
  support is working.
- A new thread carries a uuid, remembers the visitor name, persists and is `open`;
  **another browser sees an empty thread** (the transcript is not leaked).
- The visitor message persists; the inbox counts the unread visitor message; the
  staff list answers; the reply clears the admin unread counter and raises the
  visitor one; the staff reply persists; the thread reports `closed` and the status
  persists; the internal note persists; the visitor sees the chat reply.
- The bell holds a chat-reply entry whose title and body are authored **in both
  languages**; the entry carries the thread; another browser sees an empty bell; the
  entry reports itself read and the flag persists; read-all answers with a count.
- The outbox ledger and the template list answer; a probe template exists; the saved
  copy persists.
- Telegram: the settings, the templates and the bindings answer; the own-binding
  answer is a state, not an error; the linking code answers with a code and an
  expiry and is stored **hashed** in MySQL; the webhook **refuses a payload without
  the secret and a payload with a wrong secret**.
- Realtime: the WebSocket handshake reaches Reverb; the server authorized the admin
  chats channel and the thread channel; the visitor message **reached the admin
  socket** and the staff reply reached the socket.
- **Fixed during this audit:** `AUDIT-15` (the guest bell credential was minted from
  a **claimed** visitor id).

---

## 4. Admin → storefront synchronisation matrix

| Admin action | Storefront / customer side | Verified |
| --- | --- | --- |
| Product published | Product becomes visible and priced on the catalog and detail pages | yes |
| Product image uploaded | Image is served on the product page | yes |
| Stock received (goods receipt / adjustment) | Availability on the storefront rises by the received quantity | yes |
| Stock received into a deactivated warehouse | **Refused** (`409 WAREHOUSE_INACTIVE`), storefront unchanged | yes |
| Promotion activated | Storefront price drops; cart and checkout price with it | yes |
| Promotion paused / archived | Storefront price returns to base | yes |
| Price list item set | Storefront price follows the list | yes |
| Price list deactivated | Storefront price stops following the list | yes |
| Coupon applied | Cart and checkout carry the discount; the redemption is consumed | yes |
| CMS page published | The storefront aggregate carries the saved copy | yes |
| CMS page reverted / deleted | The storefront follows the new version / the page disappears | yes |
| Settings threshold saved | Public projection reflects the saved value; the finance block stays private | yes |
| Payment method toggled in Settings | The checkout offers exactly the offered list | yes |
| Delivery settings saved | Checkout delivery options and tariffs follow | yes |
| Role / permission changed | The affected account's access changes on the next request | yes |
| Account suspended | The live session loses access immediately | yes |
| Order fulfilled | The customer's order and bell reflect the fulfilment; the ledger recognises revenue + COGS | yes |
| Return completed | The units are back in stock; the ledger holds the COGS reversal | yes |

---

## 5. Browser verification (real session)

Re-checked in Chromium against the running stack after the last fix:

| Screen | Result |
| --- | --- |
| Admin product (stock picture) | on hand 267 / reserved 10 / **available 137** / incoming 0 |
| Admin restock `+1` through the UI | **201**, landed in the **active** default warehouse → 268 / 10 / **138** / 0, still there after a reload |
| Admin product → receipt history | **no error banner** (no `NOT_IMPLEMENTED`, no request-id, zero red-banner elements in the DOM); **10 real receipts** rendered, the line reads `16 · 12 × 1 500 ֏` — the leading segment is the product id, no longer an empty string; the receipt dates are working links (clicked → `/admin/purchases/22`, which renders the purchase detail page with its line items and movement history) |
| Admin product, Armenian | Փաստացի մնացորդ / Ամրագրված / Հասանելի վաճառքի համար / Սպասվող — all translated |
| Admin product, Russian | Фактический остаток / Зарезервировано / Доступно к продаже / Ожидается — all translated |
| Storefront product API | availability **138** = the admin console's available |
| Public legal pages | **8 / 8 page × language combinations** render real body copy with a **non-blank `<h1>`** and no "not found" message: `/legal/delivery` (hy `Առաքում`, ru `Доставка`), `/legal/privacy` (hy `Գաղտնիության քաղաքականություն`, ru `Политика конфиденциальности`), `/legal/returns` (hy `Վերադարձևփոխանակում`, ru `Возврат и обмен`), `/legal/terms` (hy `Օգտագործման պայմաններ`, ru `Условия использования`) |

Screenshots are stored under `client/.evidence/`.

---

## 6. Localization (Armenian / Russian)

- Every published CMS page carries **both** an Armenian and a Russian title.
- No Armenian slot holds Cyrillic copy and vice versa — the public content payload
  is checked slot by slot.
- The notification (bell) title and body are authored in both languages.
- The admin inventory labels translate in both languages.
- The payment-method catalogue carries the same hy/ru names the storefront renders.
- The admin console and the checkout show identical method names.
- The server-side error strings added during this audit exist in **en / hy / ru**
  (`finance.period_errors.range_out_of_range`, `inventory.errors.WAREHOUSE_INACTIVE`,
  the price-list code messages).

---

## 7. External blockers (integrations without usable credentials)

These were **not** verified end to end because the credentials/peer are not available
in this environment. They are reported as blocked, not as passing:

| Integration | Blocked on | What was verified instead |
| --- | --- | --- |
| **Telegram Bot API** | no bot token / chat id | Settings read/write, template store, binding linking (code + expiry, stored hashed), and the webhook's **secret refusal** were all exercised live; only the outbound call to `api.telegram.org` was not performed |
| **Online payment provider** (online kind methods) | no provider credentials | The catalogue rows, the eligibility rules and the refusal of unconfigured online providers were verified; no provider transaction was attempted |
| **SMTP / mail transport** | no SMTP credentials | Notification records and the bell entries were verified in MySQL; no message was actually delivered by a mail server |
| **Production TLS / reverse proxy** | production host not in scope | The container, nginx and deploy configuration were not exercised in this audit |

---

## 8. Residual observations (not defects, no action taken)

- **Stranded stock rows.** The audit found balance rows in deactivated warehouses
  (96–120 units for `STABILIZE-SKU-001`). Every one belongs to an audit-fixture
  product in an audit-fixture warehouse (`STB7*`, `STB7F*`, `S9-*-GUARD`); no real
  business product and no real warehouse is affected. They were **left in place** —
  removing rows is a destructive action on financial history and needs the operator's
  decision. The admin console now reports them separately as `strandedOnHand`
  instead of advertising them as sellable.
- **The audit harness itself** was corrected in several places during this run
  (wrong route paths, a coupon `minSubtotal` sent in minor units, a deactivated
  warehouse picked as the default, a fulfilment attempted on a terminal order, a
  CRM note id read from the wrong envelope key). Those were **script** errors, not
  product defects; the product paths they exercised were re-run afterwards and pass.

---

## 9. How to re-run

```bash
# the API, the realtime server and the frontend
cd server && php artisan serve --host=127.0.0.1 --port=8000
cd server && php artisan reverb:start
cd client && npm run dev

# the audit stages (each against the live API + live MySQL)
cd server/.run/audit
python3 s1_catalog.py
python3 s2_commerce.py
python3 s3_payments.py
python3 s4_identity.py
python3 s5_pricing.py
python3 s6_content.py
python3 s7_procurement.py
python3 s7_finance_crm.py
python3 s8_chat_realtime_notifications.py
python3 s9_lifecycle.py

# the automated gates
cd server && ./vendor/bin/phpunit --testsuite=Feature && ./vendor/bin/pint --test
cd client && npx tsc --noEmit && npx vitest run
```

The harness only ever **reads** the database through `.run/audit/dbq.php`, which
accepts `SELECT` statements only.

> **Leave ~75 s between stages.** Each stage signs in as the admin, and the login
> bucket is limited to **5 attempts per 60 s per IP** (`LUMEX_RATE_LOGIN_MAX` /
> `LUMEX_RATE_LOGIN_DECAY`). Running the stages back to back therefore trips the
> limiter and the stage exits with `429 RATE_LIMITED` before its first check — the
> throttle working as designed, not a product defect.

---

## 10. Result

All twelve domains were exercised through real business workflows against the
running application, the live API and the live MySQL database. Every confirmed
defect found during the audit is fixed, registered in
[`BUG_TRACKER.md`](./BUG_TRACKER.md) and covered by a regression gate. The
external integrations listed in §7 are the only parts that could not be proven end
to end.

**Final manual acceptance stays with the operator** — only the operator can mark an
issue VERIFIED.
