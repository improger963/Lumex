# LUMEX Backend Domain Map

The modular monolith is partitioned into bounded areas that share one Laravel
process, one MySQL schema and one deployment. Boundaries are enforced by
convention, not by network calls: a domain owns its tables, models, actions
and events; it never writes another domain's tables directly.

Rules of engagement (full rationale in [ARCHITECTURE.md](ARCHITECTURE.md)):

- **Sync calls only downward** in the dependency graph below, via another
  domain's Action or Domain service. Never upward, never sideways into tables.
- **Cross-domain reactions go through events** (`App\Events\DomainEvent`,
  dispatched after commit).
- **One transaction = one aggregate owner**: an action writes its own domain's
  rows and dispatches events; listeners write their own.
- **Shared vocabulary** (Money, Currency, locale, pagination) lives in
  `app/Domain`, `app/Enums`, `app/Http/Resources` — the cross-cutting kernel.

## 1. Dependency graph

```
                    ┌───────────────────┐
                    │  Identity & RBAC  │  (no domain dependencies)
                    └─────────┬─────────┘
          ┌───────────────────┼───────────────────────┐
          ▼                   ▼                       ▼
    ┌──────────┐        ┌───────────┐           ┌──────────────┐
    │ Catalog  │◀───────│ Customers │           │ Content/Media│
    └────┬─────┘        └─────┬─────┘           └──────────────┘
         │                    │
    ┌────▼─────┐   ┌──────────▼─────────┐
    │ Pricing  │◀──┤     Promotions     │
    └────┬─────┘   └──────────┬─────────┘
         │                    │
    ┌────▼────────────────────▼─────┐   ┌───────────┐   ┌──────────┐
    │        Cart & Checkout        │──▶│ Delivery  │   │Inventory │
    └────────────┬──────────────────┘   └───────────┘   └────▲─────┘
                 │                                           │
          ┌──────▼──────┐                        ┌───────────┴──────┐
          │   Orders    │───────────────────────▶│     Suppliers    │
          └──┬───────┬──┘                        │   / Purchases    │
             │       │                           └──────────┬───────┘
      ┌──────▼──┐ ┌──▼──────┐                              │
      │Payments │ │ Returns │◀─────────────────────────────┘
      └────┬────┘ └──┬──────┘
           │         │
      ┌────▼─────────▼────┐
      │      Finance      │
      └───────────────────┘

  Supporting (depend on the above, nothing depends on them):
  Notifications · Communication · Merchandising · Analytics · Audit
```

## 2. Domains

