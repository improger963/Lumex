import type {
  LocalizedString,
  OrderStatus,
  PaymentMethod,
  ShippingMethod,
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
    colorClass: 'bg-lumex-mint-soft text-lumex-mint-deep border-lumex-mint/35',
  },
  confirmed: {
    value: 'confirmed',
    label: { hy: 'Հաստատված', ru: 'Подтверждён' },
    colorClass: 'bg-lumex-info/15 text-[#255975] border-lumex-info/35',
  },
  shipped: {
    value: 'shipped',
    label: { hy: 'Ուղարկված', ru: 'Отправлен' },
    colorClass: 'bg-lumex-warning/15 text-[#924D03] border-lumex-warning/35',
  },
  delivered: {
    value: 'delivered',
    label: { hy: 'Առաքված', ru: 'Доставлен' },
    colorClass: 'bg-lumex-success/15 text-[#2E6B49] border-lumex-success/35',
  },
  cancelled: {
    value: 'cancelled',
    label: { hy: 'Չեղարկված', ru: 'Отменён' },
    colorClass: 'bg-lumex-error/15 text-[#8A2B22] border-lumex-error/35',
  },
};

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export const PAYMENT_METHODS: {
  id: PaymentMethod;
  label: LocalizedString;
  description: LocalizedString;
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
    id: 'bank_transfer',
    label: { hy: 'Բանկային փոխանցում', ru: 'Банковский перевод' },
    description: {
      hy: 'Իրավաբանական և ֆիզիկական անձանց համար',
      ru: 'Для юридических и физических лиц',
    },
  },
];

export const SHIPPING_METHODS: {
  id: ShippingMethod;
  label: LocalizedString;
  description: LocalizedString;
}[] = [
  {
    id: 'courier',
    label: { hy: 'Առաքում հասցեով', ru: 'Курьерская доставка' },
    description: {
      hy: 'Երևանում 1–24 ժամ, մարզերում 1–3 աշխ․ օր',
      ru: 'По Еревану 1–24 часа, по регионам 1–3 раб. дня',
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
