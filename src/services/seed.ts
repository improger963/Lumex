import { REGIONS } from '../lib/constants';
import { getDb } from './db';
import type {
  Brand,
  Category,
  Coupon,
  LocalizedString,
  Order,
  OrderStatus,
  Product,
  ProductSpec,
  StoredUser,
} from './types';

const SEED_CATEGORIES: Category[] = [
  { id: 'cat-1', slug: 'drills-drivers', name: { hy: 'Գայլիկոնիչներ և դռելներ', ru: 'Дрели и ударные дрели' }, parentId: null },
  { id: 'cat-2', slug: 'hammer-drills', name: { hy: 'Պերֆորատորներ', ru: 'Перфораторы' }, parentId: null },
  { id: 'cat-3', slug: 'angle-grinders', name: { hy: 'Անկյունային հղկող մեքենաներ', ru: 'Угловые шлифмашины (УШМ)' }, parentId: null },
  { id: 'cat-4', slug: 'cordless-screwdrivers', name: { hy: 'Անլար պտուտակադարձիչներ', ru: 'Аккумуляторные шуруповёрты' }, parentId: null },
  { id: 'cat-5', slug: 'circular-saws', name: { hy: 'Սկավառակային սղոցներ', ru: 'Циркулярные пилы' }, parentId: null },
  { id: 'cat-6', slug: 'jigsaws', name: { hy: 'Էլեկտրական լոբզիկներ', ru: 'Электролобзики' }, parentId: null },
  { id: 'cat-7', slug: 'measuring-laser', name: { hy: 'Լազերային և չափիչ սարքեր', ru: 'Лазерный и измерительный инструмент' }, parentId: null },
  { id: 'cat-8', slug: 'hand-tools', name: { hy: 'Ձեռքի գործիքներ', ru: 'Ручной инструмент' }, parentId: null },
  { id: 'cat-9', slug: 'wrenches-pliers', name: { hy: 'Բանալիներ և հարթաշուրթեր', ru: 'Ключи и плоскогубцы' }, parentId: null },
  { id: 'cat-10', slug: 'welding-equipment', name: { hy: 'Եռակցման սարքեր', ru: 'Сварочное оборудование' }, parentId: null },
  { id: 'cat-11', slug: 'air-compressors', name: { hy: 'Օդային կոմպրեսորներ', ru: 'Воздушные компрессоры' }, parentId: null },
  { id: 'cat-12', slug: 'pressure-washers', name: { hy: 'Բարձր ճնշման լվացող սարքեր', ru: 'Мойки высокого давления' }, parentId: null },
  { id: 'cat-13', slug: 'sanders-polishers', name: { hy: 'Հղկող և փայլեցնող մեքենաներ', ru: 'Шлифовальные и полировальные машины' }, parentId: null },
  { id: 'cat-14', slug: 'routers-planers', name: { hy: 'Ֆրեզերներ և ռանդաներ', ru: 'Фрезеры и рубанки' }, parentId: null },
  { id: 'cat-15', slug: 'generators', name: { hy: 'Գեներատորներ', ru: 'Генераторы' }, parentId: null },
  { id: 'cat-16', slug: 'ladders-scaffolding', name: { hy: 'Աստիճաններ և փայտամածներ', ru: 'Лестницы и стремянки' }, parentId: null },
  { id: 'cat-17', slug: 'safety-gear', name: { hy: 'Պաշտպանիչ հանդերձանք', ru: 'Средства индивидуальной защиты' }, parentId: null },
  { id: 'cat-18', slug: 'tool-storage', name: { hy: 'Գործիքների պահեստավորում', ru: 'Системы хранения инструмента' }, parentId: null },
  { id: 'cat-19', slug: 'garden-power-tools', name: { hy: 'Այգեգործական տեխնիկա', ru: 'Садовая техника' }, parentId: null },
  { id: 'cat-20', slug: 'consumables-bits', name: { hy: 'Ծախսվող նյութեր և գայլիկոններ', ru: 'Расходные материалы и оснастка' }, parentId: null },
];

const SEED_BRANDS: Brand[] = [
  { id: 'brand-1', slug: 'bosch', name: 'BOSCH' },
  { id: 'brand-2', slug: 'makita', name: 'MAKITA' },
  { id: 'brand-3', slug: 'dewalt', name: 'DEWALT' },
  { id: 'brand-4', slug: 'milwaukee', name: 'MILWAUKEE' },
  { id: 'brand-5', slug: 'knipex', name: 'KNIPEX' },
  { id: 'brand-6', slug: 'stanley', name: 'STANLEY' },
  { id: 'brand-7', slug: 'black-decker', name: 'BLACK+DECKER' },
  { id: 'brand-8', slug: 'hilti', name: 'HILTI' },
  { id: 'brand-9', slug: 'metabo', name: 'METABO' },
  { id: 'brand-10', slug: 'ryobi', name: 'RYOBI' },
  { id: 'brand-11', slug: 'wera', name: 'WERA' },
  { id: 'brand-12', slug: 'festool', name: 'FESTOOL' },
  { id: 'brand-13', slug: 'husqvarna', name: 'HUSQVARNA' },
  { id: 'brand-14', slug: 'gardena', name: 'GARDENA' },
  { id: 'brand-15', slug: 'karcher', name: 'KARCHER' },
];

