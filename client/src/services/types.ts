export type Locale = 'hy' | 'ru';

export type LocalizedString = {
  hy: string;
  ru: string;
};

export type ProductSpec = {
  key: LocalizedString;
  value: LocalizedString;
};

/**
 * Server-aggregated facet snapshot (GET /catalog/filters, audit F32). The
 * storefront derives every sidebar badge from these aggregates instead of
 * walking the whole catalog client-side.
 */
export type CatalogFacetOption = {
  id: string;
  value: string;
  label: LocalizedString;
  colorHex: string | null;
  /** Rendered `attribute::option` pair (hy) — the key `specKeys` filters accept. */
  specKey: string;
  /** Published products in the facet pool carrying this option. */
  count: number;
};

export type CatalogFacetAttribute = {
  id: string;
  code: string;
  type: string;
  unit: string | null;
  label: LocalizedString;
  options: CatalogFacetOption[];
};

export type CatalogFacets = {
  brands: Array<{ id: string; name: string; slug: string; count: number }>;
  attributes: CatalogFacetAttribute[];
  /** Published products per category (leaf categories; parents roll up client-side). */
  categoryCounts: Record<string, number>;
  /** Pool products with real buyable stock (active warehouse, positive balance). */
  inStockCount: number;
  priceRange: { min: number; max: number; currency: string } | null;
  totalProducts: number;
};

/** Narrowing sent to the facets endpoint — mirrors the catalog list filters. */
export type CatalogFacetScope = {
  categoryIds?: string[];
  brandIds?: string[];
};

export type ProductSeo = {
  title?: LocalizedString;
  description?: LocalizedString;
};

export type ProductDiscount = {
  type: 'percent' | 'fixed';
  value: number; // percent (1–100) or fixed AMD amount
  startsAt?: string; // ISO timestamp
  endsAt?: string; // ISO timestamp
  active: boolean;
  /**
   * Promotion-center metadata (all optional and backward compatible).
   * `name` is the administrator-facing campaign name, `campaignId` groups the
   * same campaign across several products, `draft`/`archived` are lifecycle
   * flags. Pricing still only reads `active` + the date window, so records
   * written by older versions keep working unchanged.
   */
  name?: LocalizedString;
  campaignId?: string;
  draft?: boolean;
  archived?: boolean;
};

export type DiscountStatus = 'active' | 'scheduled' | 'expired' | 'inactive';

/**
 * One authoritative pricing summary for a product. Produced by the pricing
 * engine and exposed on public/admin projections so every UI surface renders
 * the same resolved numbers instead of recalculating promotions.
 */
export type PricingSummary = {
  basePrice: number;
  effectivePrice: number;
  discountAmount: number;
  discountPercent: number;
  source: 'product' | 'category' | 'brand' | 'none';
  /** Rule id for category/brand campaigns, campaign id (or product id) for product discounts. */
  promotionId?: string;
  startsAt?: string;
  endsAt?: string;
  /** Engine resolution state; `none` means no campaign priced this line. */
  status: DiscountStatus | 'none' | null;
};

export type ProductVariant = {
  id: string;
  label: LocalizedString;
  priceDelta?: number; // signed AMD delta from base price
  stock?: number;
  skuSuffix?: string;
  /** Swatch colour ("#rrggbb") for professional colour selectors; null when unset. */
  colorHex?: string | null;
  /** Full variant SKU — public catalog cards and the admin projection expose it. */
  sku?: string;
  /** Structured attribute combination that produced this variant. */
  combination?: Record<string, unknown>;
  /** Active/inactive state — admin projection only. */
  isActive?: boolean;
  /** Acquisition cost in AMD major units — present solely for cost-privileged actors. */
  cost?: number | null;
  /** Variant-specific image URLs in gallery order. */
  images?: string[];
  /** Variant-scannable code; one barcode never means two sellables (§8). */
  barcode?: string | null;
  /** `LX-1…` record code inside the variant band — admin only, never public. */
  internalCode?: string;
  /** Set only when this variant is the retained form of a converted product (§5). */
  originProductId?: string;
  /** Owning product id — projected by the admin variant endpoint. */
  productId?: string;
  /** Resolved inherited specifications with this variant's overrides. */
  specs?: ProductSpec[];
  attributes?: ProductAttributes;
  /** Admin projection only — this variant's OWN overrides, without the parent values. */
  ownAttributes?: ProductAttributes;
};

/**
 * The main product rendered as its own selectable option (the default swatch).
 * The storefront shows [defaultVariant, ...variants]; selecting the default
 * variant means "the base product itself" (no variant id) so the original
 * configuration can always be restored (BUG-022).
 */
export type DefaultVariant = {
  id: 'base';
  sku: string;
  label: LocalizedString;
  colorHex: string | null;
  priceDelta: number;
};

/** Client → server variant write body (admin CRUD). */
export type ProductVariantPayload = {
  sku?: string;
  /** Variant's own scannable identity; null/empty clears the stored value. */
  barcode?: string | null;
  label?: LocalizedString;
  combination?: Record<string, string>;
  colorHex?: string | null;
  finish?: string | null;
  size?: string | null;
  /** Absolute selling price in AMD major units; converted to a delta off the base price. */
  price?: number;
  /** Per-variant purchase cost in AMD major units; null clears it. */
  cost?: number | null;
  isActive?: boolean;
  order?: number;
  /**
   * Variant-specific typed overrides (§3). Only the codes actually sent are touched
   * server-side, and an explicit empty value removes that override so the parent's
   * inherited value shows again — the product editor's patch semantics, not a replace.
   */
  attributes?: ProductAttributes;
};

export type PromoRule = {
  id: string;
  targetType: 'category' | 'brand';
  targetId: string;
  discount: ProductDiscount;
  version?: number;
  createdAt: string;
  updatedAt: string;
};

export type PromoRulePayload = Omit<
  PromoRule,
  'id' | 'createdAt' | 'updatedAt' | 'version'
> & {
  expectedVersion?: number;
};

export type ProductAvailabilityType =
  | 'in_stock'
  | 'on_order'
  | 'out_of_stock'
  | 'discontinued';

/** Inclusive working-day range, e.g. { min: 2, max: 4 }. */
export type DayRange = {
  min: number;
  max: number;
};

/** Delivery-speed filter bucket used by catalog, category and search pages. */
export type DeliverySpeedFilter =
  | 'today'
  | 'tomorrow'
  | 'upto3'
  | 'upto7'
  | 'any';

/**
 * Global delivery configuration. All day ranges are working-day counts inside
 * the store timezone; holidays are `YYYY-MM-DD` keys in that same timezone.
 */
export type DeliverySettings = {
  timezone: string; // e.g. 'Asia/Yerevan'
  cutoffTime: string; // 'HH:mm' — orders after this count from the next working day
  workingDays: number[]; // 0=Sun .. 6=Sat
  holidays: string[]; // 'YYYY-MM-DD' in store timezone
  handlingDaysInStock: DayRange;
  defaultSupplierLeadTime: DayRange;
  pickupReadyDays: DayRange;
  allowOnOrderPurchases: boolean;
  splitShipments: boolean;
};

export type DeliveryMode =
  | 'in_stock'
  | 'on_order'
  | 'out_of_stock'
  | 'pickup'
  | 'discontinued';

export type DeliveryBucket = 'today' | 'tomorrow' | 'upto3' | 'upto7' | 'later';

/** Structural input accepted by the single delivery calculation. */
export type DeliveryProductInput = {
  stock: number;
  availabilityType?: ProductAvailabilityType;
  leadTimeDays?: DayRange;
  handlingDays?: number;
  pickupReady?: boolean;
};

/** Result of the single delivery calculation (see lib/delivery.ts). */
export type DeliveryEstimate = {
  minDate: string; // 'YYYY-MM-DD' in store timezone
  maxDate: string; // 'YYYY-MM-DD' in store timezone
  minDays: number; // calendar-day offset from `now` (0 = today)
  maxDays: number;
  mode: DeliveryMode;
  methodId: ShippingMethod;
  available: boolean;
  cutoffPassed: boolean;
  labelKey: string;
  labelParams: Record<string, string | number>;
};

export type ProductAttributeValue = string | number | boolean | null | string[] | { value?: number | string | null; text?: string | null; unit?: string | null };
export type ProductAttributes = Record<string, ProductAttributeValue>;
export type ProductAttributeType = 'text' | 'integer' | 'decimal' | 'boolean' | 'select' | 'multi_select' | 'measurement';
export type CategoryProductAttribute = {
  id: string;
  code: string;
  label: LocalizedString;
  type: ProductAttributeType;
  unit: string | null;
  isRequired: boolean;
  order: number;
  options?: { id: string; value: string; label: LocalizedString; colorHex?: string | null; order: number }[];
};

