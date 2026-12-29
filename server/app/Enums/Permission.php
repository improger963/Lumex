<?php

namespace App\Enums;

/**
 * Canonical server-side permission names.
 *
 * Mirrors client/src/lib/permissions.ts (single source of truth on the
 * frontend). Adding a new backend capability here must be paired with the
 * matching frontend Capability so UI visibility and API authorization stay
 * aligned (identity §08).
 *
 * RolesAndPermissionsSeeder owns the initial role → permission mapping.
 * RbacResolver is the only place the server translates a user's roles into
 * a flat permission set (see docs/backend/IDENTITY_AND_SECURITY.md).
 */
final class Permission
{
    // Cockpit
    public const DASHBOARD = 'dashboard';

    // Phase 04 §1 — confidential acquisition-cost / gross-profit / margin
    // visibility in the sales report. Admin-only by design: it is absent from
    // managerDefaults(), so ordinary order permissions never leak it.
    public const REPORTS_PROFIT = 'reports.profit';

    // Orders / fulfilment
    public const ORDERS = 'orders';

    public const ORDERS_FULFILL = 'orders.fulfill';

    public const ORDERS_DOCUMENTS = 'orders.documents';

    // Inventory (Phase 02: single logical stock; supplier/purchase grants retired)
    public const INVENTORY = 'inventory';

    public const RETURNS = 'returns';

    public const RETURNS_REFUND = 'returns.refund';

    // Payments & delivery (Backend V7) — operational grants. Money execution
    // (refund approve/execute) stays behind the admin-only returns.refund.
    public const PAYMENTS = 'payments';

    public const DELIVERY = 'delivery';

    // Catalog
    public const PRODUCTS = 'products';

    public const PRODUCTS_COST_PRICE = 'products.costPrice';

    public const PRODUCTS_MARGIN = 'products.margin';

    public const CATEGORIES = 'categories';

    public const BRANDS = 'brands';

    // Physical price-label designer (Visual Price Label Designer §1/§12).
    // `priceLabels` lets authorized product staff generate and print labels —
    // it rides alongside `products` in the manager set. Template management
    // (`priceLabels.manage`) is admin-only: it rewrites the reusable layout
    // every future label inherits, so it is a distinct grant absent from
    // managerDefaults() and reached only via all().
    public const PRICE_LABELS = 'priceLabels';

    public const PRICE_LABELS_MANAGE = 'priceLabels.manage';

    // Merchandising / promotions / pricing
    public const DISCOUNTS = 'discounts';

    public const COUPONS = 'coupons';

    public const PROMO_RULES = 'promoRules';

    public const PRICE_LIST_IMPORT = 'priceListImport';

    // Pricing management (Backend V5 §32) — additive so existing role rows
    // keep working; only admin receives them implicitly via all().
    public const PRICE_LISTS = 'priceLists';

    public const CUSTOMER_PRICING = 'customerPricing';

    public const TAX_CONFIG = 'taxConfig';

    public const BULK_PRICES = 'bulkPrices';

    public const PRICING_HISTORY = 'pricingHistory';

    // Communication
    public const CHATS = 'chats';

    public const INBOX = 'inbox';

    public const OUTBOX = 'outbox';

    public const MODERATION = 'moderation';

    // Telegram Dynamic Admin Configuration — managing the bot credentials,
    // webhook registration and disconnect. Admin-only on purpose (NOT in
    // managerDefaults): ordinary managers read the integration state and run
    // their own chat, but never hold the bot's credentials.
    public const TELEGRAM_CREDENTIALS = 'telegram.credentials';

    // Customers
    public const CUSTOMERS = 'customers';

    // V8.3.2 CRM — managing other people's notes/tags/follow-ups and system tags.
    public const CUSTOMERS_MANAGE = 'customers.manage';

    // CMS — merchandising (manager-editable)
    public const CONTENT_BANNERS = 'content.banners';

    public const CONTENT_ANNOUNCEMENT = 'content.announcement';

    public const CONTENT_FAQ = 'content.faq';

    public const CONTENT_CTA = 'content.cta';

    public const CONTENT_BENEFITS = 'content.benefits';

    public const CONTENT_HOME_RAILS = 'content.homeRails';

    public const CONTENT_MEDIA = 'content.media';

    public const CONTENT_MERCHANDISING = 'content.merchandising';

    // CMS — structural (admin only)
    public const CONTENT_SITE_INFO = 'content.siteInfo';

    public const CONTENT_NAVIGATION = 'content.navigation';

    public const CONTENT_PAGES = 'content.pages';

    public const CONTENT_LEGAL = 'content.legal';

    public const CONTENT_SEO = 'content.seo';

    public const CONTENT_HOME_BUILDER = 'content.homeBuilder';

