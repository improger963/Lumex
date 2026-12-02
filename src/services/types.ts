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
  stock: number;
  sku: string;
  internalCode: number; // unique auto-increment code starting at 1000 — admin only, NEVER exposed publicly
  active: boolean;
  seo?: ProductSeo;
  createdAt: string;
};

export type PublicProduct = Omit<
  Product,
  'cost' | 'markupPercent' | 'internalCode'
>;

export type AdminProduct = Product & {
  margin: number;
  marginPercent: number;
  discountStatus?: DiscountStatus | null;
  discountPercent?: number;
};

export type Category = {
  id: string;
  slug: string;
  name: LocalizedString;
  description?: LocalizedString;
  parentId: string | null;
  image?: string;
  order?: number;
};

export type Brand = {
  id: string;
  slug: string;
  name: string;
  logo?: string;
};

export type OrderItem = {
  productId: string;
  name: LocalizedString;
  price: number;
  qty: number;
};

export type OrderStatus =
  | 'new'
  | 'confirmed'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type ShippingMethod = 'courier' | 'pickup';
export type PaymentMethod = 'cash_on_delivery' | 'bank_transfer';

export type Order = {
  id: string; // ORD-XXXXX
  userId?: string;
  items: OrderItem[];
  customer: {
    name: string;
    phone: string;
    email?: string;
  };
  shipping: {
    region: string;
    city: string;
    address: string;
    method: ShippingMethod;
    cost: number;
  };
  payment: PaymentMethod;
  subtotal: number;
  discount: number;
  total: number;
  couponCode?: string;
  couponRejected?: boolean;
  status: OrderStatus;
  createdAt: string;
  note?: string;
};

export type UserRole = 'customer' | 'manager' | 'admin';

export type User = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  blocked?: boolean;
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
  expiresAt?: string;
  minSubtotal?: number;
};

export type StoreSettingsRegion = {
  id: string;
  name: LocalizedString;
  shippingCost: number;
  freeAbove?: number;
};

export type StoreSettings = {
  storeName: LocalizedString;
  tagline: LocalizedString;
  contactPhone: string;
  contactEmail: string;
  address: LocalizedString;
  workingHours: LocalizedString;
  regions: StoreSettingsRegion[];
  socialLinks: {
    instagram?: string;
    facebook?: string;
    telegram?: string;
  };
  defaultMarkupPercent?: number;
  updatedAt: string;
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type ProductSort = 'new' | 'featured' | 'price_asc' | 'price_desc' | 'name';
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
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  discounted?: boolean;
  stock?: 'low' | 'out';
  status?: 'all' | 'active' | 'inactive';
  sort?: AdminProductSort;
  activeOnly?: boolean;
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
  items: { productId: string; qty: number }[];
  customer: {
    name: string;
    phone: string;
    email?: string;
  };
  shipping: {
    region: string;
    city: string;
    address: string;
    method: ShippingMethod;
  };
  payment: PaymentMethod;
  couponCode?: string;
  note?: string;
};

export type RegisterPayload = {
  name: string;
  email: string;
  phone: string;
  password: string;
};

export type ProductPayload = Omit<
  Product,
  'id' | 'createdAt' | 'price' | 'cost' | 'markupPercent' | 'internalCode'
> & {
  cost?: number;
  markupPercent?: number;
  price?: number;
  originalPrice?: number;
  discount?: ProductDiscount;
};
export type CategoryPayload = Omit<Category, 'id'>;
export type BrandPayload = Omit<Brand, 'id'>;
export type CouponPayload = Omit<Coupon, 'id'>;

export type AdminOrdersParams = {
  status?: OrderStatus;
  q?: string;
  from?: string;
  to?: string;
  sort?: 'createdAt_desc' | 'createdAt_asc' | 'total_desc' | 'total_asc';
  page?: number;
  pageSize?: number;
};

export type AdminUsersParams = {
  q?: string;
  role?: UserRole;
  status?: 'all' | 'active' | 'blocked';
  page?: number;
  pageSize?: number;
};

export type AdminStats = {
  revenue30d: number;
  revenue30dPrev: number;
  orders30d: number;
  orders30dPrev: number;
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
  avgMarginPercent: number;
  chart: { date: string; revenue: number }[];
};

export type AuthResponse = {
  user: User;
  token: string;
};

export class ApiError extends Error {
  status: number;
  code: string;
  details?: any;

  constructor(status: number, code: string, message: string, details?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