export type AttributeDefinitionPayload = {
  code: string;
  type: ProductAttributeType;
  label: LocalizedString;
  unit?: string | null;
  isFilterable?: boolean;
  isComparable?: boolean;
  order?: number;
};

export type AttributeOptionPayload = {
  value: string;
  label: LocalizedString;
  colorHex?: string | null;
  order?: number;
};

export type Product = {
  id: string;
  slug: string;
  name: LocalizedString;
  description: LocalizedString;
  cost: number; // internal cost price (AMD) — admin only, NEVER exposed to public API responses
  price: number; // final price (AMD) — computed from originalPrice + discount (or cost + markup), what customers pay
  markupPercent: number; // e.g. 80 means +80% over cost
  originalPrice?: number; // price before discount
  discount?: ProductDiscount;
  /** Run D: absolute wholesale unit price (AMD) for a `wholesale`-tagged customer.
   *  When set and valid, it beats both the group percent and the volume ladder.
   *  Flows to PublicProduct (derivable from the already-public percent anyway). */
  wholesalePrice?: number;
  /** Run D: absolute VIP unit price (AMD) for a `vip`-tagged customer. */
  vipPrice?: number;
  categoryId: string;
  brandId: string;
  images: string[]; // URLs or base64 data URLs
  specs: ProductSpec[];
  attributes?: ProductAttributes;
  variants?: ProductVariant[];
  /** The main product as its own default selectable option (BUG-022). */
  defaultVariant?: DefaultVariant | null;
  stock: number;
  lowStockThreshold?: number;
  sku: string;
  barcode?: string;
  archivedAt?: string;
  internalCode: string; // permanent `LX-…` code derived from the id server-side — admin only, NEVER exposed publicly
  active: boolean;
  seo?: ProductSeo;
  availabilityType?: ProductAvailabilityType;
  /** Supplier lead time used when the item is on order. */
  leadTimeDays?: DayRange;
  /** Overrides the global in-stock handling time for this product. */
  handlingDays?: number;
  pickupReady?: boolean;
  ratingAvg?: number;
  reviewCount?: number;
  version?: number;
  createdAt: string;
};

export type PublicProduct = Omit<
  Product,
  'cost' | 'markupPercent' | 'internalCode'
> & {
  activePromoSource?: 'product' | 'category' | 'brand';
  /** Stable storefront identity; parent id remains available as `id`. */
  catalogKey?: string;
  parentProductId?: string;
  variantId?: string | null;
  sellableType?: 'product' | 'variant';
  sellableId?: string;
  /** Resolved pricing produced by the pricing engine (single source of truth). */
  pricing?: PricingSummary;
  originalPrice?: number;
  discountPercent?: number;
  discountStatus?: DiscountStatus | null;
};

export type AdminProduct = Product & {
  margin: number;
  marginPercent: number;
  discountStatus?: DiscountStatus | null;
  discountPercent?: number;
  activePromoSource?: 'product' | 'category' | 'brand';
  /** Resolved pricing produced by the pricing engine (single source of truth). */
  pricing?: PricingSummary;
};

/**
 * One row of the searchable parent picker (§2). Projected from the admin
 * directory answer, which is the same authority the list and the editor use —
 * no second read model exists for "can this product host a family".
 */
export type ParentCandidate = {
  id: string;
  slug: string;
  name: LocalizedString;
  sku: string;
  barcode?: string;
  /** `LX-…` record code the operator reads and can paste back into the search. */
  internalCode: string;
  brandName?: string;
  image?: string;
  price: number;
  /** How many sellable configurations the family already holds. */
  variantCount: number;
  archived: boolean;
};

/** One side of a conversion preview, exactly as the server gated it (§5). */
export type ConversionSide = {
  id: string;
  sku: string;
  internalCode: string;
  barcode: string | null;
  name: LocalizedString;
  slug: string;
  status: string;
  priceMinor: number;
  variantCount: number;
  categoryId: string | null;
  brandName: string | null;
  images: string[];
  /** Absent when the actor lacks `products.costPrice` — never a zeroed cost. */
  costMinor?: number | null;
};

/** What the conversion will move, re-point or preserve, counted before any write. */
export type ConversionDependencies = {
  stock: { onHand: number; reserved: number; available: number };
  activeReservations: number;
  openOrders: number;
  ownVariants: number;
  alreadyConverted: boolean;
  images: number;
  attributes: number;
  repointed: { cartItems: number; wishlistItems: number; priceTargets: number };
  preserved: {
    orderItems: number;
    purchaseOrderItems: number;
    movements: number;
    adjustments: number;
    priceHistory: number;
    reviews: number;
  };
};

/** `POST /admin/catalog/products/{id}/convert-to-variant/preview`. */
export type ConversionPreview = {
  source: ConversionSide;
  parent: ConversionSide | null;
  planned: {
    sku: string;
    barcode: string | null;
    label: { hy: string; ru: string };
    internalCode: string | null;
    previousInternalCode: string;
    priceMinor: number;
    priceDeltaMinor: number | null;
    categoryId: string | null;
    categoryChanges: boolean;
    isActive: boolean;
  };
  dependencies: ConversionDependencies;
  blockers: Array<{ code: string; message: string }>;
  canConvert: boolean;
};

/** `POST /admin/catalog/products/{id}/convert-to-variant`. */
export type ConversionResult = {
  variant: ProductVariant;
  parentProductId: string;
  convertedProductId: string;
};

/**
 * Recommendation rails. `basis` makes the evidence explicit: the UI must never
 * label a related-products fallback as order-derived.
 */
export type CoPurchaseResult = {
  products: PublicProduct[];
  /**
   * How the list was assembled. `orders` means each product was actually bought
   * alongside this one; `category` means it is a related-products fallback and
   * must never be labelled as a co-purchase.
   */
  basis: 'orders' | 'category';
  /** Strongest co-purchase count behind the list; 0 on the fallback path. */
  signalOrders: number;
};

export type BestSellerResult = {
  products: PublicProduct[];
  /** `orders` only when a verified sales history backs the ranking. */
  basis: 'orders' | 'none';
  /** Units behind the returned list; 0 when there is no history. */
  unitsSold: number;
};

export type Category = {
  id: string;
  slug: string;
  name: LocalizedString;
  description?: LocalizedString;
  parentId: string | null;
  image?: string;
  order?: number;
  version?: number;
  // Admin directory extras (BUG-001): visibility + archive state so unpublished
  // and soft-deleted nodes that reserve a slug are discoverable and restorable.
  isActive?: boolean;
  isPublished?: boolean;
  isTrashed?: boolean;
  deletedAt?: string | null;
  productCount?: number;
};

export type Brand = {
  id: string;
  slug: string;
  name: string;
  logo?: string;
  version?: number;
  country?: string;
  website?: string;
  // Admin directory extras (BUG-001), mirroring Category.
  isActive?: boolean;
  isPublished?: boolean;
  isTrashed?: boolean;
  deletedAt?: string | null;
  productCount?: number;
};

/**
 * Explicit catalog lifecycle verbs (BUG-002) shared by brands and categories. Each
 * maps 1:1 to a backend endpoint; archive and restore are deliberately separate and
 * restore never republishes. Permanent deletion is a distinct `purge` call, not an
 * action in this list, so the destructive path stays unambiguous in the UI.
 */
export type CatalogLifecycleAction =
  | 'activate'
  | 'deactivate'
  | 'publish'
  | 'unpublish'
  | 'archive';

export type OrderItem = {
  productId: string;
  variantId?: string;
  variantLabel?: LocalizedString;
  /**
   * SKU frozen on the order line at placement. The invoice and order detail show
   * this, never the current catalog code, so historical lines stay immutable.
   * Demo-mode lines have none.
   */
  sku?: string | null;
  /** Image frozen on the order line at placement. */
  image?: string | null;
  name: LocalizedString;
  price: number;
  qty: number;
  /**
   * Cost price frozen at placement. Never shown to the storefront. Older orders
   * may not have it; the finance engine then falls back to the current product
   * cost and flags the figure as estimated.
   */
  cost?: number;
};

export type OrderStatus =
  | 'new'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export type PaymentStatus = 'unpaid' | 'paid' | 'refunded';

