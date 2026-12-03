import {
  DEFAULT_SHIPPING_METHODS,
  PAYMENT_METHODS,
  REGIONS,
} from '../lib/constants';
import {
  computeDiscountedPrice,
  computeMarkupFromPrice,
  computeSellingPrice,
  roundTo10,
} from '../lib/pricing';
import {
  CATEGORY_TOOL_TEMPLATES,
  SEED_BRANDS,
  SEED_CATEGORIES,
  SERIES_CODES,
} from './catalogSeedData.mjs';
import { generateSalt, hashPassword } from './crypto';
import { getDb } from './db';
import type {
  Address,
  Coupon,
  LocalizedString,
  Order,
  OrderStatus,
  Product,
  ProductDiscount,
  ProductReview,
  ProductSpec,
  ProductVariant,
  StoreSettings,
  StoredUser,
} from './types';

export function buildDefaultStoreSettings(nowIso = new Date().toISOString()): StoreSettings {
  return {
    storeName: { hy: 'LUMEX', ru: 'LUMEX' },
    tagline: {
      hy: 'Գործիքներ՝ վստահ աշխատանքի համար',
      ru: 'Инструмент, на который можно положиться',
    },
    contactPhone: '+374 10 55 44 33',
    contactEmail: 'info@lumex.am',
    address: {
      hy: 'Երևան, Արշակունյաց պող. 48',
      ru: 'Ереван, пр. Аршакуняц 48',
    },
    workingHours: {
      hy: 'Երկ–Շբթ 09:00–19:00',
      ru: 'Пн–Сб 09:00–19:00',
    },
    regions: REGIONS.map((r) => ({ ...r })),
    shippingMethods: DEFAULT_SHIPPING_METHODS.map((m) => ({ ...m })),
    enabledPaymentMethods: PAYMENT_METHODS.map((m) => m.id),
    freeShippingThreshold: 50000,
    defaultLowStockThreshold: 3,
    vatRate: 20,
    socialLinks: {
      instagram: 'https://instagram.com/lumex.armenia',
      facebook: 'https://facebook.com/lumex.armenia',
      telegram: 'https://t.me/lumex_am',
    },
    defaultMarkupPercent: 50,
    updatedAt: nowIso,
  };
}

const COUNTRIES: LocalizedString[] = [
  { hy: 'Գերմանիա', ru: 'Германия' },
  { hy: 'Ճապոնիա', ru: 'Япония' },
  { hy: 'ԱՄՆ', ru: 'США' },
  { hy: 'Շվեյցարիա', ru: 'Швейцария' },
  { hy: 'Չեխիա', ru: 'Чехия' },
];

