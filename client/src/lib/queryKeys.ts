import type { QueryClient } from '@tanstack/react-query';
import type {
  AdminChatsParams,
  AdminDiscountsParams,
  AdminOrdersParams,
  AdminStatsPeriod,
  AdminUsersParams,
  CatalogFacetScope,
  FinanceSimulatorInput,
  GetProductsParams,
  OutboxQueryParams,
} from '../services/types';

export const LUMEX_SYNC_CHANNEL = 'lumex_sync_v1';
const SYNC_STORAGE_KEY = 'lumex_sync_v1_event';

const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const queryKeys = {
  me: (token?: string | null) =>
    token !== undefined ? (['me', token] as const) : (['me'] as const),

  products: {
    all: ['products'] as const,
    list: (params: GetProductsParams = {}) => ['products', params] as const,
    byIds: (ids: string[], activeOnly = false) =>
      ['products', 'byIds', ids, activeOnly] as const,
  },

  product: (slug?: string, preview = false) =>
    slug !== undefined
      ? preview
        ? (['product', slug, 'preview'] as const)
        : (['product', slug] as const)
      : (['product'] as const),

  relatedProducts: (productId?: string, limit?: number) =>
    productId !== undefined
      ? (['related-products', productId, limit] as const)
      : (['related-products'] as const),

  // Order-derived merchandising feeds. They depend on real baskets, so a new or
  // reversed order has to refresh them alongside prices and stock.
  frequentlyBoughtTogether: (productId?: string, limit?: number) =>
    productId !== undefined
      ? (['frequently-bought-together', productId, limit] as const)
      : (['frequently-bought-together'] as const),

  bestSellers: (limit?: number) =>
    limit !== undefined ? (['best-sellers', limit] as const) : (['best-sellers'] as const),

  categories: ['categories'] as const,
  brands: ['brands'] as const,
  // Admin directory reads (BUG-001): they expose unpublished/inactive/archived rows
  // the public projection hides, so they are keyed and invalidated separately.
  adminBrands: (archived = false) => ['admin', 'brands', archived] as const,
  adminCategories: (archived = false) => ['admin', 'categories', archived] as const,
  // Server-aggregated facet snapshots (audit F32). The family key is the
  // invalidation prefix; list keys carry the narrowing scope.
  catalogFacets: ['catalog-facets'] as const,
  catalogFacetsList: (scope: CatalogFacetScope = {}) =>
    ['catalog-facets', scope.categoryIds ?? [], scope.brandIds ?? []] as const,
  storeSettings: ['store-settings', 'public'] as const,
  adminStoreSettings: ['store-settings', 'admin'] as const,
  /** BUG-013 — read-only conflict report between settings and legacy delivery sources. */
  deliveryConfigConflicts: ['delivery-config-conflicts'] as const,
  promoRules: ['promo-rules'] as const,
  sitemap: ['sitemap-entries'] as const,

  // Run C: the current session's wholesale tier. Keyed by userId so a login or
  // a manager editing this shopper's group refreshes storefront pricing.
  customerPricingGroup: (userId?: string | null) =>
    userId !== undefined
      ? (['customer-pricing-group', userId] as const)
      : (['customer-pricing-group'] as const),

  // V5 authoritative pricing (backend mode). Keyed per sellable + qty so a price
  // card refresh only busts the rows that actually moved; the daily offer and the
  // admin commercial screens each have their own family.
  priceCard: (type?: string, id?: string | number, qty?: string | number) =>
    type !== undefined && id !== undefined
      ? (['price-card', type, String(id), qty ?? 1] as const)
      : (['price-card'] as const),
  dailyOffer: ['daily-offer'] as const,
  pricing: {
    priceLists: ['admin', 'pricing', 'price-lists'] as const,
    priceList: (id?: string) =>
      id !== undefined ? (['admin', 'pricing', 'price-list', id] as const) : (['admin', 'pricing', 'price-list'] as const),
    volumeTiers: ['admin', 'pricing', 'volume-tiers'] as const,
    promotions: ['admin', 'pricing', 'promotions'] as const,
    promotion: (id?: string) =>
      id !== undefined ? (['admin', 'pricing', 'promotion', id] as const) : (['admin', 'pricing', 'promotion'] as const),
    dailyOffers: ['admin', 'pricing', 'daily-offers'] as const,
    coupons: ['admin', 'pricing', 'coupons'] as const,
    couponReservations: ['admin', 'pricing', 'coupon-reservations'] as const,
    customerPricing: ['admin', 'pricing', 'customer-pricing'] as const,
    taxConfigurations: ['admin', 'pricing', 'tax-configurations'] as const,
    priceHistory: ['admin', 'pricing', 'price-history'] as const,
    bulk: ['admin', 'pricing', 'bulk'] as const,
    imports: ['admin', 'pricing', 'imports'] as const,
  },

  content: {
    all: ['content'] as const,
    list: (kind?: string) =>
      kind !== undefined
        ? (['content', 'list', kind] as const)
        : (['content', 'list'] as const),
    record: (key?: string) =>
      key !== undefined
        ? (['content', 'record', key] as const)
        : (['content', 'record'] as const),
    versions: (key?: string) =>
      key !== undefined
        ? (['content', 'versions', key] as const)
        : (['content', 'versions'] as const),
    public: ['content', 'public'] as const,
    completeness: ['content', 'completeness'] as const,
  },

  media: {
    all: ['media'] as const,
    usage: (id?: string) =>
      id !== undefined
        ? (['media', 'usage', id] as const)
        : (['media', 'usage'] as const),
  },

  searchSuggestions: (query?: string) =>
    query !== undefined
      ? (['search-suggestions', query] as const)
      : (['search-suggestions'] as const),

  cartValidation: (signature?: unknown) =>
    signature !== undefined
      ? (['cart-validation', signature] as const)
      : (['cart-validation'] as const),

  reviews: (productId?: string) =>
    productId !== undefined
      ? (['reviews', productId] as const)
      : (['reviews'] as const),

  myOrders: (userId?: string) =>
    userId !== undefined
      ? (['my-orders', userId] as const)
      : (['my-orders'] as const),

  myOrder: (userId?: string, id?: string) =>
    userId !== undefined
      ? (['my-order', userId, id] as const)
      : (['my-order'] as const),

  trackOrder: (orderId?: string, phone?: string) =>
    orderId !== undefined
      ? (['track-order', orderId, phone] as const)
      : (['track-order'] as const),

  myAddresses: (userId?: string) =>
    userId !== undefined
      ? (['my-addresses', userId] as const)
      : (['my-addresses'] as const),

  myNotificationPreferences: (userId?: string) =>
    userId !== undefined
      ? (['my-notification-preferences', userId] as const)
      : (['my-notification-preferences'] as const),

  myMessageHistory: (userId?: string) =>
    userId !== undefined
      ? (['my-message-history', userId] as const)
      : (['my-message-history'] as const),

  inAppNotifications: (userId?: string | null, visitorId?: string) =>
    userId !== undefined || visitorId !== undefined
      ? (['in-app-notifications', userId ?? 'guest', visitorId] as const)
      : (['in-app-notifications'] as const),

  visitorChat: (visitorId?: string) =>
    visitorId !== undefined
      ? (['visitor-chat', visitorId] as const)
      : (['visitor-chat'] as const),

  admin: {
    all: ['admin'] as const,
    suppliers: ['admin', 'suppliers'] as const,
    warehouses: ['admin', 'warehouses'] as const,
    transfers: ['admin', 'transfers'] as const,
    counts: ['admin', 'counts'] as const,
    purchases: ['admin', 'purchases'] as const,
    purchase: (id: string) => ['admin', 'purchases', id] as const,
    productReceipts: (id?: string) =>
      ['admin', 'purchases', 'product-receipts', id] as const,
    returns: ['admin', 'returns'] as const,
    return: (id: string) => ['admin', 'returns', id] as const,
    customers: ['admin', 'customers'] as const,
    customer: (id: string) => ['admin', 'customers', id] as const,
    inventoryPlanning: ['admin', 'inventory-planning'] as const,
    inventoryPlanningFor: (assumptions: {
      lookbackDays: number;
      coverDays: number;
      safetyUnits: number;
    }) => ['admin', 'inventory-planning', assumptions] as const,
    products: ['admin', 'products'] as const,
    categoryAttributes: (categoryId?: string) =>
      categoryId !== undefined
        ? (['admin', 'products', 'category-attributes', categoryId] as const)
        : (['admin', 'products', 'category-attributes'] as const),
    productsList: (params: GetProductsParams = {}) =>
      ['admin', 'products', params] as const,
    product: (id?: string) =>
      id !== undefined
        ? (['admin', 'product', id] as const)
        : (['admin', 'product'] as const),
    // Variant rows of one product; the ['admin', 'product'] prefix invalidation
    // covers this family, so product/variant changes bust it automatically.
    variants: (productId: string) =>
      (['admin', 'product', productId, 'variants'] as const),
    orderProductIds: ['admin', 'order-product-ids'] as const,
    discounts: ['admin', 'discounts'] as const,
    discountsList: (params: AdminDiscountsParams = {}) =>
      ['admin', 'discounts', params] as const,
    stockMovements: (productId?: string) =>
      productId !== undefined
        ? (['admin', 'stock-movements', productId] as const)
        : (['admin', 'stock-movements'] as const),
    // Authoritative inventory-engine picture read models (BUG-015). The family
    // prefix lets stock changes invalidate every open editor/inventory result.
    inventoryPicture: {
      all: ['admin', 'inventory', 'pictures'] as const,
      product: (id?: string) =>
        ['admin', 'inventory', 'pictures', 'product', id] as const,
      variant: (id?: string) =>
        ['admin', 'inventory', 'pictures', 'variant', id] as const,
      variants: (productId?: string, variantIdsKey?: string) =>
        ['admin', 'inventory', 'pictures', 'variants', productId, variantIdsKey] as const,
    },
    orders: ['admin', 'orders'] as const,
    ordersList: (params: AdminOrdersParams = {}) =>
      ['admin', 'orders', params] as const,
    // Per-tab order badge totals (audit F32): one `pageSize: 1` probe per status
    // instead of walking every matching order to count it client-side.
    orderStatusCounts: ['admin', 'order-status-counts'] as const,
    orderStatusCountsList: (filters: Record<string, unknown>) =>
      ['admin', 'order-status-counts', filters] as const,
    order: (id?: string) =>
      id !== undefined
        ? (['admin', 'order', id] as const)
        : (['admin', 'order'] as const),
    users: ['admin', 'users'] as const,
    usersList: (params: AdminUsersParams = {}) =>
      ['admin', 'users', params] as const,
    userOrderCounts: ['admin', 'user-order-counts'] as const,
    userOrderStats: ['admin', 'user-order-stats'] as const,
    coupons: ['admin', 'coupons'] as const,
    stats: (period?: AdminStatsPeriod) =>
      period !== undefined
        ? (['admin', 'stats', period] as const)
        : (['admin', 'stats'] as const),
    finance: (period?: AdminStatsPeriod) =>
      period !== undefined
        ? (['admin', 'finance', period] as const)
        : (['admin', 'finance'] as const),
    financeSimulator: (period: AdminStatsPeriod, input: FinanceSimulatorInput) =>
      ['admin', 'finance', 'simulate', period, input] as const,
    // ---------------- V8.3.3 treasury / reports / CRM (backend-only) -------
    // These read models exist only on the server: the IndexedDB demo has no
    // treasury ledger, no posted journal and no follow-up queue, so no demo key
    // collides with them. Each list key is a prefix of its filtered variants.
    treasury: {
      all: ['admin', 'treasury'] as const,
      movements: (params: Record<string, unknown> = {}) =>
        ['admin', 'treasury', 'movements', params] as const,
      transfers: (params: Record<string, unknown> = {}) =>
        ['admin', 'treasury', 'transfers', params] as const,
      categories: (params: Record<string, unknown> = {}) =>
        ['admin', 'treasury', 'categories', params] as const,
      accounts: (params: Record<string, unknown> = {}) =>
        ['admin', 'treasury', 'accounts', params] as const,
      balances: ['admin', 'treasury', 'balances'] as const,
    },
    reports: {
      all: ['admin', 'reports'] as const,
      sales: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'sales', range] as const,
      profit: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'profit', range] as const,
      cashFlow: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'cash-flow', range] as const,
      customerDebts: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'customer-debts', range] as const,
      supplierDebts: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'supplier-debts', range] as const,
      inventoryValue: ['admin', 'reports', 'inventory-value'] as const,
      bestSellers: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'best-sellers', range] as const,
      productProfitability: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'product-profitability', range] as const,
      customerStats: (range: Record<string, unknown> = {}) => ['admin', 'reports', 'customer-stats', range] as const,
      receivables: (params: Record<string, unknown> = {}) => ['admin', 'reports', 'receivables', params] as const,
      payables: (params: Record<string, unknown> = {}) => ['admin', 'reports', 'payables', params] as const,
    },
    crmSurface: {
      all: ['admin', 'crm'] as const,
      customers: (term: string = '') => ['admin', 'crm', 'customers', term] as const,
      notes: (customerId?: number, params: Record<string, unknown> = {}) =>
        ['admin', 'crm', 'notes', customerId, params] as const,
      tags: ['admin', 'crm', 'tags'] as const,
      customerTags: (customerId?: number) => ['admin', 'crm', 'tags', 'customer', customerId] as const,
      followups: (params: Record<string, unknown> = {}) =>
        ['admin', 'crm', 'followups', params] as const,
      profile: (customerId?: number) => ['admin', 'crm', 'profile', customerId] as const,
    },
    // ---------------- V8.3.4 payments / refunds / RMA console (backend-only) ----
    // The server owns every row here: payment intents, collection attempts,
    // transactions, refund obligations and RMAs. Keys deliberately do NOT reuse
    // `admin.returns`, which is the IndexedDB demo collection, so a demo echo can
    // never look like a refreshed server projection (§6).
    commerceOps: {
      all: ['admin', 'commerce-ops'] as const,
      methods: ['admin', 'commerce-ops', 'payment-methods'] as const,
      intents: (params: Record<string, unknown> = {}) =>
        ['admin', 'commerce-ops', 'intents', params] as const,
      intent: (id?: string) => ['admin', 'commerce-ops', 'intents', id] as const,
      transactions: (params: Record<string, unknown> = {}) =>
        ['admin', 'commerce-ops', 'transactions', params] as const,
      refunds: (params: Record<string, unknown> = {}) =>
        ['admin', 'commerce-ops', 'refunds', params] as const,
      refund: (id?: string) => ['admin', 'commerce-ops', 'refunds', id] as const,
      rmas: (params: Record<string, unknown> = {}) =>
        ['admin', 'commerce-ops', 'rmas', params] as const,
      rma: (id?: string) => ['admin', 'commerce-ops', 'rmas', id] as const,
      // Raw order projection: carries the numeric order id and the `order_items.id`
      // values that the storefront `Order` shape drops.
      order: (id?: string) => ['admin', 'commerce-ops', 'order', id] as const,
      // Raw order *directory*. Separate from `admin.ordersList`, which is keyed on
      // the normalized storefront page: same params, different payload shape, so
      // sharing the key would let one reader cast the other's rows.
      orderDirectory: (params: Record<string, unknown> = {}) =>
        ['admin', 'commerce-ops', 'order-directory', params] as const,
    },
    promoRules: ['admin', 'promo-rules'] as const,
    reviews: ['admin', 'reviews'] as const,
    callbacks: ['admin', 'callbacks'] as const,
    backInStock: ['admin', 'back-in-stock'] as const,
    newsletter: ['admin', 'newsletter'] as const,
    auditLogs: ['admin', 'audit-logs'] as const,
    auditLogsList: (params: {
      entityType?: string;
      page?: number;
      pageSize?: number;
    } = {}) => ['admin', 'audit-logs', params] as const,
    outbox: ['admin', 'outbox'] as const,
    outboxList: (params: OutboxQueryParams = {}) =>
      ['admin', 'outbox', params] as const,
    notificationTemplates: ['admin', 'notification-templates'] as const,
    chats: ['admin', 'chats'] as const,
    chatsList: (params: AdminChatsParams = {}) =>
      ['admin', 'chats', params] as const,
    chatMessages: (conversationId?: string) =>
      conversationId !== undefined
        ? (['admin', 'chat-messages', conversationId] as const)
        : (['admin', 'chat-messages'] as const),
    staffUsers: ['admin', 'staff-users'] as const,
    globalSearch: (query?: string) =>
      query !== undefined
        ? (['admin', 'global-search', query] as const)
        : (['admin', 'global-search'] as const),
  },
} as const;