export type ShippingMethod =
  | 'yerevan_courier'
  | 'regions_courier'
  | 'pickup'
  | 'courier';

export type PaymentMethod =
  | 'cash_on_delivery'
  | 'card_on_delivery'
  | 'bank_transfer'
  | 'idram'
  | 'telcell'
  | 'arca_online';

export type OrderStatusHistoryEntry = {
  status: OrderStatus;
  changedAt: string;
  changedBy?: string;
  changedByRole?: UserRole | 'system' | 'customer';
  note?: string;
  /** 'delivery' entries record promised-date changes instead of status moves. */
  kind?: 'status' | 'delivery';
};

export type Order = {
  id: string; // ORD-XXXXX
  userId?: string;
  customerId?: string;
  source?: OrderSource;
  createdByStaffId?: string;
  internalNote?: string;
  preparing?: boolean;
  deliveryAssignment?: { carrier: string; tracking: string };
  adjustmentLedger?: boolean;
  visitorId?: string;
  items: OrderItem[];
  customer: {
    name: string;
    phone: string;
    email?: string;
  };
  shipping: {
    region: string;
    city: string;
    street?: string;
    building?: string;
    apartment?: string;
    address: string;
    notes?: string;
    method: ShippingMethod;
    cost: number;
    eta?: LocalizedString;
  };
  payment: PaymentMethod;
  paymentStatus: PaymentStatus;
  subtotal: number;
  discount: number;
  total: number;
  vatAmount?: number;
  vatRate?: number;
  couponCode?: string;
  couponRejected?: boolean;
  status: OrderStatus;
  statusHistory: OrderStatusHistoryEntry[];
  /** Delivery promise snapshot taken at placement — never rewritten later. */
  promisedMinDate?: string;
  promisedMaxDate?: string;
  promisedMode?: DeliveryMode;
  promisedMethod?: ShippingMethod;
  // The label is never stored: it is derived from the date keys on render so it
  // follows the active language and later i18n edits.
  promisedAdjustedAt?: string;
  promisedAdjustmentReason?: string;
  createdAt: string;
  note?: string;
  version?: number;
  idempotencyKey?: string;
  /**
   * Finance snapshot frozen at placement (cost of goods, the shipping we paid,
   * fees, packaging, ad cost, tax treatment). Later price or settings changes
   * must never rewrite an old order.
   */
  finance?: OrderFinanceSnapshot;
};

export type UserRole = 'customer' | 'manager' | 'admin';

export type User = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  blocked?: boolean;
  adminNote?: string;
  createdAt: string;
  /** Every role assignment; `role` is the effective (highest-ranked) one. */
  roles?: UserRole[];
  /** Server truth for the verification badge; absent in the demo store. */
  emailVerified?: boolean;
  lastLoginAt?: string | null;
  passwordHash?: string;
  passwordSalt?: string;
};

export type StoredUser = Omit<User, 'passwordHash' | 'passwordSalt'> & {
  passwordHash: string;
  passwordSalt: string;
};

export type Session = {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
};

export type Address = {
  id: string;
  userId: string;
  label: string;
  recipientName: string;
  phone: string;
  region: string;
  city: string;
  street?: string;
  building?: string;
  apartment?: string;
  address: string;
  isDefault: boolean;
  createdAt: string;
};

export type AddressPayload = {
  label: string;
  recipientName: string;
  phone: string;
  region: string;
  city: string;
  street?: string;
  building?: string;
  apartment?: string;
  address: string;
  isDefault: boolean;
};

export type UpdateProfilePayload = {
  name: string;
  phone: string;
};

export type CouponType = 'percent' | 'fixed';

export type Coupon = {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  active: boolean;
  startsAt?: string;
  expiresAt?: string;
  minSubtotal?: number;
  usageLimit?: number;
  perUserLimit?: number;
  usedCount?: number;
  version?: number;
};

export type ShippingMethodConfig = {
  id: 'yerevan_courier' | 'regions_courier' | 'pickup';
  enabled: boolean;
  cost: number;
  freeAbove?: number;
  eta: LocalizedString;
  /** Transit working days after the parcel leaves the warehouse. */
  transitDays?: DayRange;
  /** Per-region transit override, keyed by `StoreSettingsRegion.id`. */
  regionTransitDays?: Record<string, DayRange>;
};

export type StoreSettingsRegion = {
  id: string;
  name: LocalizedString;
  shippingCost: number;
  /** Explicit 0 disables free shipping; missing only on legacy documents. */
  freeAbove?: number;
  enabled?: boolean;
  methodId?: 'yerevan_courier' | 'regions_courier';
  transitDays?: DayRange;
  /** Generated from transitDays, never hand-edited. */
  description?: LocalizedString;
  /** Frozen inherited differences for legacy cross-method selections. */
  legacyTariffs?: Record<string, { shippingCost: number; freeAbove: number }>;
};

export type MessengerChannelId = 'telegram' | 'viber' | 'whatsapp';

export type BusinessHoursConfig = {
  start: string; // HH:mm e.g. '09:00'
  end: string; // HH:mm e.g. '19:00'
  workDays: number[]; // 0=Sun..6=Sat e.g. [1,2,3,4,5,6]
  timezone: string; // e.g. 'Asia/Yerevan'
};

export type CommunicationChannelSettings = {
  telegram: {
    enabled: boolean;
    username: string;
  };
  viber: {
    enabled: boolean;
    number: string;
  };
  whatsapp: {
    enabled: boolean;
    number: string;
  };
  defaultGreeting: LocalizedString;
  businessHours?: BusinessHoursConfig;
};

/** Run D: one step of the global quantity-based volume-tier ladder. A line whose
 *  aggregate quantity reaches `minQty` gets `percent` off, combined as
 *  max(groupPercent, percent) and only for wholesale/vip-tagged customers. */
export type VolumeTier = {
  minQty: number;
  percent: number;
};

export type StoreSettings = {
  storeName: LocalizedString;
  tagline: LocalizedString;
  contactPhone: string;
  contactEmail: string;
  address: LocalizedString;
  workingHours: LocalizedString;
  regions: StoreSettingsRegion[];
  shippingMethods?: ShippingMethodConfig[];
  pickupEnabled?: boolean;
  enabledPaymentMethods?: PaymentMethod[];
  freeShippingThreshold?: number;
  defaultLowStockThreshold?: number;
  vatRate?: number;
  socialLinks: {
    instagram?: string;
    facebook?: string;
    telegram?: string;
  };
  communication?: CommunicationChannelSettings;
  /** Run C: percentage discount applied to logged-in customers whose linked
   *  CustomerRecord has group='wholesale'. Undefined or 0 disables the tier. */
  wholesaleDiscountPercent?: number;
  /** Run C: percentage discount applied to logged-in customers whose linked
   *  CustomerRecord has group='vip'. Undefined or 0 disables the tier. */
  vipDiscountPercent?: number;
  /** Run D: global quantity-based volume-tier ladder applied to wholesale/vip
   *  lines (highest qualifying minQty wins, combined as max(groupPercent, tier)). */
  volumeTiers?: VolumeTier[];
  /** Run D: minimum order subtotal (AMD) enforced on customer checkout for
   *  wholesale/vip customers. Undefined or 0 disables. Manual staff orders warn only. */
  wholesaleMinOrderValue?: number;
  delivery?: DeliverySettings;
  /** Cost & profitability inputs entered by the owner (admin-only). */
  finance?: FinanceSettings;
  /**
   * Phase 05 §10: per-method availability as the server sees it, so the payment
   * screen can report what is genuinely operational instead of guessing.
   * `online` marks methods that need a provider, `configured` whether that
   * provider exists and is configured. Never credential material.
   */
  paymentAvailability?: Partial<Record<PaymentMethod, PaymentAvailability>>;
  updatedAt: string;
  version?: number;
};

export type PaymentAvailability = {
  /** The method is in the settings list the storefront offers. */
  offered: boolean;
  /** The method needs a server-side provider to be usable. */
  online: boolean;
  /** Its provider is registered and configured (true for offline methods). */
  configured: boolean;
};

export type PublicStoreSettings = Omit<StoreSettings, 'finance'>;

/**
 * Phase 05 §8 — a settings save may carry only the keys one workspace tab owns.
 * `StoreSettingsService::updateStore` merges the payload over the stored
 * document (`array_merge($previous, $next)`), so an omitted key keeps its
 * persisted value and one tab can never blank out another tab's data.
 * `version` is converted into the server's `expectedVersion` by the transport.
 */
