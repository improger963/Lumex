# LUMEX Admin — Authorization Matrix & Enforcement

> ONE source of truth: `src/lib/permissions.ts`. This document is a human-readable
> mirror of that module — if they ever disagree, the code wins and this file must
> be corrected. The matrix is consumed by BOTH the UI guards (sidebar visibility,
> route redirects, field-level hiding) AND every role-restricted `api` function
> (authorization is re-checked inside the api layer, never trusted from the UI).

## Roles

| Role | Meaning |
|------|---------|
| `admin` | Owner/operator. Holds **every** capability. |
| `manager` | Shop staff. Runs daily operations and merchandising content. No control-plane, no brand/structural content, no cost/margin. |
| `customer` | Shopper. **No** admin capabilities; cannot reach `/admin`. |

`isStaff(role)` is `true` for `admin` and `manager` only. Unknown/absent roles
are always denied (`can(null|undefined, cap) === false`).

## Capability matrix

Legend: ● = granted, ○ = denied.

| Capability | admin | manager | Notes |
|------------|:-----:|:-------:|-------|
| `dashboard` | ● | ● | Operations cockpit home |
| `orders` | ● | ● | View/manage orders |
| `orders.fulfill` | ● | ● | Status transitions, packing |
| `orders.documents` | ● | ● | Invoice / receipt generation |
| `inventory` | ● | ● | Stock, movements |
| `products` | ● | ● | Catalog CRUD (selling price) |
| `products.costPrice` | ● | ○ | **Admin-only**: cost visibility |
| `products.margin` | ● | ○ | **Admin-only**: margin visibility |
| `categories` | ● | ● | |
| `brands` | ● | ● | |
| `discounts` | ● | ● | |
| `coupons` | ● | ● | |
| `promoRules` | ● | ● | Category/brand promo rules |
| `priceListImport` | ● | ● | Supplier price-list re-import |
| `chats` | ● | ● | Live chat |
| `inbox` | ● | ● | Unified inbox |
| `moderation` | ● | ● | Reviews, callbacks, back-in-stock |
| `outbox` | ● | ● | Notification outbox / templates |
| `customers` | ● | ● | Customer directory |
| `content.banners` | ● | ● | CMS merchandising |
| `content.announcement` | ● | ● | CMS merchandising |
| `content.faq` | ● | ● | CMS merchandising |
| `content.cta` | ● | ● | CMS merchandising |
| `content.benefits` | ● | ● | CMS merchandising |
| `content.homeRails` | ● | ● | Home product rails |
| `content.media` | ● | ● | Media upload / alt |
| `content.siteInfo` | ● | ○ | **Admin-only**: brand identity |
| `content.navigation` | ● | ○ | **Admin-only**: header/footer/bottom nav |
| `content.pages` | ● | ○ | **Admin-only**: informational pages |
| `content.legal` | ● | ○ | **Admin-only**: legal / consent |
| `content.seo` | ● | ○ | **Admin-only**: SEO defaults / JSON-LD |
| `content.homeBuilder` | ● | ○ | **Admin-only**: home section layout |
| `users` | ● | ○ | **Admin-only**: user & role management |
| `settings` | ● | ○ | **Admin-only**: store settings |
| `audit` | ● | ○ | **Admin-only**: audit log viewer |
| `backup` | ● | ○ | **Admin-only**: backup / restore / export |

Derived helpers: `canViewCostPrice(role)` = `can(role, 'products.costPrice')`,
`canViewMargin(role)` = `can(role, 'products.margin')`. By default a manager
sees neither; grant `products.costPrice` / `products.margin` to enable per role.

Combinators: `canAll(role, caps)` (every), `canAny(role, caps)` (at least one).

## Route → capability map

`ROUTE_CAPABILITY_MAP` maps an admin route segment to the capability that gates
it. The sidebar hides links the role lacks; the route guard redirects to `/403`
on direct navigation. `null` means "any staff member".

| Route segment | Capability |
|---------------|-----------|
| `` (index) | `null` (any staff) |
| `products` | `products` |
| `categories` | `categories` |
| `brands` | `brands` |
| `orders` | `orders` |
| `inventory` | `inventory` |
| `discounts` | `discounts` |
| `coupons` | `coupons` |
| `promo-rules` | `promoRules` |
| `moderation` | `moderation` |
| `chats` | `chats` |
| `outbox` | `outbox` |
| `inbox` | `inbox` |
| `customers` | `customers` |
| `users` | `users` |
| `settings` | `settings` |
| `audit` | `audit` |
| `backup` | `backup` |
| `content/site-info` | `content.siteInfo` |
| `content/navigation` | `content.navigation` |
| `content/home` | `content.homeBuilder` |
| `content/banners` | `content.banners` |
| `content/announcement` | `content.announcement` |
| `content/benefits` | `content.benefits` |
| `content/cta` | `content.cta` |
| `content/faq` | `content.faq` |
| `content/pages` | `content.pages` |
| `content/legal` | `content.legal` |
| `content/seo` | `content.seo` |
| `content/media` | `content.media` |

## Enforcement model (defense in depth)

1. **Route guard** — a staff route resolves its segment via `ROUTE_CAPABILITY_MAP`
   and redirects to `/403` when `can(role, cap)` is false. Hiding the sidebar
   link is a courtesy, never the security boundary.
2. **API layer** — every role-restricted `api`/`mockApi*` function calls
   `requireAuthorizedSession(roles)` and, for content, `assertCanManageContent(role, kind)`
   which maps the kind through `KIND_CAPABILITY` and throws HTTP 403 `FORBIDDEN`
   (with `requiredCapability` in the error detail) when denied. A crafted client
   call cannot bypass the UI guard.
3. **Field level** — cost price / margin columns and inputs render only when
   `canViewCostPrice` / `canViewMargin` is true, so a manager never sees them.

## Audit

Every admin mutation writes an audit entry via the single helper
`recordAuditLog(db, { actor, action, entityType, entityId, summary, before?, after? })`.
Content actions use `content.saveDraft | content.publish | content.unpublish |
content.schedule | content.revert` and `media.create | media.updateAlt |
media.delete`, with `entityType = content.<kind>` (or `media`) and a
`summarizeContentDiff` summary. The `AuditLogPage` viewer (admin-only, `audit`
capability) lists entries with filters/search; content changes invalidate it via
the `contentChanged` domain so it is always current.

## Tests

The matrix is unit-tested in `src/lib/__tests__/permissions.test.ts`: admin holds
all capabilities (and the master list has no duplicates), manager holds exactly
the operations + merchandising set and is denied every admin-only capability,
customer holds none, unknown/null roles are denied, and every route-mapped
capability is a real capability.
