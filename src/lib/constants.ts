import type {
  LocalizedString,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ShippingMethod,
  ShippingMethodConfig,
} from '../services/types';

export type RegionOption = {
  id: string;
  name: LocalizedString;
  shippingCost: number;
  freeAbove?: number;
};

export const REGIONS: RegionOption[] = [
  {
    id: 'yerevan',
    name: { hy: 'Երևան', ru: 'Ереван' },
    shippingCost: 1000,
    freeAbove: 50000,
  },
  {
    id: 'kotayk',
    name: { hy: 'Կոտայք', ru: 'Котайк' },
    shippingCost: 2000,
  },
  {
    id: 'ararat',
    name: { hy: 'Արարատ', ru: 'Арарат' },
    shippingCost: 2000,
  },
  {
    id: 'armavir',
    name: { hy: 'Արմավիր', ru: 'Армавир' },
    shippingCost: 2000,
  },
  {
    id: 'aragatsotn',
    name: { hy: 'Արագածոտն', ru: 'Арагацотн' },
    shippingCost: 2200,
  },
  {
    id: 'gegharkunik',
    name: { hy: 'Գեղարքունիք', ru: 'Гегаркуник' },
    shippingCost: 2500,
  },
  {
    id: 'lori',
    name: { hy: 'Լոռի', ru: 'Лори' },
    shippingCost: 2500,
  },
  {
    id: 'shirak',
    name: { hy: 'Շիրակ', ru: 'Ширак' },
    shippingCost: 2500,
  },
  {
    id: 'tavush',
    name: { hy: 'Տավուշ', ru: 'Тавуш' },
    shippingCost: 2800,
  },
  {
    id: 'vayots_dzor',
    name: { hy: 'Վայոց Ձոր', ru: 'Вайоц Дзор' },
    shippingCost: 2800,
  },
  {
    id: 'syunik',
    name: { hy: 'Սյունիք', ru: 'Сюник' },
    shippingCost: 3000,
  },
];

export type OrderStatusConfig = {
  value: OrderStatus;
  label: LocalizedString;
  colorClass: string;
};

export const ORDER_STATUSES: Record<OrderStatus, OrderStatusConfig> = {
  new: {
    value: 'new',
    label: { hy: 'Նոր պատվեր', ru: 'Новый заказ' },
    colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-100',
  },
  confirmed: {
    value: 'confirmed',
    label: { hy: 'Հաստատված', ru: 'Подтверждён' },
    colorClass: 'bg-status-info/10 text-lumex-info-text border-status-info/25',
  },
  packed: {
    value: 'packed',
    label: { hy: 'Փաթեթավորված', ru: 'Упакован' },
    colorClass: 'bg-status-warning/15 text-lumex-warning-text border-status-warning/25',
  },
  shipped: {
    value: 'shipped',
    label: { hy: 'Ուղարկված', ru: 'Отправлен' },
    colorClass: 'bg-status-warning/15 text-lumex-warning-text border-status-warning/25',
  },
  delivered: {
    value: 'delivered',
    label: { hy: 'Առաքված', ru: 'Доставлен' },
    colorClass: 'bg-emerald-100 text-emerald-800 border-emerald-100',
  },
  cancelled: {
    value: 'cancelled',
    label: { hy: 'Չեղարկված', ru: 'Отменён' },
    colorClass: 'bg-status-danger/10 text-lumex-error-text border-status-danger/25',
  },
  returned: {
    value: 'returned',
    label: { hy: 'Վերադարձված', ru: 'Возвращён' },
    colorClass: 'bg-surface-muted text-ink-muted border-border-subtle',
  },
};

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'packed', 'cancelled'],
  confirmed: ['packed', 'shipped', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
};

export const PAYMENT_STATUSES: Record<
  PaymentStatus,
  { value: PaymentStatus; label: LocalizedString; colorClass: string }
> = {
  unpaid: {
    value: 'unpaid',
    label: { hy: 'Չվճարված', ru: 'Не оплачен' },
    colorClass: 'bg-status-warning/15 text-lumex-warning-text border-status-warning/25',
  },
  paid: {
    value: 'paid',
    label: { hy: 'Վճարված', ru: 'Оплачен' },
    colorClass: 'bg-emerald-100 text-emerald-800 border-emerald-100',
  },
  refunded: {
    value: 'refunded',
    label: { hy: 'Վերադարձված', ru: 'Возврат средств' },
    colorClass: 'bg-surface-muted text-ink-muted border-border-subtle',
  },
};