export type StoreSettingsPatch = Partial<Omit<StoreSettings, 'updatedAt'>>;

export type WishlistEntry = {
  id: string; // `${ownerKey}:${productId}`
  ownerKey: string;
  userId?: string;
  productId: string;
  createdAt: string;
};

export type ProductReviewStatus = 'pending' | 'approved' | 'hidden';

export type ProductReview = {
  id: string;
  productId: string;
  userId: string;
  userName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  title?: string;
  comment: string;
  verifiedPurchase: boolean;
  status: ProductReviewStatus;
  createdAt: string;
};

export type CreateReviewPayload = {
  productId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  title?: string;
  comment: string;
};

export type StockMovementReason =
  | 'order'
  | 'cancel_restore'
  | 'return_restore'
  | 'restock'
  | 'deduction'
  | 'damage'
  | 'correction';

/** The inventory commit shape accepted by the inventory transport (Phase 02). */
export type InventoryChange = {
  kind: 'adjust';
  delta: number;
  reason: 'restock' | 'deduction' | 'damage' | 'correction';
  note: string;
  variantId?: string;
};

export type StockMovement = {
  id: string;
  productId: string;
  sku: string;
  productName: LocalizedString;
  delta: number;
  previousStock: number;
  nextStock: number;
  reason: StockMovementReason;
  refOrderId?: string;
  refReturnId?: string;
  operationId?: string;
  actorId?: string;
  actorName?: string;
  note?: string;
  variantId?: string;
  createdAt: string;
};

export type OperationInput = { operationId: string; expectedVersion?: number };
export type OperationResult<T> = { value: T; replayed: boolean; productIds: string[] };

