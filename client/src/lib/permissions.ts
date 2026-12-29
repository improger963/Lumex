import type { UserRole } from '../services/types';

/**
 * SINGLE SOURCE OF TRUTH for admin authorization.
 *
 * This one data structure is consumed by BOTH:
 *  - UI guards (`RequireAdminRole`, sidebar visibility, field-level hiding), and
 *  - every role-restricted `api` function (checked inside the api layer, not just the UI).
 *
 * Mirror of the matrix documented in `docs/ADMIN.md`. Keep the two in sync.
 *
 * Rules (from the master plan):
 *  - `admin`    = everything.
 *  - `manager`  = orders, inventory, chats/inbox, moderation, products (NO cost price unless
 *                 explicitly granted via `products.costPrice`), merchandising content
 *                 (banners, announcement, FAQ, CTA, Home rails, benefits, media upload).
 *                 Manager can NOT access Users, Settings, Audit, Backup, SiteInfo, Navigation,
 *                 Legal/consent pages, or SEO defaults.
 *  - `customer` = no admin capabilities at all.
 */
export type Capability =
  // Operations cockpit
  | 'dashboard'
  // Phase 04 §1 — confidential cost/profit/margin blocks in the sales report
  // (admin-only; mirrors server Permission::REPORTS_PROFIT).
  | 'reports.profit'
  | 'orders'
  | 'orders.fulfill'
  | 'orders.documents'
  | 'inventory'
  | 'returns'
  | 'returns.refund'
  // Money operations (Backend V7 §08–§17 / §38–§40). The server grants both of
  // these to `manager` (Permission::managerDefaults), so the mirror must too —
  // otherwise a manager who is allowed to collect a cash payment is sent to
  // /403 by the client before the request is ever made.
  | 'payments'
  | 'delivery'
  | 'products'
  | 'products.costPrice'
  | 'products.margin'
  | 'categories'
  | 'brands'
  // Physical price-label designer (Visual Price Label Designer §1/§12). Mirrors
  // server Permission::PRICE_LABELS (manager) and PRICE_LABELS_MANAGE (admin-only).
  // Product staff generate & print (`priceLabels`); only admin edits the reusable
  // templates every future sticker inherits (`priceLabels.manage`).
  | 'priceLabels'
  | 'priceLabels.manage'
  | 'discounts'
  | 'coupons'
  | 'promoRules'
  | 'priceListImport'
  // Pricing management (Backend V5 §32) — admin-only by default
  | 'priceLists'
  | 'customerPricing'
  | 'taxConfig'
  | 'bulkPrices'
  | 'pricingHistory'
  | 'chats'
  | 'inbox'
  | 'moderation'
  | 'outbox'
  | 'customers'
  // CMS — merchandising (manager-editable)
  | 'content.banners'
  | 'content.announcement'
  | 'content.faq'
  | 'content.cta'
  | 'content.benefits'
  | 'content.homeRails'
  | 'content.media'
  /** Hero carousel + daily offer merchandising (storefront campaign surfaces). */
  | 'content.merchandising'
  // CMS — structural / brand (admin-only)
  | 'content.siteInfo'
  | 'content.navigation'
  | 'content.pages'
  | 'content.legal'
  | 'content.seo'
  | 'content.homeBuilder'
  // Control plane (admin-only)
  | 'users'
  | 'settings'
  // Telegram bot credentials (token save / verify / reconnect / disconnect).
  // Admin-only by design: a manager may READ the integration state but never
  // holds the bot's credentials (mirrors Permission::TELEGRAM_CREDENTIALS).
  | 'telegram.credentials'
  | 'audit'
  | 'backup';
  // Phase 03 — the 'finance' capability was retired with the accounting console.

const MANAGER_CAPABILITIES: readonly Capability[] = [
  'dashboard',
  'orders',
  'orders.fulfill',
  'orders.documents',
  'inventory',
  'returns',
  'payments',
  'delivery',
  'products',
  'categories',
  'brands',
  'priceLabels',
  'discounts',
  'coupons',
  'promoRules',
  'priceListImport',
  'chats',
  'inbox',
  'moderation',
  'outbox',
  'customers',
  'content.banners',
  'content.announcement',
  'content.faq',
  'content.cta',
  'content.benefits',
  'content.homeRails',
  'content.media',
  'content.merchandising',
];