    // Identity, settings, audit, backup (admin only)
    public const USERS = 'users';

    public const ROLES = 'roles';

    public const SETTINGS = 'settings';

    public const AUDIT = 'audit';

    public const BACKUP = 'backup';

    /**
     * Capabilities granted to `manager` by default. Mirrors
     * MANAGER_CAPABILITIES in client/src/lib/permissions.ts.
     *
     * @return list<string>
     */
    public static function managerDefaults(): array
    {
        return [
            self::DASHBOARD,
            self::ORDERS,
            self::ORDERS_FULFILL,
            self::ORDERS_DOCUMENTS,
            self::INVENTORY,
            self::RETURNS,
            self::PAYMENTS,
            self::DELIVERY,
            self::PRODUCTS,
            self::CATEGORIES,
            self::BRANDS,
            self::PRICE_LABELS,
            self::DISCOUNTS,
            self::COUPONS,
            self::PROMO_RULES,
            self::PRICE_LIST_IMPORT,
            self::CHATS,
            self::INBOX,
            self::MODERATION,
            self::OUTBOX,
            self::CUSTOMERS,
            self::CUSTOMERS_MANAGE,
            self::CONTENT_BANNERS,
            self::CONTENT_ANNOUNCEMENT,
            self::CONTENT_FAQ,
            self::CONTENT_CTA,
            self::CONTENT_BENEFITS,
            self::CONTENT_HOME_RAILS,
            self::CONTENT_MEDIA,
            self::CONTENT_MERCHANDISING,
        ];
    }

    /**
     * Every capability the server recognizes. Admin receives all of them.
     *
     * @return list<string>
     */
    public static function all(): array
    {
        return [
            ...self::managerDefaults(),
            self::REPORTS_PROFIT,
            self::PRICE_LISTS,
            self::CUSTOMER_PRICING,
            self::TAX_CONFIG,
            self::BULK_PRICES,
            self::PRICING_HISTORY,
            self::RETURNS_REFUND,
            self::PRODUCTS_COST_PRICE,
            self::PRODUCTS_MARGIN,
            self::PRICE_LABELS_MANAGE,
            self::CONTENT_SITE_INFO,
            self::CONTENT_NAVIGATION,
            self::CONTENT_PAGES,
            self::CONTENT_LEGAL,
            self::CONTENT_SEO,
            self::CONTENT_HOME_BUILDER,
            self::TELEGRAM_CREDENTIALS,
            self::USERS,
            self::ROLES,
            self::SETTINGS,
            self::AUDIT,
            self::BACKUP,
        ];
    }

    /**
     * Domain grouping for the admin permission browser.
     *
     * @return array<string, list<string>>
     */
    public static function groupedByDomain(): array
    {
        return [
            'cockpit' => [self::DASHBOARD],
            // Phase 04 §1 — the sales report's confidential profit block.
            'reports' => [self::REPORTS_PROFIT],
            // Phase 03 — payments live with orders; the accounting domain is retired.
            'orders' => [self::ORDERS, self::ORDERS_FULFILL, self::ORDERS_DOCUMENTS, self::PAYMENTS],
            'inventory' => [self::INVENTORY, self::RETURNS, self::RETURNS_REFUND],
            'catalog' => [self::PRODUCTS, self::PRODUCTS_COST_PRICE, self::PRODUCTS_MARGIN, self::CATEGORIES, self::BRANDS, self::PRICE_LABELS, self::PRICE_LABELS_MANAGE],
            'pricing' => [
                self::DISCOUNTS, self::COUPONS, self::PROMO_RULES, self::PRICE_LIST_IMPORT,
                self::PRICE_LISTS, self::CUSTOMER_PRICING, self::TAX_CONFIG,
                self::BULK_PRICES, self::PRICING_HISTORY,
            ],
            'communication' => [self::CHATS, self::INBOX, self::OUTBOX, self::MODERATION, self::TELEGRAM_CREDENTIALS],
            'customers' => [self::CUSTOMERS, self::CUSTOMERS_MANAGE],
            'content' => [
                self::CONTENT_BANNERS, self::CONTENT_ANNOUNCEMENT, self::CONTENT_FAQ,
                self::CONTENT_CTA, self::CONTENT_BENEFITS, self::CONTENT_HOME_RAILS,
                self::CONTENT_MEDIA, self::CONTENT_MERCHANDISING, self::CONTENT_SITE_INFO,
                self::CONTENT_NAVIGATION, self::CONTENT_PAGES, self::CONTENT_LEGAL,
                self::CONTENT_SEO, self::CONTENT_HOME_BUILDER,
            ],
            'identity' => [self::USERS, self::ROLES, self::SETTINGS],
            'operations' => [self::AUDIT, self::BACKUP, self::DELIVERY],
        ];
    }
}