export type CustomerGroup = 'new' | 'returning' | 'wholesale' | 'vip';
export type CustomerRecord = {
  id: string;
  userId?: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
  group?: CustomerGroup;
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type ReturnCondition = 'sellable' | 'damaged' | 'unknown';
export type ReturnRecord = {
  id: string;
  orderId: string;
  status: 'requested' | 'approved' | 'rejected' | 'received';
  lines: { lineIndex: number; quantity: number; condition: ReturnCondition; restock: boolean }[];
  reason: string;
  notes: string;
  replacementOrderId?: string;
  refundStatus: 'pending' | 'recorded' | 'not_required';
  refundAmount?: number;
  shippingRefund?: number;
  refundReference?: string;
  actorId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  history: { action: string; actorId: string; createdAt: string; note?: string }[];
};
export type FinancialAdjustment = {
  id: string;
  orderId: string;
  returnId?: string;
  kind: 'refund_approved' | 'refund_recorded' | 'stock_recovery' | 'reversal';
  amount: number;
  lineIndex?: number;
  quantity?: number;
  costEstimated?: boolean;
  reversesId?: string;
  reason: string;
  reference?: string;
  actorId: string;
  operationId: string;
  createdAt: string;
};
export type OrderSource = 'website' | 'telephone' | 'whatsapp' | 'viber' | 'telegram' | 'instagram' | 'facebook' | 'in_store' | 'other';

export type BackInStockSubscription = {
  id: string;
  productId: string;
  sku: string;
  productName: LocalizedString;
  email: string;
  phone?: string;
  userId?: string;
  locale?: Locale;
  visitorId?: string;
  notified: boolean;
  fulfilledAt?: string;
  createdAt: string;
};

export type CallbackRequest = {
  id: string;
  name: string;
  phone: string;
  topic?: string;
  message?: string;
  status: 'pending' | 'handled';
  handledBy?: string;
  handledAt?: string;
  createdAt: string;
};

export type NewsletterSubscription = {
  email: string;
  locale: Locale;
  subscribedAt: string;
};

export type AuditLogEntry = {
  id: string;
  actorId: string;
  actorName: string;
  // Optional: backend audit rows store no role snapshot and the server
  // projection never invents one (§6); the demo store always sets it.
  actorRole?: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  before?: unknown;
  after?: unknown;
  createdAt: string;
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type ProductSort =
  | 'new'
  | 'featured'
  | 'price_asc'
  | 'price_desc'
  | 'name'
  | 'relevance'
  | 'delivery_asc';

export type AdminProductSort =
  | ProductSort
  | 'name_desc'
  | 'stock_asc'
  | 'stock_desc'
  | 'internalCode_asc'
  | 'internalCode_desc'
  | 'createdAt_asc'
  | 'createdAt_desc';

export type GetProductsParams = {
  page?: number;
  pageSize?: number;
  q?: string;
  categoryId?: string;
  categoryIds?: string[];
  brandId?: string;
  brandIds?: string[];
  /** Exact-id narrowing (admin directory, audit F32): fetch only these rows. */
  ids?: string[];
  /** Parent-candidate mode (§2): only records that may host a variant family. */
  forParent?: boolean;
  /** Exclude one product from a parent search (self-reference guard, §2). */
  excludeProductId?: string;
  specKeys?: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  discounted?: boolean;
  /** Expand active variants before pagination (storefront lists only). */
  expanded?: boolean;
  stock?: 'low' | 'out';
  incomingOnly?: boolean;
  status?: 'all' | 'active' | 'inactive';
  archived?: boolean;
  health?: 'missingPhotos' | 'missingPrices' | 'profitWarnings';
  sort?: AdminProductSort;
  activeOnly?: boolean;
  /** Delivery-speed filter (inclusive: `tomorrow` also matches same-day). */
  deliverySpeed?: DeliverySpeedFilter;
  /** Region used for the delivery calculation (defaults to Yerevan). */
  deliveryRegion?: string;
  pickupToday?: boolean;
  freeShipping?: boolean;
  onOrder?: boolean;
};

export type AdminDiscountsParams = {
  page?: number;
  pageSize?: number;
  q?: string;
  active?: boolean;
  status?: DiscountStatus | 'all';
  type?: 'percent' | 'fixed' | 'all';
  expiringSoon?: boolean;
};

export type CreateOrderPayload = {
  userId?: string;
  visitorId?: string;
  items: { productId: string; variantId?: string; qty: number }[];
  customer: {
    name: string;
    phone: string;
    email?: string;
  };
  shipping: {
    region: string;
    city: string;
    street?: string;
    building?: string;
    apartment?: string;
    address: string;
    notes?: string;
    method: ShippingMethod;
  };
  payment: PaymentMethod;
  couponCode?: string;
  note?: string;
  idempotencyKey?: string;
};

export type RegisterPayload = {
  name: string;
  email: string;
  phone: string;
  password: string;
};

export type ProductPayload = Omit<
  Product,
  'id' | 'createdAt' | 'price' | 'cost' | 'markupPercent' | 'internalCode' | 'version' | 'availabilityType' | 'leadTimeDays' | 'handlingDays' | 'pickupReady'
> & {
  cost?: number;
  markupPercent?: number;
  price?: number;
  originalPrice?: number;
  variants?: ProductVariant[];
  lowStockThreshold?: number;
  expectedVersion?: number;
  /** Commercial availability settings; null clears the stored value. */
  availabilityType?: ProductAvailabilityType | null;
  leadTimeDays?: DayRange | null;
  handlingDays?: number | null;
  pickupReady?: boolean | null;
};

export type ProductBulkPatch = {
  categoryId?: string;
  brandId?: string;
  active?: boolean;
  archived?: boolean;
  /**
   * No `discount`: a product discount is a promotion (Backend V5 §12), not a product
   * column, so it is written through the promotion engine. Leaving it here let the
   * directory stage a discount that validation silently dropped (BUG-017).
   */
  stock?: number;
  price?: number;
  markupPercent?: number;
  availabilityType?: ProductAvailabilityType | null;
  leadTimeDays?: DayRange | null;
  handlingDays?: number | null;
  pickupReady?: boolean;
};

export type ProductOperation =
  | { kind: 'update'; patch: ProductBulkPatch }
  | { kind: 'duplicate' }
  | { kind: 'delete' };

export type ProductOperationRequest = {
  operationId: string;
  ids: string[];
  operation: ProductOperation;
  expectedVersions?: Record<string, number>;
};

export type ProductOperationResult = {
  id: string;
  before?: AdminProduct;
  after?: AdminProduct;
  errorCode?: string;
  replayed?: boolean;
};

export type CategoryPayload = Omit<Category, 'id' | 'version'> & {
  expectedVersion?: number;
};
export type BrandPayload = Omit<Brand, 'id' | 'version'> & {
  expectedVersion?: number;
};
export type CouponPayload = Omit<Coupon, 'id' | 'version'> & {
  expectedVersion?: number;
};

export type AdminOrdersParams = {
  status?: OrderStatus;
  payment?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  q?: string;
  from?: string;
  to?: string;
  sort?: 'createdAt_desc' | 'createdAt_asc' | 'total_desc' | 'total_asc';
  page?: number;
  pageSize?: number;
  /** Only orders whose promised window has already passed and is unresolved. */
  lateOnly?: boolean;
  /** Only orders at risk (promise ends within the next 2 days). */
  atRiskOnly?: boolean;
};

export type AdminUsersParams = {
  q?: string;
  role?: UserRole;
  status?: 'all' | 'active' | 'blocked';
  page?: number;
  pageSize?: number;
};

export type AdminStatsPeriod =
  | 'today'
  | 7
  | 30
  | 90
  | { from: string; to: string };

export type AdminStats = {
  periodDays: AdminStatsPeriod;
  revenue30d: number;
  revenue30dPrev: number;
  orders30d: number;
  orders30dPrev: number;
  aov: number;
  aovPrev: number;
  /** Optional (§6): no backend counterpart — the demo derives it from the local
   *  order store; the server composition omits it and the dashboard hides it. */
  conversionProxy?: {
    paidOrdersRate: number;
    repeatCustomersRate: number;
    fulfillmentRate: number;
  };
  products: {
    total: number;
    active: number;
    inactive: number;
    lowStock: number;
  };
  users: {
    total: number;
    /** Optional (§6): the users projection exposes no creation window; only the
     *  demo store can compute it. */
    newThisMonth?: number;
  };
  /** Optional (§6): review / callback / outbox / chat queues have no backend
   *  endpoint yet; the server composition omits them. */
  pendingReviews?: number;
  pendingCallbacks?: number;
  /** Orders whose promised delivery date is in the past but still open.
   *  Optional (§6): sourced from the demo store only. */
  ordersAtRisk?: number;
  unreadChats?: number;
  queuedOutbox?: number;
  failedOutbox?: number;
  /**
   * Gross margin over the window. Optional (§6/§8): the server reports it only
   * when every fulfilled line carries a cost snapshot — unknown is never 0.
   */
  avgMarginPercent?: number;
  chart: { date: string; revenue: number; orders: number }[];
  topProducts: {
    /** Optional: sales-report rows are keyed on the frozen SKU, not a catalog id. */
    productId?: string;
    name: LocalizedString;
    sku: string;
    unitsSold: number;
    revenue: number;
  }[];
  topCategories: {
    categoryId: string;
    name: LocalizedString;
    unitsSold: number;
    revenue: number;
  }[];
  recentPendingOrders: Order[];
  recentAuditLogs: AuditLogEntry[];
  lowStockProducts: AdminProduct[];
};

// ---------------- FINANCE & PROFITABILITY ----------------

/** How revenue is taxed. Chosen by the owner in Finance settings. */
export type FinanceTaxMode = 'vat' | 'turnover' | 'none';

export type FinanceFixedCost = {
  id: string;
  name: LocalizedString;
  /** Monthly amount in AMD. */
  amount: number;
};

/**
 * Owner-entered cost inputs. Every finance figure is derived from these values
 * plus real orders — nothing is invented. Management estimates only; they are
 * not accounting or tax documents.
 */
export type FinanceSettings = {
  taxMode: FinanceTaxMode;
  /** Used when `taxMode === 'vat'`. */
  vatRate: number;
  /** Used when `taxMode === 'turnover'`. */
  turnoverTaxRate: number;
  /** What delivery costs us per method (not what the customer pays). */
  shippingCostToUs: Record<ShippingMethod, number>;
  packagingCostPerOrder: number;
  /** Processor / cash handling fee per payment method, in percent. */
  paymentFeePercent: Record<PaymentMethod, number>;
  /** Ad cost is either a fixed amount per order or a monthly budget. */
  acquisitionCostMode: 'per_order' | 'monthly';
  acquisitionCostPerOrder: number;
  monthlyAdSpend: number;
  fixedMonthlyCosts: FinanceFixedCost[];
  /** Net margin the owner wants to reach, in percent. */
  targetMarginPercent: number;
  /** Below this net margin a product/order is flagged "low". */
  minProductMarginPercent: number;
  /** Expected returns / write-offs as percent of net revenue. */
  returnsAllowancePercent: number;
  updatedAt?: string;
};

/** Frozen per-order finance snapshot. Never recomputed from current settings. */
export type OrderFinanceSnapshot = {
  goodsCost: number;
  shippingCostToUs: number;
  packagingCost: number;
  paymentFeeRate: number;
  paymentFee: number;
  adCost: number;
  taxMode: FinanceTaxMode;
  vatRate: number;
  turnoverTaxRate: number;
  netRevenue: number;
  taxAmount: number;
  returnsProvision: number;
  contribution: number;
  /** True when at least one line had no cost snapshot and cost was estimated. */
  costEstimated?: boolean;
  /** Run C: customer group whose tier was applied at commit time. Omitted when no tier. */
  wholesaleGroup?: 'wholesale' | 'vip';
  /** Run C: integer percentage that produced the tier-adjusted prices. */
  wholesaleDiscountPercent?: number;
  /** Run D: how the tier prices were derived at commit time. A hint only - the
   *  frozen per-line Order.items[i].price remains the authoritative record. */
  wholesalePricingMode?: 'percent' | 'volume' | 'override' | 'mixed';
  capturedAt: string;
};

export type FinancePeriodRange = {
  fromMs: number;
  toMs: number;
  days: number;
  prevFromMs: number;
  prevToMs: number;
};

export type FinanceOrderStatus = 'loss' | 'low' | 'healthy';

export type FinanceOrderRow = {
  id: string;
  createdAt: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  revenue: number;
  netRevenue: number;
  taxAmount: number;
  cogs: number;
  shippingCharged: number;
  shippingCost: number;
  paymentFee: number;
  packagingCost: number;
  adCost: number;
  returnsProvision: number;
  contribution: number;
  allocatedFixed: number;
  netProfit: number;
  netMarginPercent: number;
  contributionPercent: number;
  profitStatus: FinanceOrderStatus;
  costEstimated: boolean;
};

export type FinanceKpis = {
  grossRevenue: number;
  netRevenue: number;
  taxAmount: number;
  vatAmount: number;
  turnoverTax: number;
  cogs: number;
  grossMargin: number;
  grossMarginPercent: number;
  shippingRevenue: number;
  shippingCost: number;
  paymentFees: number;
  packagingCost: number;
  adCost: number;
  returnsProvision: number;
  contribution: number;
  contributionMarginPercent: number;
  fixedCosts: number;
  netProfit: number;
  netMarginPercent: number;
  orders: number;
  aov: number;
  costPerOrder: number;
  refunds: number;
  refundedOrders: number;
  cancelledOrders: number;
  cancellationRate: number;
  avgContributionPerOrder: number;
  breakEvenOrders: number;
  avgNetProfitPerOrder: number;
  runRateRevenue: number;
  runRateNetProfit: number;
  periodDays: number;
  fixedCostsMonthly: number;
  units: number;
};

export type FinanceDimensionKind =
  | 'product'
  | 'category'
  | 'brand'
  | 'priceBand'
  | 'shippingMethod'
  | 'region'
  | 'coupon'
  | 'channel';

export type FinanceDimensionRow = {
  key: string;
  productId?: string;
  labelHy: string;
  labelRu: string;
  orders: number;
  units: number;
  revenue: number;
  netRevenue: number;
  cogs: number;
  shippingCost: number;
  paymentFee: number;
  adCost: number;
  contribution: number;
  grossMarginPercent: number;
  contributionPercent: number;
  status: FinanceOrderStatus;
  shippingExceedsGross?: boolean;
};

export type FinancePriceBandKey =
  | 'lt1k'
  | '1to5k'
  | '5to10k'
  | '10to20k'
  | '20to50k'
  | 'gt50k';

export type FinanceDailyPoint = {
  date: string;
  revenue: number;
  netRevenue: number;
  contribution: number;
  orders: number;
};

export type FinanceMonthlyPnlRow = {
  month: string;
  revenue: number;
  netRevenue: number;
  cogs: number;
  grossMargin: number;
  shippingCost: number;
  paymentFees: number;
  packagingCost: number;
  adCost: number;
  returnsProvision: number;
  contribution: number;
  fixedCosts: number;
  netProfit: number;
  orders: number;
};

export type FinanceVatSummary = {
  taxMode: FinanceTaxMode;
  vatRate: number;
  turnoverTaxRate: number;
  outputVat: number;
  inputVatEstimate: number;
  turnoverTax: number;
  netVat: number;
};

export type FinanceInventoryRow = {
  productId: string;
  name: LocalizedString;
  sku: string;
  stock: number;
  cost: number;
  price: number;
  valueAtCost: number;
  valueAtRetail: number;
  lastSoldAt?: string;
  daysSinceLastSale: number | null;
};

export type FinanceInventorySummary = {
  units: number;
  valueAtCost: number;
  valueAtRetail: number;
  potentialMargin: number;
  deadStock60: FinanceInventoryRow[];
  deadStock90: FinanceInventoryRow[];
};

export type FinanceSupplierRow = {
  productId: string;
  name: LocalizedString;
  sku: string;
  stock: number;
  targetStock: number;
  suggestedQty: number;
  unitCost: number;
  estimatedCost: number;
};

export type FinanceCashView = {
  moneyIn: number;
  moneyOut: number;
  netCash: number;
  note: 'estimate';
};

export type FinanceSimulatorInput = {
  scope: 'all' | 'category' | 'band';
  categoryId?: string;
  band?: FinancePriceBandKey;
  markupDeltaPercent: number;
};

export type FinanceSimulatorResult = {
  affectedLines: number;
  affectedProducts: number;
  currentRevenue: number;
  projectedRevenue: number;
  revenueDelta: number;
  currentContribution: number;
  projectedContribution: number;
  contributionDelta: number;
  currentBreakEvenOrders: number;
  projectedBreakEvenOrders: number;
  currentNetMarginPercent: number;
  projectedNetMarginPercent: number;
};

export type FinanceFreeShippingPoint = {
  threshold: number;
  affectedOrders: number;
  affectedShare: number;
  lostShippingRevenue: number;
  projectedContribution: number;
  breakEvenExtraOrders: number;
  requiredUpliftPercent: number;
};

export type FinanceFreeShippingRecommendation = {
  currentThreshold: number;
  recommendedThreshold: number;
  curve: FinanceFreeShippingPoint[];
};

export type FinanceBundleSuggestion = {
  productId: string;
  name: LocalizedString;
  price: number;
  units: number;
  pairedProductId?: string;
  pairedName?: LocalizedString;
  pairCount: number;
  suggestedTier: 2 | 3;
  suggestedDiscountPercent: number;
  projectedAovLift: number;
};

export type FinancePriceWarning = {
  level: 'loss' | 'low' | 'ok';
  price: number;
  cost: number;
  grossProfit: number;
  typicalShipping: number;
  typicalFee: number;
  packaging: number;
  netContribution: number;
  netMarginPercent: number;
};

export type FinanceAlertRow = {
  key: string;
  labelHy: string;
  labelRu: string;
  value: number;
  secondary?: number;
  productId?: string;
  orderId?: string;
};

export type FinanceReport = {
  period: AdminStatsPeriod;
  range: FinancePeriodRange;
  current: FinanceKpis;
  previous: FinanceKpis;
  orders: FinanceOrderRow[];
  chart: FinanceDailyPoint[];
  dimensions: Record<FinanceDimensionKind, FinanceDimensionRow[]>;
  alerts: {
    lossOrders: FinanceAlertRow[];
    lossProducts: FinanceDimensionRow[];
    belowTargetProducts: FinanceDimensionRow[];
    bestContributionProducts: FinanceDimensionRow[];
    shippingOverGross: FinanceDimensionRow[];
  };
  monthlyPnl: FinanceMonthlyPnlRow[];
  vat: FinanceVatSummary;
  inventory: FinanceInventorySummary;
  supplierList: FinanceSupplierRow[];
  cash: FinanceCashView;
  freeShipping: FinanceFreeShippingRecommendation;
  bundles: FinanceBundleSuggestion[];
  settings: FinanceSettings;
  generatedAt: string;
};

export type SitemapEntry = {
  loc: string;
  type: 'page' | 'product' | 'category' | 'brand';
  lastmod?: string;
  label?: LocalizedString | string;
};

/**
 * Search suggestions (§3): matched products plus the category and brand names
 * that match the query. Every entry is a real catalog record — nothing is
 * invented to fill the dropdown.
 */
export type SearchSuggestions = {
  products: PublicProduct[];
  categories: { id: string; slug: string; name: LocalizedString }[];
  brands: { id: string; slug: string; name: string }[];
};

export type AdminGlobalSearchResult = {
  products: AdminProduct[];
  orders: Order[];
  users: User[];
};

export type CsvImportRowError = {
  rowNumber: number;
  sku?: string;
  messageKey: string;
  field?: string;
  detail?: string;
};

export type CsvImportValidationResult = {
  validRows: ProductPayload[];
  errors: CsvImportRowError[];
  totalRows: number;
};

export type CartValidationLineIssue = {
  productId: string;
  variantId?: string;
  type: 'unavailable' | 'out_of_stock' | 'qty_reduced' | 'price_changed';
  previousPrice?: number;
  currentPrice?: number;
  requestedQty: number;
  availableStock: number;
};

/**
 * Cart lines passed to coupon validation in backend mode (V10 §6): the server
 * quote engine derives the eligible subtotal from real lines instead of
 * trusting the client figure.
 */
export type CartCouponLine = {
  productId: string;
  variantId?: string;
  qty: number;
};

export type DatabaseBackupPayload = {
  version: number;
  exportedAt: string;
  stores: Record<string, unknown[]>;
};

export type AuthResponse = {
  user: User;
  token: string;
  permissions?: string[];
};

/** One active session as listed by `GET /api/v1/auth/sessions`. */
export type AccountSession = {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
};

export type NotificationChannel = 'email' | 'sms';

export type OutboxStatus = 'queued' | 'sent' | 'failed';

export type NotificationEventGroup =
  | 'orders'
  | 'payments'
  | 'backInStock'
  | 'callbacks'
  | 'security';

export type NotificationTemplateKey =
  | 'order_new'
  | 'order_confirmed'
  | 'order_packed'
  | 'order_shipped'
  | 'order_delivered'
  | 'order_cancelled'
  | 'order_returned'
  | 'order_delivery_updated'
  | 'payment_received'
  | 'payment_refunded'
  | 'back_in_stock'
  | 'callback_received'
  | 'password_reset';

export type NotificationTemplate = {
  key: NotificationTemplateKey;
  eventGroup: NotificationEventGroup;
  emailSubject: LocalizedString;
  emailBody: LocalizedString;
  smsBody: LocalizedString;
  updatedAt: string;
  updatedBy?: string;
  version?: number;
  /**
   * Token allow-list the copy may use (`{{customerName}}`, …). Backend-only: it is
   * what stops an editor from inventing a placeholder the renderer would leave
   * unsubstituted in a real customer's email.
   */
  variables?: string[];
};

export type OutboxMessage = {
  id: string;
  channel: NotificationChannel;
  recipient: string;
  userId?: string;
  templateKey: NotificationTemplateKey;
  locale: Locale;
  subject?: string;
  body: string;
  status: OutboxStatus;
  relatedEntityType?: 'order' | 'product' | 'callback' | 'user';
  relatedEntityId?: string;
  resentCount?: number;
  createdAt: string;
  sentAt?: string;
  /**
   * Backend-only honesty fields. The demo could only ever report a simulated
   * success, so it had nothing to show; a parked row states which transport error
   * stopped it and how many attempts were made before giving up.
   */
  error?: string;
  attempts?: number;
};

export type OutboxQueryParams = {
  channel?: NotificationChannel | 'all';
  status?: OutboxStatus | 'all';
  templateKey?: NotificationTemplateKey | 'all';
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  pageSize?: number;
};

export type NotificationPreferenceChannels = {
  email: boolean;
  sms: boolean;
};

export type NotificationPreferences = {
  id: string;
  userId?: string;
  email?: string;
  phone?: string;
  orders: NotificationPreferenceChannels;
  payments: NotificationPreferenceChannels;
  backInStock: NotificationPreferenceChannels;
  callbacks: NotificationPreferenceChannels;
  security: NotificationPreferenceChannels;
  updatedAt: string;
};

export type UpdateNotificationPreferencesPayload = {
  orders: NotificationPreferenceChannels;
  payments: NotificationPreferenceChannels;
  backInStock: NotificationPreferenceChannels;
  callbacks: NotificationPreferenceChannels;
  security: NotificationPreferenceChannels;
};

export type InAppNotificationType =
  | 'back_in_stock'
  | 'order_status'
  | 'payment_status'
  | 'chat_reply';

export type InAppNotification = {
  id: string;
  userId?: string;
  recipientEmail?: string;
  visitorId?: string;
  type: InAppNotificationType;
  title: LocalizedString;
  body: LocalizedString;
  linkUrl: string;
  read: boolean;
  relatedEntityId?: string;
  createdAt: string;
};

export type ChatConversationStatus = 'open' | 'closed';

export type ChatConversation = {
  id: string;
  visitorId: string;
  visitorName: string;
  visitorContact: string;
  userId?: string;
  status: ChatConversationStatus;
  assignedManagerId?: string;
  assignedManagerName?: string;
  internalNotes?: string;
  /**
   * The order this thread is ABOUT (§3 order-related conversations). A link only:
   * the conversation never writes to the order, and OrderEngine stays the owner of
   * order state. Absent in the demo, present in the backend staff projection.
   */
  orderId?: string;
  orderNumber?: string;
  unreadByAdmin: number;
  unreadByVisitor: number;
  lastMessagePreview?: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
};

export type ChatMessageSender = 'visitor' | 'admin' | 'system';

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderRole: ChatMessageSender;
  senderName: string;
  text: string;
  createdAt: string;
};

export type AdminChatsParams = {
  status?: ChatConversationStatus | 'all';
  q?: string;
  assignedManagerId?: string;
};

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  retryAfterMs?: number;
  /**
   * Correlation id echoed by the backend (`x-request-id`). Bug reports need it:
   * it is the only handle on the server-side log entry for this exact failure.
   */
  requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    retryAfterMs?: number,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterMs = retryAfterMs;
    this.requestId = requestId;
  }
}