/** Every capability — admin implicitly holds all of them. */
export const ALL_CAPABILITIES: readonly Capability[] = [
  ...MANAGER_CAPABILITIES,
  'reports.profit',
  'priceLists',
  'customerPricing',
  'taxConfig',
  'bulkPrices',
  'pricingHistory',
  'returns.refund',
  'products.costPrice',
  'products.margin',
  'priceLabels.manage',
  'content.siteInfo',
  'content.navigation',
  'content.pages',
  'content.legal',
  'content.seo',
  'content.homeBuilder',
  'users',
  'settings',
  'telegram.credentials',
  'audit',
  'backup',
];

export const PERMISSION_MATRIX: Record<UserRole, ReadonlySet<Capability>> = {
  admin: new Set<Capability>(ALL_CAPABILITIES),
  manager: new Set<Capability>(MANAGER_CAPABILITIES),
  customer: new Set<Capability>(),
};

/** True when `role` holds `capability`. Unknown/absent roles are denied. */
export function can(
  role: UserRole | null | undefined,
  capability: Capability,
): boolean {
  if (!role) return false;
  return PERMISSION_MATRIX[role]?.has(capability) ?? false;
}

/** True when `role` holds every listed capability. */
export function canAll(
  role: UserRole | null | undefined,
  capabilities: readonly Capability[],
): boolean {
  return capabilities.every((c) => can(role, c));
}

/** True when `role` holds at least one of the listed capabilities. */
export function canAny(
  role: UserRole | null | undefined,
  capabilities: readonly Capability[],
): boolean {
  return capabilities.some((c) => can(role, c));
}

/**
 * Cost price / margin visibility is configurable per role. By default only admin
 * sees cost & margin; a manager is granted it only if `products.costPrice` is in
 * their capability set (it is NOT by default — see matrix).
 */
export function canViewCostPrice(role: UserRole | null | undefined): boolean {
  return can(role, 'products.costPrice');
}

export function canViewMargin(role: UserRole | null | undefined): boolean {
  return can(role, 'products.margin');
}

export function isStaff(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'manager';
}

/**
 * Maps an admin route segment to the capability that gates it. Consumed by the
 * sidebar (to hide links) and by route guards (to redirect to /403). `null`
 * means "any staff member" (no specific capability required).
 */
export const ROUTE_CAPABILITY_MAP: Record<string, Capability | null> = {
  '': null, // dashboard index
  products: 'products',
  categories: 'categories',
  brands: 'brands',
  'price-labels': 'priceLabels',
  orders: 'orders',
  inventory: 'inventory',
  // Phase 03 — the standalone returns/payments/refunds consoles retired; those
  // operations run inside /admin/orders/:id, and the `returns` / `payments`
  // capabilities still gate the server endpoints those panels call.
  delivery: 'delivery',
  discounts: 'discounts',
  coupons: 'coupons',
  'promo-rules': 'promoRules',
  'price-lists': 'priceLists',
  'customer-pricing': 'customerPricing',
  tax: 'taxConfig',
  'bulk-prices': 'bulkPrices',
  'pricing-history': 'pricingHistory',
  moderation: 'moderation',
  chats: 'chats',
  outbox: 'outbox',
  inbox: 'inbox',
  customers: 'customers',
  // Phase 04 §2 — only the customer notes endpoints remain under /admin/crm,
  // and they still share the customers grant server-side.
  crm: 'customers',
  settings: 'settings',
  backup: 'backup',
  // Phase 03 — the single sales report rides the `orders` grant.
  'reports/sales': 'orders',
  // Phase 05 §1/§8 — the CMS screens, the users console and the audit log are
  // tabs of a workspace now: the route only needs a staff session and each tab
  // gates on its own capability (WEBSITE_TAB_CAPABILITIES, SETTINGS_TAB_CAPABILITIES).
  website: null,
};