function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function buildSeedProducts(nowMs: number): Product[] {
  const products: Product[] = [];

  for (let i = 0; i < 300; i++) {
    const num = i + 1;
    const category = SEED_CATEGORIES[i % SEED_CATEGORIES.length];
    const brand = SEED_BRANDS[(i * 3 + Math.floor(i / 20)) % SEED_BRANDS.length];
    const tpl = CATEGORY_TOOL_TEMPLATES[category.id];
    const series = SERIES_CODES[i % SERIES_CODES.length];
    const modelCode = `${series}-${110 + ((i * 17) % 880)}`;
    const slug = `${brand.slug}-${category.slug}-${num}`;

    const variance = 0.55 + pseudoRandom(num * 7) * 1.1;
    const rawPrice = Math.round((tpl.basePrice * variance) / 500) * 500;
    const targetPrice = Math.max(3000, Math.min(250000, rawPrice));
    const costRatio = 0.3 + pseudoRandom(num * 13) * 0.4; // 30%–70% of target price
    const cost = Math.max(100, roundTo10(targetPrice * costRatio));
    const markupPercent = computeMarkupFromPrice(targetPrice, cost);
    const basePrice = computeSellingPrice(cost, markupPercent);
    const dayMs = 24 * 60 * 60 * 1000;
    const percentOptions = [10, 15, 20, 25, 30];
    let discount: ProductDiscount | undefined;

    // Seed ~15% active percent discounts (45 items), ~5% scheduled (15 items), ~5% expired (15 items)
    if (i >= 20 && i < 290) {
      const slot = (i - 20) % 20;
      if (slot === 0 || slot === 6 || slot === 12) {
        // ~41–45 active percent discounts (10–30%), several expiring within 7 days
        const pct = percentOptions[(i + slot) % percentOptions.length];
        const expiresInDays =
          slot === 0 ? 2 + (i % 5) : 8 + ((i * 3) % 22); // within 7d or 8–29d
        discount = {
          type: 'percent',
          value: pct,
          startsAt: new Date(nowMs - (2 + (i % 10)) * dayMs).toISOString(),
          endsAt: new Date(nowMs + expiresInDays * dayMs).toISOString(),
          active: true,
        };
      } else if (slot === 16 && i < 260) {
        // ~12–15 scheduled discounts (future startsAt)
        const isFixed = i % 3 === 0;
        const fixedValue = Math.max(
          500,
          Math.min(Math.round((basePrice * 0.15) / 500) * 500, 15000),
        );
        discount = {
          type: isFixed ? 'fixed' : 'percent',
          value: isFixed ? fixedValue : percentOptions[i % percentOptions.length],
          startsAt: new Date(nowMs + (3 + (i % 10)) * dayMs).toISOString(),
          endsAt: new Date(nowMs + (18 + (i % 20)) * dayMs).toISOString(),
          active: true,
        };
      } else if (slot === 19 && i < 260) {
        // ~12–15 expired discounts (past endsAt)
        const isFixed = i % 4 === 0;
        const fixedValue = Math.max(
          500,
          Math.min(Math.round((basePrice * 0.12) / 500) * 500, 12000),
        );
        discount = {
          type: isFixed ? 'fixed' : 'percent',
          value: isFixed ? fixedValue : percentOptions[i % percentOptions.length],
          startsAt: new Date(nowMs - (30 + (i % 10)) * dayMs).toISOString(),
          endsAt: new Date(nowMs - (1 + (i % 9)) * dayMs).toISOString(),
          active: true,
        };
      }
    }

    const originalPrice = discount ? basePrice : undefined;
    const price = discount
      ? computeDiscountedPrice(basePrice, discount, nowMs).price
      : basePrice;

    const imageCount = 2 + (i % 3); // 2 to 4 images
    const images = Array.from({ length: imageCount }, (_, idx) => {
      const suffix = idx === 0 ? '' : `-${idx + 1}`;
      return `https://picsum.photos/seed/${slug}${suffix}/800/800`;
    });

    // ~20 out of stock, ~10 inactive
    const stock = i < 20 ? 0 : 2 + ((i * 7) % 49);
    const active = i >= 290 ? false : true;

    const powerW = 550 + ((i * 150) % 1850);
    const weightKg = (1.2 + ((i * 7) % 45) / 10).toFixed(1);
    const warrantyYears = i % 3 === 0 ? 3 : 2;
    const country = COUNTRIES[i % COUNTRIES.length];

    const specs: ProductSpec[] = [
      {
        key: { hy: 'Հզորություն', ru: 'Мощность' },
        value: { hy: `${powerW} Վտ`, ru: `${powerW} Вт` },
      },
      {
        key: { hy: 'Քաշ', ru: 'Вес' },
        value: { hy: `${weightKg} կգ`, ru: `${weightKg} кг` },
      },
      {
        key: { hy: 'Երաշխիք', ru: 'Гарантия' },
        value: { hy: `${warrantyYears} տարի`, ru: `${warrantyYears} года` },
      },
      {
        key: { hy: 'Արտադրող երկիր', ru: 'Страна бренда' },
        value: country,
      },
    ];

    if (i % 2 === 0) {
      specs.push({
        key: { hy: 'Լարում', ru: 'Напряжение' },
        value: {
          hy: i % 4 === 0 ? '18 Վ (Li-Ion)' : '220–240 Վ',
          ru: i % 4 === 0 ? '18 В (Li-Ion)' : '220–240 В',
        },
      });
    }

    const createdOffsetDays = i % 90;
    const createdAt = new Date(
      nowMs - createdOffsetDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const variants: ProductVariant[] | undefined =
      i >= 20 && i < 290 && i % 15 === 0
        ? [
            {
              id: 'std',
              label: { hy: 'Ստանդարտ կոմպլեկտ', ru: 'Базовая комплектация' },
              priceDelta: 0,
            },
            {
              id: 'pro',
              label: { hy: 'Պրոֆեսիոնալ կոմպլեկտ + պատյան', ru: 'Про-набор + кейс' },
              priceDelta: 12000,
              skuSuffix: '-PRO',
            },
          ]
        : undefined;

    products.push({
      id: `prod-${num}`,
      slug,
      name: {
        hy: `${brand.name} ${tpl.hy} ${modelCode}`,
        ru: `${brand.name} ${tpl.ru} ${modelCode}`,
      },
      description: {
        hy: `Պրոֆեսիոնալ ${brand.name} ${tpl.hy.toLowerCase()} (${modelCode}) ինտենսիվ շինարարական և արհեստանոցային աշխատանքների համար։ Հագեցած է գերտաքացումից պաշտպանությամբ և էրգոնոմիկ բռնակով։`,
        ru: `Профессиональный инструмент ${brand.name} ${tpl.ru.toLowerCase()} (${modelCode}) для интенсивных строительных и монтажных работ. Оснащён защитой от перегрузки и эргономичной рукояткой.`,
      },
      cost,
      price,
      markupPercent,
      ...(originalPrice !== undefined ? { originalPrice } : {}),
      ...(discount ? { discount } : {}),
      categoryId: category.id,
      brandId: brand.id,
      images,
      specs,
      ...(variants ? { variants } : {}),
      stock,
      sku: `LX-${1000 + num}`,
      internalCode: 0,
      active,
      createdAt,
    });
  }

  const orderedForCode = [...products].sort((a, b) => {
    const timeDiff =
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.slug.localeCompare(b.slug);
  });
  orderedForCode.forEach((product, idx) => {
    product.internalCode = 1000 + idx;
  });

  return products;
}

async function buildSeedUsers(nowMs: number): Promise<StoredUser[]> {
  const baseUsers: {
    id: string;
    name: string;
    email: string;
    phone: string;
    role: StoredUser['role'];
    plainPassword: string;
  }[] = [
    {
      id: 'user-admin',
      name: 'Արամ Հակոբյան',
      email: 'admin@lumex.am',
      phone: '+37491000001',
      role: 'admin',
      plainPassword: 'admin123',
    },
    {
      id: 'user-manager',
      name: 'Աննա Մկրտչյան',
      email: 'manager@lumex.am',
      phone: '+37491000002',
      role: 'manager',
      plainPassword: 'manager123',
    },
    {
      id: 'user-3',
      name: 'Դավիթ Սարգսյան',
      email: 'customer1@lumex.am',
      phone: '+37493112233',
      role: 'customer',
      plainPassword: 'customer123',
    },
    {
      id: 'user-4',
      name: 'Գևորգ Պետրոսյան',
      email: 'customer2@lumex.am',
      phone: '+37494223344',
      role: 'customer',
      plainPassword: 'customer123',
    },
    {
      id: 'user-5',
      name: 'Հայկ Գրիգորյան',
      email: 'customer3@lumex.am',
      phone: '+37499334455',
      role: 'customer',
      plainPassword: 'customer123',
    },
    {
      id: 'user-6',
      name: 'Տիգրան Ավետիսյան',
      email: 'customer4@lumex.am',
      phone: '+37477445566',
      role: 'customer',
      plainPassword: 'customer123',
    },
    {
      id: 'user-7',
      name: 'Վահե Հովհաննիսյան',
      email: 'customer5@lumex.am',
      phone: '+37491556677',
      role: 'customer',
      plainPassword: 'customer123',
    },
    {
      id: 'user-8',
      name: 'Սամվել Կարապետյան',
      email: 'customer6@lumex.am',
      phone: '+37496667788',
      role: 'customer',
      plainPassword: 'customer123',
    },
    {
      id: 'user-9',
      name: 'Նարեկ Մանուկյան',
      email: 'customer7@lumex.am',
      phone: '+37498778899',
      role: 'customer',
      plainPassword: 'customer123',
    },
    {
      id: 'user-10',
      name: 'Արտակ Բաղդասարյան',
      email: 'customer8@lumex.am',
      phone: '+37455889900',
      role: 'customer',
      plainPassword: 'customer123',
    },
  ];

  return Promise.all(
    baseUsers.map(async ({ plainPassword, ...rest }, idx) => {
      const salt = generateSalt();
      const passwordHash = await hashPassword(plainPassword, salt);
      return {
        ...rest,
        passwordSalt: salt,
        passwordHash,
        createdAt: new Date(
          nowMs - (120 - idx * 9) * 24 * 60 * 60 * 1000,
        ).toISOString(),
      };
    }),
  );
}

function buildSeedAddresses(users: StoredUser[], nowMs: number): Address[] {
  const streets = [
    'Կոմիտասի պող․ 24, բն․ 12',
    'Արշակունյաց պող․ 52, բն․ 4',
    'Մաշտոցի պող․ 18, բն․ 7',
    'Տիգրան Մեծի պող․ 41, բն․ 19',
    'Սայաթ-Նովա պող․ 12, բն․ 3',
    'Բաղրամյան պող․ 60, բն․ 9',
    'Աբովյան փող․ 32, բն․ 5',
    'Տերյան փող․ 15, բն․ 14',
  ];

  return users
    .filter((u) => u.role === 'customer')
    .map((customer, idx) => {
      const region = REGIONS[idx % 4];
      return {
        id: `addr-seed-${idx + 1}`,
        userId: customer.id,
        label: 'Տուն',
        recipientName: customer.name,
        phone: customer.phone,
        region: region.id,
        city: region.name.hy,
        address: streets[idx % streets.length],
        isDefault: true,
        createdAt: new Date(nowMs - (30 - idx) * 24 * 60 * 60 * 1000).toISOString(),
      };
    });
}

function buildSeedCoupons(nowMs: number): Coupon[] {
  const futureDate = new Date(nowMs + 90 * 24 * 60 * 60 * 1000).toISOString();
  const pastDate = new Date(nowMs - 10 * 24 * 60 * 60 * 1000).toISOString();

  return [
    {
      id: 'cpn-1',
      code: 'WELCOME10',
      type: 'percent',
      value: 10,
      active: true,
      expiresAt: futureDate,
      minSubtotal: 10000,
    },
    {
      id: 'cpn-2',
      code: 'SAVE5000',
      type: 'fixed',
      value: 5000,
      active: true,
      expiresAt: futureDate,
      minSubtotal: 35000,
    },
    {
      id: 'cpn-3',
      code: 'PRO15',
      type: 'percent',
      value: 15,
      active: true,
      expiresAt: futureDate,
      minSubtotal: 80000,
    },
    {
      id: 'cpn-4',
      code: 'MASTER3000',
      type: 'fixed',
      value: 3000,
      active: true,
      expiresAt: futureDate,
      minSubtotal: 20000,
    },
    {
      id: 'cpn-5',
      code: 'WINTER20',
      type: 'percent',
      value: 20,
      active: false,
      expiresAt: pastDate,
      minSubtotal: 50000,
    },
  ];
}

function buildSeedOrders(
  products: Product[],
  users: StoredUser[],
  nowMs: number,
): Order[] {
  const statuses: OrderStatus[] = [
    'delivered',
    'delivered',
    'shipped',
    'confirmed',
    'new',
    'cancelled',
  ];
  const customers = users.filter((u) => u.role === 'customer');
  const streets = [
    'Կոմիտասի պող․ 24',
    'Արշակունյաց պող․ 52',
    'Մաշտոցի պող․ 18',
    'Տիգրան Մեծի պող․ 41',
    'Սայաթ-Նովա պող․ 12',
    'Բաղրամյան պող․ 60',
  ];

  const orders: Order[] = [];

  for (let i = 0; i < 50; i++) {
    const customer = customers[i % customers.length];
    const region = REGIONS[i % REGIONS.length];
    const status = statuses[i % statuses.length];
    const itemCount = 1 + (i % 3);
    const items = Array.from({ length: itemCount }, (_, idx) => {
      const p = products[(i * 5 + idx * 13 + 25) % 280];
      const qty = 1 + ((i + idx) % 2);
      return {
        productId: p.id,
        name: p.name,
        price: p.price,
        qty,
      };
    });

    const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
    const method =
      i % 5 === 0
        ? 'pickup'
        : region.id === 'yerevan'
          ? 'yerevan_courier'
          : 'regions_courier';
    const shippingCost =
      method === 'pickup'
        ? 0
        : region.freeAbove && subtotal >= region.freeAbove
          ? 0
          : region.shippingCost;
    const discount = i % 6 === 0 ? Math.round(subtotal * 0.1) : 0;
    const total = Math.max(0, subtotal - discount + shippingCost);

    const daysAgo = (i * 1.18) % 60;
    const createdAt = new Date(
      nowMs - Math.floor(daysAgo * 24 * 60 * 60 * 1000),
    ).toISOString();
    const paymentStatus =
      status === 'delivered'
        ? 'paid'
        : status === 'cancelled' || status === 'returned'
          ? 'refunded'
          : 'unpaid';

    orders.push({
      id: `ORD-${10001 + i}`,
      userId: customer.id,
      items,
      customer: {
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
      },
      shipping: {
        region: region.id,
        city: region.name.hy,
        address: streets[i % streets.length],
        method,
        cost: shippingCost,
      },
      payment: i % 3 === 0 ? 'bank_transfer' : 'cash_on_delivery',
      paymentStatus,
      subtotal,
      discount,
      total,
      vatRate: 20,
      vatAmount: Math.round((total * 20) / 120),
      couponCode: discount > 0 ? 'WELCOME10' : undefined,
      status,
      statusHistory: [
        {
          status: 'new',
          changedAt: createdAt,
          changedBy: customer.name,
          changedByRole: 'customer',
        },
        ...(status !== 'new'
          ? [
              {
                status,
                changedAt: new Date(
                  new Date(createdAt).getTime() + 60 * 60 * 1000,
                ).toISOString(),
                changedBy: 'LUMEX Admin',
                changedByRole: 'admin' as const,
              },
            ]
          : []),
      ],
      createdAt,
    });
  }

  return orders.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function buildSeedReviews(
  products: Product[],
  users: StoredUser[],
  nowMs: number,
): ProductReview[] {
  const customers = users.filter((u) => u.role === 'customer');
  const reviews: ProductReview[] = [];
  const sampleComments = [
    'Շատ հզոր և հարմարավետ գործիք է, խորհուրդ եմ տալիս վարպետներին։',
    'Отличный инструмент за свою цену, удобный хват и стабильная мощность.',
    'Օգտագործում ենք շինհրապարակում ամեն օր՝ ոչ մի խնդիր չի եղել։',
    'Быстрая доставка по Еревану, официальная гарантия на месте.',
  ];
  for (let i = 0; i < 16; i++) {
    const prod = products[20 + i];
    const cust = customers[i % customers.length];
    if (!prod || !cust) continue;
    const rating: 4 | 5 = i % 4 === 0 ? 4 : 5;
    reviews.push({
      id: `rev-seed-${i + 1}`,
      productId: prod.id,
      userId: cust.id,
      userName: cust.name,
      rating,
      title: i % 2 === 0 ? 'Որակյալ գործիք' : 'Надёжная техника',
      comment: sampleComments[i % sampleComments.length],
      verifiedPurchase: true,
      status: i === 15 ? 'pending' : 'approved',
      createdAt: new Date(nowMs - (i + 1) * 24 * 60 * 60 * 1000).toISOString(),
    });
  }
  return reviews;
}

const CURRENT_SEED_VERSION = 9;

let seedingPromise: Promise<void> | null = null;

function computeMaxOrderNum(keys: IDBValidKey[]): number {
  let maxOrderNum = 10000;
  for (const key of keys) {
    const match = /^ORD-(\d+)$/.exec(String(key));
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > maxOrderNum) {
        maxOrderNum = num;
      }
    }
  }
  return maxOrderNum;
}

