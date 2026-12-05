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