export type DomainEvent =
  | 'supplierChanged'
  | 'purchaseChanged'
  | 'returnChanged'
  | 'customerChanged'
  | 'productChanged'
  | 'stockChanged'
  | 'priceChanged'
  | 'pricingChanged'
  | 'discountChanged'
  | 'couponChanged'
  | 'orderChanged'
  | 'settingsChanged'
  | 'contentChanged'
  | 'reviewChanged'
  | 'userChanged'
  | 'categoryChanged'
  | 'brandChanged'
  | 'promoRuleChanged'
  | 'moderationChanged'
  | 'chatChanged'
  | 'outboxChanged'
  | 'deliveryChanged'
  | 'treasuryChanged'
  | 'crmChanged'
  | 'paymentChanged'
  | 'refundChanged'
  | 'backupRestored';

export const DOMAIN_INVALIDATION_MAP: Record<
  DomainEvent,
  readonly (readonly unknown[])[]
> = {
  supplierChanged: [queryKeys.admin.suppliers, queryKeys.admin.purchases, queryKeys.admin.auditLogs],
  purchaseChanged: [queryKeys.admin.purchases, queryKeys.admin.orderProductIds, queryKeys.admin.inventoryPlanning, queryKeys.admin.stockMovements(), queryKeys.admin.products, queryKeys.admin.product(), queryKeys.admin.finance(), queryKeys.admin.stats(), queryKeys.admin.auditLogs],
  returnChanged: [queryKeys.admin.commerceOps.all, queryKeys.admin.returns, queryKeys.admin.orders, queryKeys.admin.order(), queryKeys.admin.customers, queryKeys.admin.inventoryPlanning, queryKeys.admin.finance(), queryKeys.admin.stats(), queryKeys.admin.orderStatusCounts, queryKeys.admin.auditLogs],
  customerChanged: [queryKeys.admin.customers, queryKeys.admin.orders, queryKeys.admin.order(), queryKeys.admin.auditLogs, queryKeys.customerPricingGroup(), queryKeys.products.all, queryKeys.product()],
  productChanged: [
    queryKeys.admin.inventoryPlanning,
    queryKeys.admin.stockMovements(),
    queryKeys.admin.inventoryPicture.all,
    queryKeys.admin.finance(),
    queryKeys.products.all,
    queryKeys.catalogFacets,
    queryKeys.product(),
    queryKeys.relatedProducts(),
    queryKeys.frequentlyBoughtTogether(),
    queryKeys.bestSellers(),
    queryKeys.searchSuggestions(),
    queryKeys.cartValidation(),
    queryKeys.sitemap,
    queryKeys.admin.products,
    queryKeys.admin.product(),
    queryKeys.admin.discounts,
    queryKeys.admin.stats(),
    queryKeys.admin.backInStock,
    queryKeys.admin.outbox,
    queryKeys.inAppNotifications(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  stockChanged: [
    queryKeys.admin.inventoryPlanning,
    queryKeys.admin.inventoryPicture.all,
    queryKeys.admin.finance(),
    queryKeys.products.all,
    queryKeys.catalogFacets,
    queryKeys.product(),
    queryKeys.relatedProducts(),
    queryKeys.frequentlyBoughtTogether(),
    queryKeys.bestSellers(),
    queryKeys.searchSuggestions(),
    queryKeys.cartValidation(),
    queryKeys.admin.products,
    queryKeys.admin.product(),
    queryKeys.admin.stockMovements(),
    queryKeys.admin.stats(),
    queryKeys.admin.backInStock,
    queryKeys.admin.outbox,
    queryKeys.inAppNotifications(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  priceChanged: [
    queryKeys.products.all,
    queryKeys.catalogFacets,
    queryKeys.product(),
    queryKeys.relatedProducts(),
    queryKeys.frequentlyBoughtTogether(),
    queryKeys.searchSuggestions(),
    queryKeys.cartValidation(),
    queryKeys.admin.products,
    queryKeys.admin.product(),
    queryKeys.admin.discounts,
    queryKeys.admin.stats(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  discountChanged: [
    queryKeys.products.all,
    queryKeys.product(),
    queryKeys.relatedProducts(),
    queryKeys.frequentlyBoughtTogether(),
    queryKeys.searchSuggestions(),
    queryKeys.cartValidation(),
    queryKeys.admin.discounts,
    queryKeys.admin.products,
    queryKeys.admin.product(),
    queryKeys.admin.stats(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  promoRuleChanged: [
    queryKeys.promoRules,
    queryKeys.admin.promoRules,
    queryKeys.products.all,
    queryKeys.product(),
    queryKeys.relatedProducts(),
    queryKeys.frequentlyBoughtTogether(),
    queryKeys.searchSuggestions(),
    queryKeys.cartValidation(),
    queryKeys.admin.discounts,
    queryKeys.admin.products,
    queryKeys.admin.product(),
    queryKeys.admin.stats(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  couponChanged: [
    queryKeys.admin.coupons,
    queryKeys.cartValidation(),
    queryKeys.admin.stats(),
    queryKeys.admin.auditLogs,
  ],
  // V5 backend-authoritative commercial writes (§34/§35). One event busts every
  // affected family — storefront cards, the daily offer and each admin screen —
  // so a server-side price change never leaves a stale client cache behind.
  pricingChanged: [
    queryKeys.priceCard(),
    queryKeys.dailyOffer,
    queryKeys.products.all,
    queryKeys.product(),
    queryKeys.cartValidation(),
    queryKeys.customerPricingGroup(),
    queryKeys.pricing.priceLists,
    queryKeys.pricing.volumeTiers,
    queryKeys.pricing.promotions,
    queryKeys.pricing.dailyOffers,
    queryKeys.pricing.coupons,
    queryKeys.pricing.couponReservations,
    queryKeys.pricing.customerPricing,
    queryKeys.pricing.taxConfigurations,
    queryKeys.pricing.priceHistory,
    queryKeys.pricing.bulk,
    queryKeys.pricing.imports,
    queryKeys.admin.coupons,
    queryKeys.admin.promoRules,
    queryKeys.admin.discounts,
  ],
  categoryChanged: [
    queryKeys.categories,
    queryKeys.adminCategories(false),
    queryKeys.adminCategories(true),
    queryKeys.products.all,
    queryKeys.catalogFacets,
    queryKeys.product(),
    queryKeys.searchSuggestions(),
    queryKeys.sitemap,
    queryKeys.admin.products,
    queryKeys.admin.stats(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  brandChanged: [
    queryKeys.brands,
    queryKeys.adminBrands(false),
    queryKeys.adminBrands(true),
    queryKeys.products.all,
    queryKeys.catalogFacets,
    queryKeys.product(),
    queryKeys.searchSuggestions(),
    queryKeys.sitemap,
    queryKeys.admin.products,
    queryKeys.admin.stats(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  orderChanged: [
    queryKeys.admin.customers,
    queryKeys.admin.returns,
    queryKeys.admin.inventoryPlanning,
    queryKeys.admin.orders,
    queryKeys.admin.order(),
    queryKeys.admin.orderStatusCounts,
    queryKeys.admin.stats(),
    queryKeys.admin.finance(),
    queryKeys.admin.products,
    queryKeys.admin.product(),
    queryKeys.admin.stockMovements(),
    queryKeys.admin.orderProductIds,
    queryKeys.admin.userOrderCounts,
    queryKeys.admin.userOrderStats,
    queryKeys.products.all,
    queryKeys.product(),
    queryKeys.frequentlyBoughtTogether(),
    queryKeys.bestSellers(),
    queryKeys.cartValidation(),
    queryKeys.myOrders(),
    queryKeys.myOrder(),
    queryKeys.trackOrder(),
    queryKeys.admin.outbox,
    queryKeys.admin.backInStock,
    queryKeys.inAppNotifications(),
    queryKeys.myMessageHistory(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  settingsChanged: [
    queryKeys.admin.inventoryPlanning,
    queryKeys.storeSettings,
    queryKeys.adminStoreSettings,
    queryKeys.deliveryConfigConflicts,
    queryKeys.customerPricingGroup(),
    queryKeys.products.all,
    queryKeys.product(),
    queryKeys.cartValidation(),
    queryKeys.admin.products,
    queryKeys.admin.stats(),
    queryKeys.admin.finance(),
    queryKeys.visitorChat(),
    queryKeys.admin.auditLogs,
  ],
  // Any change that can move a delivery promise: stock, lead time, shipping
  // rules, holidays or the cutoff time. Keeps chips, filters, cart and an open
  // checkout in sync without a reload.
  deliveryChanged: [
    queryKeys.storeSettings,
    queryKeys.adminStoreSettings,
    queryKeys.deliveryConfigConflicts,
    queryKeys.products.all,
    queryKeys.product(),
    queryKeys.relatedProducts(),
    queryKeys.searchSuggestions(),
    queryKeys.cartValidation(),
    queryKeys.myOrders(),
    queryKeys.myOrder(),
    queryKeys.trackOrder(),
    queryKeys.inAppNotifications(),
    queryKeys.admin.products,
    queryKeys.admin.product(),
    queryKeys.admin.orders,
    queryKeys.admin.order(),
    queryKeys.admin.stats(),
    queryKeys.admin.auditLogs,
    queryKeys.admin.outbox,
  ],
  reviewChanged: [
    queryKeys.reviews(),
    queryKeys.admin.reviews,
    queryKeys.products.all,
    queryKeys.product(),
    queryKeys.admin.stats(),
    queryKeys.admin.auditLogs,
  ],
  moderationChanged: [
    queryKeys.reviews(),
    queryKeys.admin.reviews,
    queryKeys.admin.callbacks,
    queryKeys.admin.backInStock,
    queryKeys.admin.newsletter,
    queryKeys.admin.stats(),
    queryKeys.admin.outbox,
    queryKeys.admin.auditLogs,
  ],
  userChanged: [
    queryKeys.me(),
    queryKeys.myOrders(),
    queryKeys.myOrder(),
    queryKeys.myAddresses(),
    queryKeys.myNotificationPreferences(),
    queryKeys.myMessageHistory(),
    queryKeys.inAppNotifications(),
    queryKeys.admin.users,
    queryKeys.admin.userOrderCounts,
    queryKeys.admin.userOrderStats,
    queryKeys.admin.staffUsers,
    queryKeys.admin.stats(),
    queryKeys.admin.globalSearch(),
    queryKeys.admin.auditLogs,
  ],
  chatChanged: [
    queryKeys.visitorChat(),
    queryKeys.admin.chats,
    queryKeys.admin.chatMessages(),
    queryKeys.inAppNotifications(),
    queryKeys.admin.stats(),
    queryKeys.admin.auditLogs,
  ],
  outboxChanged: [
    queryKeys.admin.outbox,
    queryKeys.admin.notificationTemplates,
    queryKeys.myMessageHistory(),
    queryKeys.myNotificationPreferences(),
    queryKeys.inAppNotifications(),
    queryKeys.admin.stats(),
    queryKeys.admin.auditLogs,
  ],
  // Any CMS content change: refresh the aggregated public read, every content
  // record/list/version query, the media registry and the sitemap (published
  // pages only). Storefront and admin stay in sync without a reload.
  contentChanged: [
    queryKeys.content.all,
    queryKeys.content.public,
    queryKeys.content.list(),
    queryKeys.content.record(),
    queryKeys.content.versions(),
    queryKeys.content.completeness,
    queryKeys.media.all,
    queryKeys.sitemap,
    queryKeys.admin.auditLogs,
  ],
  // Treasury writes post journal entries and move settlement balances, so every
  // §4 report and both debt ledgers have to be refetched. Nothing here touches
  // the demo `admin.finance` key — that report is IndexedDB-derived.
  treasuryChanged: [
    queryKeys.admin.treasury.all,
    queryKeys.admin.reports.all,
    queryKeys.admin.auditLogs,
  ],
  crmChanged: [
    queryKeys.admin.crmSurface.all,
    // `customers` is the prefix of every single-customer key, so one entry covers
    // the list and the detail screen without a second factory call.
    queryKeys.admin.customers,
    queryKeys.admin.reports.all,
    queryKeys.admin.auditLogs,
  ],
  // Collecting, failing or reconciling a payment changes the order's payment
  // state, the transaction ledger and every money report downstream, so the
  // whole commerce surface is refetched. The client never re-derives a captured
  // amount — it re-reads the server projection (§43).
  paymentChanged: [
    queryKeys.admin.commerceOps.all,
    queryKeys.admin.orders,
    queryKeys.admin.order(),
    queryKeys.admin.finance(),
    queryKeys.admin.reports.all,
    queryKeys.admin.stats(),
    queryKeys.admin.auditLogs,
  ],
  // A refund obligation is a liability until it executes; approval/execution
  // moves cash or bank again, so the same breadth applies.
  refundChanged: [
    queryKeys.admin.commerceOps.all,
    queryKeys.admin.returns,
    queryKeys.admin.orders,
    queryKeys.admin.order(),
    queryKeys.admin.finance(),
    queryKeys.admin.reports.all,
    queryKeys.admin.stats(),
    queryKeys.admin.auditLogs,
  ],
  backupRestored: [],
};

export type SyncBroadcastPayload = {
  event: DomainEvent;
  tabId: string;
  ts: number;
  entityId?: string;
};

export function broadcastDomainEvent(
  event: DomainEvent,
  entityId?: string,
): void {
  const payload: SyncBroadcastPayload = {
    event,
    tabId: TAB_ID,
    ts: Date.now(),
    ...(entityId ? { entityId } : {}),
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(LUMEX_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    } catch {
      // Ignore restricted context errors
    }
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }
}

const domainSyncListeners = new Map<DomainEvent, Set<() => void>>();

export function onDomainSync(
  event: DomainEvent,
  handler: () => void,
): () => void {
  let listeners = domainSyncListeners.get(event);
  if (!listeners) {
    listeners = new Set();
    domainSyncListeners.set(event, listeners);
  }
  listeners.add(handler);
  return () => {
    const current = domainSyncListeners.get(event);
    if (!current) return;
    current.delete(handler);
    if (current.size === 0) {
      domainSyncListeners.delete(event);
    }
  };
}

function notifyDomainSyncListeners(event: DomainEvent): void {
  const listeners = domainSyncListeners.get(event);
  if (!listeners) return;
  for (const listener of listeners) {
    listener();
  }
}

export function applyDomainInvalidation(
  queryClient: QueryClient,
  event: DomainEvent,
): void {
  notifyDomainSyncListeners(event);
  if (event === 'backupRestored') {
    void queryClient.invalidateQueries();
    return;
  }
  const keys = DOMAIN_INVALIDATION_MAP[event];
  for (const key of keys) {
    void queryClient.invalidateQueries({ queryKey: [...key] });
  }
}

export function invalidateDomain(
  queryClient: QueryClient,
  event: DomainEvent,
  options?: { broadcast?: boolean; entityId?: string },
): void {
  applyDomainInvalidation(queryClient, event);
  if (options?.broadcast === true) {
    broadcastDomainEvent(event, options?.entityId);
  }
}

export function subscribeCrossTabDomainSync(
  queryClient: QueryClient,
): () => void {
  if (typeof window === 'undefined') return () => {};

  const timers = new Map<DomainEvent, ReturnType<typeof setTimeout>>();

  const schedule = (payload: SyncBroadcastPayload | null | undefined) => {
    if (!payload || typeof payload.event !== 'string') return;
    if (payload.tabId === TAB_ID) return;
    if (
      payload.event !== 'backupRestored' &&
      !(payload.event in DOMAIN_INVALIDATION_MAP)
    ) {
      return;
    }

    const prevTimer = timers.get(payload.event);
    if (prevTimer) clearTimeout(prevTimer);
    timers.set(
      payload.event,
      setTimeout(() => {
        timers.delete(payload.event);
        applyDomainInvalidation(queryClient, payload.event);
      }, 60),
    );
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(LUMEX_SYNC_CHANNEL);
      channel.addEventListener(
        'message',
        (ev: MessageEvent<SyncBroadcastPayload>) => {
          schedule(ev.data);
        },
      );
    } catch {
      channel = null;
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== SYNC_STORAGE_KEY || !ev.newValue) return;
    try {
      const parsed = JSON.parse(ev.newValue) as SyncBroadcastPayload;
      schedule(parsed);
    } catch {
      // ignore malformed storage payloads
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    for (const timer of timers.values()) {
      clearTimeout(timer);
    }
    timers.clear();
    window.removeEventListener('storage', onStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore close failure
      }
    }
  };
}

const sessionExpiryListeners = new Set<() => void>();

export function notifySessionExpired(): void {
  for (const listener of sessionExpiryListeners) {
    listener();
  }
}

export function subscribeSessionExpired(handler: () => void): () => void {
  sessionExpiryListeners.add(handler);
  return () => {
    sessionExpiryListeners.delete(handler);
  };
}