/* ==========================================================================
 * CMS / CONTENT LAYER (add-only — see docs/CONTENT.md)
 *
 * Marketing & informational content that a visitor reads/sees. System UI
 * strings stay in src/lib/i18n.ts; everything below is admin-managed and
 * stored in the `content` IndexedDB store. Every record is versioned and
 * carries a status (draft | published | scheduled) plus optional publish /
 * unpublish timestamps.
 * ========================================================================== */

export type ContentStatus = 'draft' | 'published' | 'scheduled';

export type ContentKind =
  | 'siteInfo'
  | 'navigation'
  | 'home'
  | 'banners'
  | 'heroSlides'
  | 'dailyOffer'
  | 'announcement'
  | 'benefits'
  | 'cta'
  | 'faq'
  | 'page'
  | 'consent'
  | 'seo';

/**
 * Safe rich text stored as a structured AST (never raw HTML). The renderer
 * walks these nodes and produces React elements; no dangerouslySetInnerHTML.
 */
export type RichTextInline =
  | { type: 'text'; text: string; bold?: boolean; italic?: boolean }
  | { type: 'link'; text: string; href: string };

export type RichTextBlock =
  | { type: 'paragraph'; children: RichTextInline[] }
  | { type: 'heading'; level: 1 | 2 | 3; children: RichTextInline[] }
  | { type: 'list'; ordered: boolean; items: RichTextInline[][] }
  | { type: 'image'; mediaId: string; alt?: LocalizedString }
  | { type: 'break' };