const CATEGORY_TOOL_TEMPLATES: Record<
  string,
  { hy: string; ru: string; basePrice: number }
> = {
  'cat-1': { hy: 'Հարվածային դռել', ru: 'Ударная дрель', basePrice: 38000 },
  'cat-2': { hy: 'SDS-Plus պերֆորատոր', ru: 'Перфоратор SDS-Plus', basePrice: 72000 },
  'cat-3': { hy: 'Անկյունային հղկիչ 125 մմ', ru: 'Угловая шлифмашина 125 мм', basePrice: 42000 },
  'cat-4': { hy: 'Անլար պտուտակադարձիչ 18V', ru: 'Аккумуляторный шуруповёрт 18В', basePrice: 58000 },
  'cat-5': { hy: 'Սկավառակային սղոց 190 մմ', ru: 'Дисковая пила 190 мм', basePrice: 69000 },
  'cat-6': { hy: 'Էլեկտրական լոբզիկ', ru: 'Электрический лобзик', basePrice: 44000 },
  'cat-7': { hy: 'Լազերային հարթաչափ 360°', ru: 'Лазерный нивелир 360°', basePrice: 54000 },
  'cat-8': { hy: 'Մասնագիտական ձեռքի հավաքածու', ru: 'Набор ручного инструмента', basePrice: 24000 },
  'cat-9': { hy: 'Դիէլեկտրիկ հարթաշուրթ', ru: 'Диэлектрические пассатижи', basePrice: 14500 },
  'cat-10': { hy: 'Ինվերտորային եռակցման սարք', ru: 'Инверторный сварочный аппарат', basePrice: 88000 },
  'cat-11': { hy: 'Պորշենային կոմպրեսոր 50լ', ru: 'Поршневой компрессор 50л', basePrice: 115000 },
  'cat-12': { hy: 'Բարձր ճնշման լվացող սարք', ru: 'Аппарат высокого давления', basePrice: 92000 },
  'cat-13': { hy: 'Էքսցենտրիկ հղկող մեքենա', ru: 'Эксцентриковая шлифмашина', basePrice: 47000 },
  'cat-14': { hy: 'Ուղղահայաց ֆրեզեր', ru: 'Вертикальный фрезер', basePrice: 78000 },
  'cat-15': { hy: 'Բենզինային գեներատոր 3.5 կՎտ', ru: 'Бензиновый генератор 3.5 кВт', basePrice: 185000 },
  'cat-16': { hy: 'Ալյումինե տրանսֆորմեր աստիճան', ru: 'Алюминиевая лестница-трансформер', basePrice: 46000 },
  'cat-17': { hy: 'Շինարարական պաշտպանիչ սաղավարտ և ակնոց', ru: 'Защитная каска и очки', basePrice: 8500 },
  'cat-18': { hy: 'Մոդուլային գործիքների արկղ', ru: 'Модульный кейс для инструмента', basePrice: 29000 },
  'cat-19': { hy: 'Անլար խոտհնձիչ', ru: 'Аккумуляторный триммер', basePrice: 64000 },
  'cat-20': { hy: 'Տիտանապատ գայլիկոնների հավաքածու', ru: 'Набор свёрл с титановым покрытием', basePrice: 6500 },
};

const SERIES_CODES = ['PRO', 'MAX', 'HD', 'XR', 'LXT', 'GSR', 'TE', 'M18', 'V20', 'EX'];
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
    const price = Math.max(3000, Math.min(250000, rawPrice));
    const hasDiscount = i % 4 === 0;
    const oldPrice = hasDiscount
      ? Math.round((price * 1.18) / 500) * 500
      : undefined;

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
      price,
      oldPrice,
      categoryId: category.id,
      brandId: brand.id,
      images,
      specs,
      stock,
      sku: `PG-${1000 + num}`,
      active,
      createdAt,
    });
  }

  return products;
}

