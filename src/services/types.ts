export type Locale = 'hy' | 'ru';

export type LocalizedString = {
  hy: string;
  ru: string;
};

export type ProductSpec = {
  key: LocalizedString;
  value: LocalizedString;
};

export type Product = {
  id: string;
  slug: string;
  name: LocalizedString;
  description: LocalizedString;
  price: number; // AMD, includes VAT
  oldPrice?: number;
  categoryId: string;
  brandId: string;
  images: string[]; // URLs (mock: picsum.photos seeds)
  specs: ProductSpec[];
  stock: number;
  sku: string;
  active: boolean;
  createdAt: string;
};

export type Category = {
  id: string;
  slug: string;
  name: LocalizedString;
  parentId: string | null;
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
  createdAt: string;
};

export type StoredUser = User & {
  passwordHash: string;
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

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type ProductSort = 'new' | 'price_asc' | 'price_desc' | 'name';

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
  sort?: ProductSort;
  activeOnly?: boolean;
};

export type CreateOrderPayload = {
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

export type ProductPayload = Omit<Product, 'id' | 'createdAt'>;
export type CouponPayload = Omit<Coupon, 'id'>;

export type AdminOrdersParams = {
  status?: OrderStatus;
  q?: string;
  page?: number;
  pageSize?: number;
};

export type AdminUsersParams = {
  q?: string;
  role?: UserRole;
  page?: number;
  pageSize?: number;
};

export type AdminStats = {
  revenue30d: number;
  orders30d: number;
  products: number;
  users: number;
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