export type RichText = RichTextBlock[];

export type LocalizedRichText = {
  hy: RichText;
  ru: RichText;
};

export type SiteInfoContent = {
  brandName: LocalizedString;
  brandNameSource?: 'cms';
  legalName?: LocalizedString;
  tagline: LocalizedString;
  /** Missing on legacy records: preserve the previously published Settings tagline. */
  taglineSource?: 'cms';
  description: LocalizedString;
  /** Armenian tax id — ՀՎՀՀ. */
  taxId?: string;
  logoMediaId?: string;
  faviconMediaId?: string;
  ogImageMediaId?: string;
  copyright: LocalizedString;
};

export type NavLink = {
  id: string;
  label: LocalizedString;
  url: string;
  enabled: boolean;
  children?: NavLink[];
};

export type FooterColumn = {
  id: string;
  title: LocalizedString;
  links: NavLink[];
};

export type NavigationContent = {
  header: NavLink[];
  megaMenuFeatured: NavLink[];
  footerColumns: FooterColumn[];
  bottomNav: NavLink[];
};

export type HeroBlock = {
  id: string;
  kind: 'hero';
  enabled: boolean;
  order: number;
  eyebrow?: LocalizedString;
  headline: LocalizedString;
  subtext: LocalizedString;
  primaryCta: { label: LocalizedString; url: string };
  secondaryCta?: { label: LocalizedString; url: string };
  imageMediaId?: string;
  /** Legacy blocks retain bundled artwork until explicitly disabled. */
  bundledImageEnabled?: boolean;
};

export type CategoryTilesBlock = {
  id: string;
  kind: 'categoryTiles';
  enabled: boolean;
  order: number;
  title?: LocalizedString;
  categoryIds?: string[];
};

export type ProductRailBlock = {
  id: string;
  kind: 'productRail';
  enabled: boolean;
  order: number;
  title: LocalizedString;
  source: 'new' | 'popular' | 'discounted' | 'manual';
  productIds?: string[];
};

export type BrandsRowBlock = {
  id: string;
  kind: 'brandsRow';
  enabled: boolean;
  order: number;
  title?: LocalizedString;
};

export type BenefitItem = {
  id: string;
  /** Allowed Lucide icon name (validated against an allowlist). */
  icon: string;
  title: LocalizedString;
  text: LocalizedString;
  enabled: boolean;
};

export type BenefitsBlock = {
  id: string;
  kind: 'benefits';
  enabled: boolean;
  order: number;
  title?: LocalizedString;
  /**
   * Optional inline items. When omitted the block renders the standalone
   * `benefits` content record (single source of truth for the Benefits page).
   */
  items?: BenefitItem[];
};

export type BannerStripBlock = {
  id: string;
  kind: 'bannerStrip';
  enabled: boolean;
  order: number;
  bannerIds: string[];
  /** Explicit opt-in to all live home banners; an empty selection stays empty. */
  useAllBanners?: boolean;
};

export type DarkCtaBlock = {
  id: string;
  kind: 'darkCta';
  enabled: boolean;
  order: number;
  /**
   * Optional overrides. When omitted the block renders the standalone `cta`
   * content record (single source of truth for the CTA band admin page).
   */
  title?: LocalizedString;
  text?: LocalizedString;
  button?: { label: LocalizedString; url: string };
};

export type NewsletterBlock = {
  id: string;
  kind: 'newsletter';
  enabled: boolean;
  order: number;
  title: LocalizedString;
  text: LocalizedString;
};

export type CallbackBlock = {
  id: string;
  kind: 'callback';
  enabled: boolean;
  order: number;
  title: LocalizedString;
  text: LocalizedString;
};

export type TestimonialsBlock = {
  id: string;
  kind: 'testimonials';
  enabled: boolean;
  order: number;
  title?: LocalizedString;
};

export type RichTextBlockNode = {
  id: string;
  kind: 'richText';
  enabled: boolean;
  order: number;
  body: LocalizedRichText;
};

export type FaqTeaserBlock = {
  id: string;
  kind: 'faqTeaser';
  enabled: boolean;
  order: number;
  title?: LocalizedString;
  count?: number;
};

export type HomeBlock =
  | HeroBlock
  | CategoryTilesBlock
  | ProductRailBlock
  | BrandsRowBlock
  | BenefitsBlock
  | BannerStripBlock
  | DarkCtaBlock
  | NewsletterBlock
  | CallbackBlock
  | TestimonialsBlock
  | RichTextBlockNode
  | FaqTeaserBlock;

export type HomeContent = {
  blocks: HomeBlock[];
};

/** Standalone Benefits content (also editable outside the Home builder). */
export type BenefitsContent = {
  /** Explicit adoption of this record instead of legacy inline home overrides. */
  contentSource?: 'standalone';
  title?: LocalizedString;
  items: BenefitItem[];
};

/** Standalone Dark CTA band content. */
export type CtaContent = {
  /** Explicit adoption of this record instead of legacy inline home overrides. */
  contentSource?: 'standalone';
  title: LocalizedString;
  text: LocalizedString;
  button: { label: LocalizedString; url: string };
  enabled: boolean;
};

export type BannerPlacement = 'home' | 'catalog' | 'category' | 'cart' | 'checkout';