function buildSeedUsers(nowMs: number): StoredUser[] {
  const baseUsers: Omit<StoredUser, 'createdAt'>[] = [
    {
      id: 'user-admin',
      name: 'Արամ Հակոբյան',
      email: 'admin@lumex.am',
      phone: '+37491000001',
      role: 'admin',
      passwordHash: 'admin123',
    },
    {
      id: 'user-manager',
      name: 'Աննա Մկրտչյան',
      email: 'manager@lumex.am',
      phone: '+37491000002',
      role: 'manager',
      passwordHash: 'manager123',
    },
    {
      id: 'user-3',
      name: 'Դավիթ Սարգսյան',
      email: 'customer1@lumex.am',
      phone: '+37493112233',
      role: 'customer',
      passwordHash: 'customer123',
    },
    {
      id: 'user-4',
      name: 'Գևորգ Պետրոսյան',
      email: 'customer2@lumex.am',
      phone: '+37494223344',
      role: 'customer',
      passwordHash: 'customer123',
    },
    {
      id: 'user-5',
      name: 'Հայկ Գրիգորյան',
      email: 'customer3@lumex.am',
      phone: '+37499334455',
      role: 'customer',
      passwordHash: 'customer123',
    },
    {
      id: 'user-6',
      name: 'Տիգրան Ավետիսյան',
      email: 'customer4@lumex.am',
      phone: '+37477445566',
      role: 'customer',
      passwordHash: 'customer123',
    },
    {
      id: 'user-7',
      name: 'Վահե Հովհաննիսյան',
      email: 'customer5@lumex.am',
      phone: '+37491556677',
      role: 'customer',
      passwordHash: 'customer123',
    },
    {
      id: 'user-8',
      name: 'Սամվել Կարապետյան',
      email: 'customer6@lumex.am',
      phone: '+37496667788',
      role: 'customer',
      passwordHash: 'customer123',
    },
    {
      id: 'user-9',
      name: 'Նարեկ Մանուկյան',
      email: 'customer7@lumex.am',
      phone: '+37498778899',
      role: 'customer',
      passwordHash: 'customer123',
    },
    {
      id: 'user-10',
      name: 'Արտակ Բաղդասարյան',
      email: 'customer8@lumex.am',
      phone: '+37455889900',
      role: 'customer',
      passwordHash: 'customer123',
    },
  ];

  return baseUsers.map((u, idx) => ({
    ...u,
    createdAt: new Date(
      nowMs - (120 - idx * 9) * 24 * 60 * 60 * 1000,
    ).toISOString(),
  }));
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
    const method = i % 5 === 0 ? 'pickup' : 'courier';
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

    orders.push({
      id: `ORD-${10001 + i}`,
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
      subtotal,
      discount,
      total,
      couponCode: discount > 0 ? 'WELCOME10' : undefined,
      status,
      createdAt,
    });
  }

  return orders.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

const CURRENT_SEED_VERSION = 2;

let seedingPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedingPromise) return seedingPromise;

  seedingPromise = (async () => {
    const db = await getDb();
    const [seededMeta, versionMeta] = await Promise.all([
      db.get('meta', 'seeded'),
      db.get('meta', 'seedVersion'),
    ]);

    const storedVersion =
      typeof versionMeta?.value === 'number' ? versionMeta.value : 0;

    if (seededMeta?.value === true && storedVersion >= CURRENT_SEED_VERSION) {
      return;
    }

    const nowMs = Date.now();
    const products = buildSeedProducts(nowMs);
    const users = buildSeedUsers(nowMs);
    const coupons = buildSeedCoupons(nowMs);
    const orders = buildSeedOrders(products, users, nowMs);

    const tx = db.transaction(
      [
        'categories',
        'brands',
        'products',
        'users',
        'coupons',
        'orders',
        'meta',
      ],
      'readwrite',
    );

    await Promise.all([
      tx.objectStore('categories').clear(),
      tx.objectStore('brands').clear(),
      tx.objectStore('products').clear(),
      tx.objectStore('users').clear(),
      tx.objectStore('coupons').clear(),
      tx.objectStore('orders').clear(),
    ]);

    const ops: Promise<unknown>[] = [];

    for (const cat of SEED_CATEGORIES) {
      ops.push(tx.objectStore('categories').put(cat));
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
    for (const coupon of coupons) {
      ops.push(tx.objectStore('coupons').put(coupon));
    }
    for (const order of orders) {
      ops.push(tx.objectStore('orders').put(order));
    }

    ops.push(tx.objectStore('meta').put({ key: 'seeded', value: true }));
    ops.push(
      tx.objectStore('meta').put({
        key: 'seedVersion',
        value: CURRENT_SEED_VERSION,
      }),
    );
    ops.push(tx.objectStore('meta').put({ key: 'seededAt', value: nowMs }));

    await Promise.all(ops);
    await tx.done;
  })().finally(() => {
    seedingPromise = null;
  });

  return seedingPromise;
}
