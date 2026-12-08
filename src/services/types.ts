export type Locale = 'hy' | 'ru';

export type LocalizedString = {
  hy: string;
  ru: string;
};

export type ProductSpec = {
  key: LocalizedString;
  value: LocalizedString;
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
};

export type DiscountStatus = 'active' | 'scheduled' | 'expired' | 'inactive';

export type ProductVariant = {
  id: string;
  label: LocalizedString;
  priceDelta?: number; // signed AMD delta from base price
  stock?: number;
  skuSuffix?: string;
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

export type DeliveryFilters = {
  speed?: DeliverySpeedFilter;
  inStockOnly?: boolean;
  pickupToday?: boolean;
  freeShipping?: boolean;
  onOrder?: boolean;
  region?: string;
};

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
  categoryId: string;
  brandId: string;
  images: string[]; // URLs or base64 data URLs
  specs: ProductSpec[];
  variants?: ProductVariant[];
  stock: number;
  lowStockThreshold?: number;
  sku: string;
  internalCode: number; // unique auto-increment code starting at 1000 — admin only, NEVER exposed publicly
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
};

export type AdminProduct = Product & {
  margin: number;
  marginPercent: number;
  discountStatus?: DiscountStatus | null;
  discountPercent?: number;
  activePromoSource?: 'product' | 'category' | 'brand';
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
};

export type Brand = {
  id: string;
  slug: string;
  name: string;
  logo?: string;
  version?: number;
};

export type OrderItem = {
  productId: string;
  variantId?: string;
  variantLabel?: LocalizedString;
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
  /** Overrides the global pickup-ready range for this method. */
  pickupReadyDays?: DayRange;
  /** Overrides the global cutoff time for this method. */
  cutoffTime?: string;
};

export type StoreSettingsRegion = {
  id: string;
  name: LocalizedString;
  shippingCost: number;
  freeAbove?: number;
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

export type StoreSettings = {
  storeName: LocalizedString;
  tagline: LocalizedString;
  contactPhone: string;
  contactEmail: string;
  address: LocalizedString;
  workingHours: LocalizedString;
  regions: StoreSettingsRegion[];
  shippingMethods?: ShippingMethodConfig[];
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
  defaultMarkupPercent?: number;
  delivery?: DeliverySettings;
  /** Cost & profitability inputs entered by the owner (admin-only). */
  finance?: FinanceSettings;
  updatedAt: string;
  version?: number;
};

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
  | 'damage'
  | 'correction';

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
  actorId?: string;
  actorName?: string;
  note?: string;
  variantId?: string;
  createdAt: string;
};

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
  actorRole: UserRole;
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
  specKeys?: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  discounted?: boolean;
  stock?: 'low' | 'out';
  status?: 'all' | 'active' | 'inactive';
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
  'id' | 'createdAt' | 'price' | 'cost' | 'markupPercent' | 'internalCode' | 'version'
> & {
  cost?: number;
  markupPercent?: number;
  price?: number;
  originalPrice?: number;
  discount?: ProductDiscount;
  variants?: ProductVariant[];
  lowStockThreshold?: number;
  expectedVersion?: number;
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
  conversionProxy: {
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
    newThisMonth: number;
  };
  pendingReviews: number;
  pendingCallbacks: number;
  /** Orders whose promised delivery date is in the past but still open. */
  ordersAtRisk: number;
  unreadChats: number;
  queuedOutbox: number;
  failedOutbox: number;
  avgMarginPercent: number;
  chart: { date: string; revenue: number; orders: number }[];
  topProducts: {
    productId: string;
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

export type DatabaseBackupPayload = {
  version: number;
  exportedAt: string;
  stores: Record<string, unknown[]>;
};

export type AuthResponse = {
  user: User;
  token: string;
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

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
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
  legalName?: LocalizedString;
  tagline: LocalizedString;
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
  title?: LocalizedString;
  items: BenefitItem[];
};

/** Standalone Dark CTA band content. */
export type CtaContent = {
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