export type Banner = {
  id: string;
  imageMediaId?: string;
  title: LocalizedString;
  text?: LocalizedString;
  link?: string;
  placement: BannerPlacement;
  priority: number;
  enabled: boolean;
  startsAt?: string;
  endsAt?: string;
  /**
   * Optional link to a centralized product promotion. When present the storefront
   * renders the live discount percentage from the pricing engine instead of any
   * manually written percentage in the banner copy.
   */
  promotionProductId?: string;
};

export type BannersContent = {
  items: Banner[];
};

/* ------------------------------------------------------- hero carousel */

/** Horizontal placement of a slide's copy over the photograph. */
export type HeroSlideAlign = 'left' | 'center' | 'right';

/** `light` = white copy over a dark photograph, `dark` = graphite copy. */
export type HeroSlideTextTheme = 'light' | 'dark';

/** Which part of the photograph stays in frame on awkward aspect ratios. */
export type HeroSlideFocal =
  | 'center'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right';

/** Carousel transition between slides. */
export type HeroTransition = 'fade' | 'slide';

export type HeroSlideCta = {
  label: LocalizedString;
  /** Internal route (e.g. `/catalog`) or a safe absolute http(s) URL. */
  url: string;
};

/**
 * One campaign slide. `imageMediaId` points at the media library (an admin
 * upload); `imageUrl` is the bundled/studio fallback used by the seed so the
 * storefront never renders an empty hero. Both desktop and mobile artwork are
 * supported per the art direction (2400×1100 / 1080×1350 recommendations).
 */
export type HeroSlide = {
  id: string;
  enabled: boolean;
  order: number;
  imageMediaId?: string;
  imageUrl?: string;
  mobileImageMediaId?: string;
  mobileImageUrl?: string;
  /** Small promotional label above the heading (optional). */
  label?: LocalizedString;
  heading: LocalizedString;
  description: LocalizedString;
  primaryCta?: HeroSlideCta;
  secondaryCta?: HeroSlideCta;
  align: HeroSlideAlign;
  textTheme: HeroSlideTextTheme;
  /** Photograph darkening, 0–100 (keeps copy readable without a green wash). */
  overlayIntensity: number;
  focal: HeroSlideFocal;
  startsAt?: string;
  endsAt?: string;
};

export type HeroSlidesContent = {
  enabled: boolean;
  /** Autoplay interval in ms (0 disables rotation). Default 6000. */
  autoplayMs: number;
  transition: HeroTransition;
  slides: HeroSlide[];
};

/* ---------------------------------------------------------- daily offer */

/**
 * `manual` = the administrator picks the product, `auto` = the best active
 * product discount, `hidden` = the section disappears and the hero takes the
 * full width.
 */
export type DailyOfferMode = 'manual' | 'auto' | 'hidden';

/**
 * A single scheduled offer. Entries are evaluated on the storefront against
 * their window; overlapping entries resolve deterministically (higher
 * `priority` wins, then the later `startsAt`, then list order).
 */
export type DailyOfferEntry = {
  id: string;
  enabled: boolean;
  productId?: string;
  imageMediaId?: string;
  imageUrl?: string;
  label?: LocalizedString;
  heading?: LocalizedString;
  note?: LocalizedString;
  ctaLabel?: LocalizedString;
  showCountdown: boolean;
  startsAt?: string;
  endsAt?: string;
  priority: number;
};

/**
 * Daily offer merchandising record. Prices are NEVER stored here: the card and
 * the checkout always read the same pricing engine (`resolveProductPricing`), so
 * the offer can never advertise a discount the cart does not honour. The base
 * fields describe the default offer; `scheduled` holds future campaigns that
 * replace it while their window is open.
 */
export type DailyOfferContent = {
  enabled: boolean;
  mode: DailyOfferMode;
  productId?: string;
  /** Administrator-selected replacement when the primary selection is unavailable. */
  fallbackProductId?: string;
  /** Optional dedicated promotional artwork (else the product photo). */
  imageMediaId?: string;
  imageUrl?: string;
  label?: LocalizedString;
  heading?: LocalizedString;
  note?: LocalizedString;
  ctaLabel?: LocalizedString;
  /** Countdown renders only when a genuine expiration exists. */
  showCountdown: boolean;
  startsAt?: string;
  endsAt?: string;
  /** Future offers, merged over the base fields while their window is open. */
  scheduled?: DailyOfferEntry[];
};

export type AnnouncementContent = {
  enabled: boolean;
  text: LocalizedString;
  link?: string;
  tone?: 'info' | 'warning' | 'success';
  startsAt?: string;
  endsAt?: string;
};

export type FaqCategory = {
  id: string;
  title: LocalizedString;
  order: number;
};

export type FaqItem = {
  id: string;
  categoryId?: string;
  question: LocalizedString;
  answer: LocalizedRichText;
  order: number;
  enabled: boolean;
};

export type FaqContent = {
  categories: FaqCategory[];
  items: FaqItem[];
};

export type PageContent = {
  slug: string;
  title: LocalizedString;
  body: LocalizedRichText;
  seo?: {
    title?: LocalizedString;
    description?: LocalizedString;
  };
};

export type ConsentContent = {
  cookieBanner: {
    title: LocalizedString;
    text: LocalizedString;
    acceptLabel: LocalizedString;
    rejectLabel: LocalizedString;
    policyLink?: string;
  };
};

export type SeoOverride = {
  path: string;
  title?: LocalizedString;
  description?: LocalizedString;
};

export type SeoDefaultsContent = {
  /** e.g. '%s — LUMEX' where %s is the page title. */
  titleTemplate: string;
  defaultDescription: LocalizedString;
  ogImageMediaId?: string;
  hreflang: { hy: string; ru: string };
  overrides: SeoOverride[];
};

export type ContentDataByKind = {
  siteInfo: SiteInfoContent;
  navigation: NavigationContent;
  home: HomeContent;
  banners: BannersContent;
  heroSlides: HeroSlidesContent;
  dailyOffer: DailyOfferContent;
  announcement: AnnouncementContent;
  benefits: BenefitsContent;
  cta: CtaContent;
  faq: FaqContent;
  page: PageContent;
  consent: ConsentContent;
  seo: SeoDefaultsContent;
};

export type ContentVersionSnapshot = {
  version: number;
  /** Serialized payload at that version (typed by the record's kind). */
  data: ContentDataByKind[ContentKind];
  diffSummary: string;
  updatedAt: string;
  updatedBy: string;
  updatedById: string;
};

export type ContentRecord<K extends ContentKind = ContentKind> = {
  id: string;
  kind: K;
  /** Stable key, e.g. 'site-info', 'home', 'faq', 'page:about'. */
  key: string;
  status: ContentStatus;
  publishAt?: string;
  unpublishAt?: string;
  data: ContentDataByKind[K];
  version: number;
  updatedAt: string;
  updatedBy: string;
  updatedById: string;
  /** Last 20 versions, newest first. */
  history: ContentVersionSnapshot[];
};

export type ContentPayload<K extends ContentKind = ContentKind> = {
  data: ContentDataByKind[K];
  status?: ContentStatus;
  publishAt?: string;
  unpublishAt?: string;
  expectedVersion?: number;
};

export type MediaAsset = {
  id: string;
  url: string;
  filename: string;
  alt: LocalizedString;
  width?: number;
  height?: number;
  createdAt: string;
  uploadedBy?: string;
};

/** One aggregated public read of all published content (long staleTime). */
export type PublicSiteContent = {
  siteInfo: SiteInfoContent;
  navigation: NavigationContent;
  home: HomeContent;
  banners: Banner[];
  /** Live campaign slides (window-filtered, ordered). */
  heroSlides?: HeroSlidesContent;
  /** Live daily offer, or null when hidden/not configured. */
  dailyOffer?: DailyOfferContent | null;
  announcement: AnnouncementContent | null;
  benefits: BenefitsContent;
  cta: CtaContent | null;
  faq: FaqContent;
  consent: ConsentContent;
  seo: SeoDefaultsContent;
  pages: Record<string, PageContent>;
  mediaUrls?: Record<string, MediaAsset>;
  /**
   * Earliest future publish/unpublish instant (epoch ms) among the records that
   * feed this aggregate, so consumers can refetch exactly when a schedule
   * flips instead of polling. Absent when nothing is scheduled.
   */
  nextScheduleChangeAt?: number;
};

export type ContentListEntry = Pick<
  ContentRecord,
  'id' | 'kind' | 'key' | 'status' | 'version' | 'updatedAt' | 'updatedBy'
> & {
  publishAt?: string;
  unpublishAt?: string;
};