export async function ensureSeeded(): Promise<void> {
  if (seedingPromise) return seedingPromise;

  seedingPromise = (async () => {
    const db = await getDb();
    const [seededMeta, versionMeta, nextInternalCodeMeta, nextOrderNumberMeta] =
      await Promise.all([
        db.get('meta', 'seeded'),
        db.get('meta', 'seedVersion'),
        db.get('meta', 'nextInternalCode'),
        db.get('meta', 'nextOrderNumber'),
      ]);

    const storedVersion =
      typeof versionMeta?.value === 'number' ? versionMeta.value : 0;

    if (seededMeta?.value === true && storedVersion >= CURRENT_SEED_VERSION) {
      if (
        typeof nextInternalCodeMeta?.value !== 'number' ||
        typeof nextOrderNumberMeta?.value !== 'number'
      ) {
        const tx = db.transaction(['products', 'orders', 'meta'], 'readwrite');
        const metaStore = tx.objectStore('meta');
        if (typeof nextInternalCodeMeta?.value !== 'number') {
          const allProducts = await tx.objectStore('products').getAll();
          const maxCode = allProducts.reduce(
            (max, p) =>
              typeof p.internalCode === 'number' && p.internalCode > max
                ? p.internalCode
                : max,
            999,
          );
          await metaStore.put({
            key: 'nextInternalCode',
            value: Math.max(1000, maxCode + 1),
          });
        }
        if (typeof nextOrderNumberMeta?.value !== 'number') {
          const orderKeys = await tx.objectStore('orders').getAllKeys();
          await metaStore.put({
            key: 'nextOrderNumber',
            value: Math.max(10001, computeMaxOrderNum(orderKeys) + 1),
          });
        }
        await tx.done;
      }
      return;
    }

    // Non-destructive in-place upgrade from earlier seeded DBs:
    // migrates PG- SKUs -> LX-, backfills counters, preserves sessions/users/orders/carts.
    if (
      seededMeta?.value === true &&
      storedVersion > 0 &&
      storedVersion < CURRENT_SEED_VERSION
    ) {
      const tx = db.transaction(
        ['products', 'orders', 'settings', 'meta'],
        'readwrite',
      );
      const productStore = tx.objectStore('products');
      const orderStore = tx.objectStore('orders');
      const settingsStore = tx.objectStore('settings');
      const metaStore = tx.objectStore('meta');
      const [allProducts, allOrders, existingSettings] = await Promise.all([
        productStore.getAll(),
        orderStore.getAll(),
        settingsStore.get('default'),
      ]);

      for (const product of allProducts) {
        if (product.sku.startsWith('PG-')) {
          await productStore.put({
            ...product,
            sku: `LX-${product.sku.slice(3)}`,
          });
        }
      }

      for (const order of allOrders) {
        const needsBackfill =
          !order.paymentStatus || !Array.isArray(order.statusHistory);
        if (needsBackfill) {
          await orderStore.put({
            ...order,
            paymentStatus:
              order.paymentStatus ??
              (order.status === 'delivered'
                ? 'paid'
                : order.status === 'cancelled' || order.status === 'returned'
                  ? 'refunded'
                  : 'unpaid'),
            statusHistory:
              Array.isArray(order.statusHistory) && order.statusHistory.length > 0
                ? order.statusHistory
                : [
                    {
                      status: order.status,
                      changedAt: order.createdAt,
                      changedByRole: 'system',
                    },
                  ],
          });
        }
      }

      if (existingSettings) {
        const defaults = buildDefaultStoreSettings(existingSettings.updatedAt);
        await settingsStore.put({
          ...defaults,
          ...existingSettings,
          shippingMethods:
            existingSettings.shippingMethods ?? defaults.shippingMethods,
          enabledPaymentMethods:
            existingSettings.enabledPaymentMethods ??
            defaults.enabledPaymentMethods,
          freeShippingThreshold:
            existingSettings.freeShippingThreshold ??
            defaults.freeShippingThreshold,
          defaultLowStockThreshold:
            existingSettings.defaultLowStockThreshold ??
            defaults.defaultLowStockThreshold,
          vatRate: existingSettings.vatRate ?? defaults.vatRate,
          id: 'default',
        });
      }

      if (typeof nextInternalCodeMeta?.value !== 'number') {
        const maxCode = allProducts.reduce(
          (max, p) =>
            typeof p.internalCode === 'number' && p.internalCode > max
              ? p.internalCode
              : max,
          999,
        );
        await metaStore.put({
          key: 'nextInternalCode',
          value: Math.max(1000, maxCode + 1),
        });
      }

      if (typeof nextOrderNumberMeta?.value !== 'number') {
        const orderKeys = allOrders.map((o) => o.id);
        await metaStore.put({
          key: 'nextOrderNumber',
          value: Math.max(10001, computeMaxOrderNum(orderKeys) + 1),
        });
      }

      await metaStore.put({
        key: 'seedVersion',
        value: CURRENT_SEED_VERSION,
      });
      await tx.done;
      return;
    }

    const nowMs = Date.now();
    const products = buildSeedProducts(nowMs);
    const users = await buildSeedUsers(nowMs);
    const addresses = buildSeedAddresses(users, nowMs);
    const coupons = buildSeedCoupons(nowMs);
    const orders = buildSeedOrders(products, users, nowMs);
    const reviews = buildSeedReviews(products, users, nowMs);

    // Reflect approved seeded review ratings onto products
    const approvedByProd = new Map<string, ProductReview[]>();
    for (const r of reviews) {
      if (r.status !== 'approved') continue;
      const list = approvedByProd.get(r.productId) ?? [];
      list.push(r);
      approvedByProd.set(r.productId, list);
    }
    for (const prod of products) {
      const revs = approvedByProd.get(prod.id);
      if (revs && revs.length > 0) {
        prod.reviewCount = revs.length;
        prod.ratingAvg =
          Math.round(
            (revs.reduce((s, r) => s + r.rating, 0) / revs.length) * 10,
          ) / 10;
      }
    }

    const tx = db.transaction(
      [
        'categories',
        'brands',
        'products',
        'users',
        'sessions',
        'addresses',
        'coupons',
        'orders',
        'reviews',
        'settings',
        'meta',
      ],
      'readwrite',
    );

    await Promise.all([
      tx.objectStore('categories').clear(),
      tx.objectStore('brands').clear(),
      tx.objectStore('products').clear(),
      tx.objectStore('users').clear(),
      tx.objectStore('sessions').clear(),
      tx.objectStore('addresses').clear(),
      tx.objectStore('coupons').clear(),
      tx.objectStore('orders').clear(),
      tx.objectStore('reviews').clear(),
      tx.objectStore('settings').clear(),
    ]);

    const ops: Promise<unknown>[] = [];

    for (const [idx, cat] of SEED_CATEGORIES.entries()) {
      ops.push(tx.objectStore('categories').put({ ...cat, order: idx }));
    }
    for (const brand of SEED_BRANDS) {
      ops.push(tx.objectStore('brands').put(brand));
    }
    for (const product of products) {
      ops.push(tx.objectStore('products').put(product));
    }
    for (const user of users) {
      ops.push(tx.objectStore('users').put(user));
    }
    for (const address of addresses) {
      ops.push(tx.objectStore('addresses').put(address));
    }
    for (const coupon of coupons) {
      ops.push(tx.objectStore('coupons').put(coupon));
    }
    for (const order of orders) {
      ops.push(tx.objectStore('orders').put(order));
    }
    for (const review of reviews) {
      ops.push(tx.objectStore('reviews').put(review));
    }
    ops.push(
      tx.objectStore('settings').put({
        id: 'default',
        ...buildDefaultStoreSettings(new Date(nowMs).toISOString()),
      }),
    );

    ops.push(tx.objectStore('meta').put({ key: 'seeded', value: true }));
    ops.push(
      tx.objectStore('meta').put({
        key: 'seedVersion',
        value: CURRENT_SEED_VERSION,
      }),
    );
    ops.push(tx.objectStore('meta').put({ key: 'seededAt', value: nowMs }));
    ops.push(
      tx.objectStore('meta').put({
        key: 'nextInternalCode',
        value: 1000 + products.length,
      }),
    );
    ops.push(
      tx.objectStore('meta').put({
        key: 'nextOrderNumber',
        value: 10001 + orders.length,
      }),
    );

    await Promise.all(ops);
    await tx.done;
  })().finally(() => {
    seedingPromise = null;
  });

  return seedingPromise;
}