| # | Domain | Owns (future tables) | Laravel entry points | Emits (stable events) | Consumes |
| --- | --- | --- | --- | --- | --- |
| 1 | Identity & Access | `users`, `sessions`, `roles`, `permissions`, `user_consents` | `AuthController`, `LoginUser` action, `UserPolicy`, Sanctum guards | `user.changed`, `session.revoked` | — |
| 2 | Customers | `customers`, `customer_groups`, `addresses` | `AddressController`, `CustomerPolicy` | `customer.changed` | Identity |
| 3 | Catalog | `products`, `categories`, `brands`, `attributes`, `variants`, `product_compatibilities` | `CategoryController` + `StoreCategoryRequest` + `CategoryResource`, `CatalogPolicy` | `product.changed`, `category.changed`, `brand.changed` | Identity |
| 4 | Inventory **(V4)** | `warehouses`, `inventory_balances`, `inventory_movements`, `inventory_reservations`, `inventory_adjustments`, `inventory_transfers`/`_items`, `inventory_counts`/`_items` | `InventoryEngine` (sole balance/ledger writer), `AdjustStock`/transfer/count actions, `InventoryBalancePolicy`, `StockChanged`/`InventoryChanged` events — see [INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) | `stock.changed`, `inventory.changed` | Catalog |
| 5 | Pricing **(V5)** | `price_lists`, `price_list_items`, `volume_price_tiers`, `customer_pricing_assignments`, `price_history`, `pricing_revisions`, `price_quotes`/`price_quote_items`, `price_bulk_operations`/`_items`, `tax_configurations` | `PricingEngine` (sole price authority) = `PriceListResolver`+`PromotionEngine`+`CouponValidator`+`TaxResolver`, base/bulk/import actions, `PriceList`/`PriceQuote`/`CustomerPricingAssignment`/`TaxConfiguration` policies, `PricingCache` + `InvalidatePricingCache` — see [PRICING_ARCHITECTURE.md](./PRICING_ARCHITECTURE.md) | `price.changed`, `pricing.changed`, `bulk_price.*`, `tax_configuration.*` | Catalog, Customers, Inventory (daily-offer gate) |
| 6 | Promotions & Coupons **(V5)** | `promotions`, `promotion_targets`/`_conditions`/`_benefits`/`_translations`/`_usages`, `coupons`, `coupon_targets`, `coupon_reservations`, `coupon_redemptions` | one `PromotionEngine` (non-stacking line/cart precedence, §16) + `CouponValidator`/reservation actions, `Promotion`/`Coupon` policies — daily offers are flagged promotions — see [PROMOTION_ARCHITECTURE.md](./PROMOTION_ARCHITECTURE.md) | `promotion.*`, `daily_offer.*`, `coupon.*` | Catalog, Customers, Pricing |
| 7 | Cart & Checkout **(V6)** | `carts`, `cart_items`, `checkout_sessions`, `customer_addresses` | one `CartEngine` (guest token / user identity, §07 merge, engine-side integrality) + one `CheckoutEngine` (uuid sessions, config-validated delivery/payment boundaries, material-change confirmation), `CartController`/`CheckoutController`, address CRUD — see [CART_ARCHITECTURE.md](./CART_ARCHITECTURE.md), [CHECKOUT_ARCHITECTURE.md](./CHECKOUT_ARCHITECTURE.md) | `cart.updated`, `checkout.updated` (broadcast-only `ShopperEvent`) | Catalog, Inventory (read), Customers, Pricing, Promotions |
| 8 | Orders **(V6)** | `orders`, `order_items`, `order_addresses`, `order_pricing_snapshots`, `order_status_history`, `order_inventory_allocations`, `order_cancellations`, `order_notes`, `order_documents`, `order_idempotency_records` | `PlaceOrder` (single atomic idempotent transaction), `TransitionOrderStatus`/`CancelOrder`/`FulfillOrder`/`AmendOrder`, `OrderPolicy` + guest tracking, `OrderCache`, four state dims — see [ORDER_ARCHITECTURE.md](./ORDER_ARCHITECTURE.md) | `order.placed`, `order.status.changed`, `order.cancelled`, `order.fulfilled`, `order.amended` (+ confirmed/completed/ready/dispatched) | Checkout, Catalog, Customers, Inventory, Pricing, Coupons |
| 9 | Payments | `payments`, `payment_attempts`, `refunds` | `RecordPayment` action, `PaymentPolicy` | `payment.status` | Orders |
| 10 | Delivery | `delivery_zones`, `delivery_methods`, `delivery_estimates` | `DeliveryService` (parity with `client/src/lib/delivery.ts`) | `settings.changed` (delivery) | Catalog, Customers |
| 11 | Procurement & Suppliers **(V4)** | `suppliers`, `supplier_contacts`, `supplier_products`, `purchase_orders`, `purchase_order_items`, `goods_receipts`/`_items`, `supplier_returns`/`_items` | `UpsertSupplier`, PO lifecycle + `PostGoodsReceipt`/`IssueSupplierReturn` actions → `InventoryEngine` for stock/cost, `ReplenishmentService`, policies — see [PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md) | `supplier.changed`, `purchase.changed`, `inventory.changed` | Suppliers→Catalog (cost), Inventory (Finance later) |
| 12 | Returns | `returns`, `return_items` | `ApproveReturn`/`RefundReturn` actions, `ReturnPolicy` | `return.changed` | Orders, Inventory, Finance |
| 13 | Finance | `financial_adjustments`, `finance_settings`, ledger views | `FinanceService` (exact `Money` math only) | — (reporting reads) | Orders, Payments, Purchases, Returns |
| 14 | Content & Media **(V9)** | `content_records`, `media_assets` | `ContentEngine` (sole write path: per-kind capability, `expectedVersion`, `history` ≤ 20, revert-as-new-version), `SiteContentAssembler` (the one public aggregate), `ContentDocumentValidator`, `MediaReferences`, `ContentCompletenessChecker`, `MediaLibrary` (master + WebP derivative, folders, privacy, usage-guarded delete), `SiteContentCache`, `ContentController`/`MediaController`, `private`/`public` disks — see [../CONTENT.md](../CONTENT.md) §12 | `content.changed` | Identity, Pricing/Promotions (the daily offer and a linked banner store **no money** — both read the V5 engines) |
| 15 | Communication & Notifications **(V9)** | `chat_conversations`, `chat_messages`, `in_app_notifications`, `notification_preferences`, `notification_templates`, `outbox_messages` (`callbacks`, `newsletter_subscribers` remain future) | `ChatEngine` + `ChatAccess` (binding-cookie ownership, per-visitor budget), `NotificationCenter`, `Preferences`, `TemplateRenderer`, `OrderNotifications`, `WorkingHours`; `Outbox` + `DeliverOutboxMessage` + `lumex:deliver-outbox` + `OutboxMail` — a row is `sent` only because a transport accepted it; Reverb channels in `routes/channels.php` | `notification.new`, `chat.message`, `chat.read` | Identity, Customers, Orders (status changes) |
| 16 | Administration & Audit | `audit_logs`, `settings`, `saved_views`, `extensions` | `Admin\*` controllers (RBAC-gated), append-only audit writer | `settings.changed`, `user.changed` | Identity (read-only actor) |
| — | Merchandising (analytics input) | `bundles`, `offer_rotations` | Scheduler (daily offer rotation), recommendation reads | `product.changed` (hint only) | Catalog, Promotions, Pricing |
| — | Analytics | aggregates, `admin_stats` snapshots | `Admin\StatsController`, read-only queries | — | Orders, Catalog, Customers, Finance |

## 3. Layering inside a domain

```
routes/api.php                → /api/v1 prefix, group + rate limit
Http/Controllers/Api/V1       → thin: authorize, delegate, serialize
Http/Requests/Api/V1          → validation (422 VALIDATION_ERROR)
Http/Resources                → response shape (PaginatedResource for lists)
Policies / Gates              → authorization (403 FORBIDDEN)
Actions                       → one business operation, one transaction
Domain services               → rules shared by several actions (PricingService…)
Models                        → persistence, casts, scopes (no business rules)
Events / Listeners / Jobs     → cross-domain reactions, async work, broadcast
```

`Support/` and `Domain/` value objects (`Money`) are the only intentionally
cross-cutting code; they hold no domain policy.

## 4. What is real today

Implemented in the V1 foundation: the transport contract, error contract,
request correlation, security middleware, health/readiness, `Money`/`Currency`,
`PaginatedResource`, `DomainEvent`/`DomainJob` bases, broadcast channel
authorization and the scheduler. Everything else in this map is a boundary
plan; no speculative tables or placeholder classes were generated. See
[IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) for the build order.