export const PAYMENT_METHODS: {
  id: PaymentMethod;
  label: LocalizedString;
  description: LocalizedString;
  isOnline?: boolean;
}[] = [
  {
    id: 'cash_on_delivery',
    label: { hy: 'Կանխիկ առաքման ժամանակ', ru: 'Наличными при доставке' },
    description: {
      hy: 'Վճարում առաքիչին կամ ստացման կետում',
      ru: 'Оплата курьеру или в пункте выдачи',
    },
  },
  {
    id: 'card_on_delivery',
    label: { hy: 'Քարտով առաքման ժամանակ', ru: 'Картой при получении' },
    description: {
      hy: 'POS-տերմինալով առաքիչին կամ խանութում',
      ru: 'Через POS-терминал курьеру или в магазине',
    },
  },
  {
    id: 'idram',
    label: { hy: 'Idram առցանց վճարում', ru: 'Онлайн-оплата Idram' },
    description: {
      hy: 'Արագ և անվտանգ վճարում Idram դրամապանակով',
      ru: 'Быстрая оплата через кошелёк Idram',
    },
    isOnline: true,
  },
  {
    id: 'telcell',
    label: { hy: 'Telcell Wallet', ru: 'Telcell Wallet' },
    description: {
      hy: 'Առցանց վճարում Telcell հավելվածով',
      ru: 'Онлайн-оплата через приложение Telcell',
    },
    isOnline: true,
  },
  {
    id: 'arca_online',
    label: { hy: 'ArCa / Visa / Mastercard', ru: 'ArCa / Visa / Mastercard' },
    description: {
      hy: 'Անվտանգ բանկային քարտով առցանց վճարում',
      ru: 'Безопасная онлайн-оплата банковской картой',
    },
    isOnline: true,
  },
  {
    id: 'bank_transfer',
    label: { hy: 'Բանկային փոխանցում', ru: 'Банковский перевод' },
    description: {
      hy: 'Իրավաբանական և ֆիզիկական անձանց համար',
      ru: 'Для юридических и физических лиц',
    },
  },
];

export const DEFAULT_SHIPPING_METHODS: ShippingMethodConfig[] = [
  {
    id: 'yerevan_courier',
    enabled: true,
    cost: 1000,
    freeAbove: 50000,
    eta: { hy: 'Երևանում 1–24 ժամ', ru: 'По Еревану 1–24 часа' },
    transitDays: { min: 0, max: 1 },
    cutoffTime: '17:00',
  },
  {
    id: 'regions_courier',
    enabled: true,
    cost: 2500,
    freeAbove: 100000,
    eta: { hy: 'Մարզերում 1–3 աշխ․ օր', ru: 'По регионам 1–3 раб. дня' },
    transitDays: { min: 1, max: 3 },
    regionTransitDays: {},
    cutoffTime: '17:00',
  },
  {
    id: 'pickup',
    enabled: true,
    cost: 0,
    eta: { hy: 'Այսօր (Արշակունյաց 48)', ru: 'Сегодня (пр. Аршакуняц 48)' },
    transitDays: { min: 0, max: 0 },
    pickupReadyDays: { min: 0, max: 0 },
  },
];

export const SHIPPING_METHODS: {
  id: ShippingMethod;
  label: LocalizedString;
  description: LocalizedString;
}[] = [
  {
    id: 'yerevan_courier',
    label: { hy: 'Առաքում Երևանում', ru: 'Курьер по Еревану' },
    description: {
      hy: '1–24 ժամվա ընթացքում · Անվճար 50 000 ֏-ից',
      ru: 'В течение 1–24 часов · Бесплатно от 50 000 ֏',
    },
  },
  {
    id: 'regions_courier',
    label: { hy: 'Առաքում ՀՀ մարզեր', ru: 'Доставка в регионы РА' },
    description: {
      hy: '1–3 աշխատանքային օրվա ընթացքում',
      ru: 'В течение 1–3 рабочих дней',
    },
  },
  {
    id: 'pickup',
    label: { hy: 'Ինքնաառաքում խանութից', ru: 'Самовывоз из магазина' },
    description: {
      hy: 'Անվճար վերցնում Երևանի պահեստ-խանութից',
      ru: 'Бесплатный самовывоз со склада в Ереване',
    },
  },
];

export function isCourierMethod(method: ShippingMethod): boolean {
  return (
    method === 'yerevan_courier' ||
    method === 'regions_courier' ||
    method === 'courier'
  );
}

export const CATEGORY_SEED_SLUGS = [
  'drills-drivers',
  'hammer-drills',
  'angle-grinders',
  'cordless-screwdrivers',
  'circular-saws',
  'jigsaws',
  'measuring-laser',
  'hand-tools',
  'wrenches-pliers',
  'welding-equipment',
  'air-compressors',
  'pressure-washers',
  'sanders-polishers',
  'routers-planers',
  'generators',
  'ladders-scaffolding',
  'safety-gear',
  'tool-storage',
  'garden-power-tools',
  'consumables-bits',
] as const;
