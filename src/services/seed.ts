import {
  DEFAULT_SHIPPING_METHODS,
  PAYMENT_METHODS,
  REGIONS,
} from '../lib/constants';
import { getDefaultDeliverySettings } from '../lib/delivery';
import { markStage } from '../lib/perfStages';
import {
  computeDiscountedPrice,
  computeIncludedVat,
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
  NotificationTemplate,
  Order,
  OrderStatus,
  Product,
  ProductAvailabilityType,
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
      hy: 'Լույս քո աշխատանքին',
      ru: 'Свет твоей работе',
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
    communication: {
      telegram: {
        enabled: true,
        username: 'lumex_am',
      },
      viber: {
        enabled: true,
        number: '+37410554433',
      },
      whatsapp: {
        enabled: true,
        number: '+37410554433',
      },
      defaultGreeting: {
        hy: 'Բարև Ձեզ, LUMEX։ Կցանկանայի խորհրդակցել գործիքների ընտրության վերաբերյալ։',
        ru: 'Здравствуйте, LUMEX! Хотел(а) бы проконсультироваться по выбору инструмента.',
      },
      businessHours: {
        start: '09:00',
        end: '19:00',
        workDays: [1, 2, 3, 4, 5, 6],
        timezone: 'Asia/Yerevan',
      },
    },
    defaultMarkupPercent: 50,
    delivery: getDefaultDeliverySettings(),
    updatedAt: nowIso,
  };
}

export function buildDefaultNotificationTemplates(
  nowIso = new Date().toISOString(),
): NotificationTemplate[] {
  return [
    {
      key: 'order_new',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — Ձեր {{orderId}} պատվերը գրանցված է',
        ru: 'LUMEX — Ваш заказ {{orderId}} оформлен',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերն ընդունվել է։ Ընդհանուր գումարը՝ {{total}}։ Կարգավիճակը՝ {{status}}։ Հետևել պատվերին՝ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Ваш заказ {{orderId}} принят в обработку. Сумма: {{total}}. Статус: {{status}}. Отследить заказ: {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերն ընդունված է ({{total}})։ Հետևել՝ {{trackingUrl}}',
        ru: 'LUMEX: Заказ {{orderId}} принят ({{total}}). Отследить: {{trackingUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'order_confirmed',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերը հաստատված է',
        ru: 'LUMEX — Заказ {{orderId}} подтверждён',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերը ({{total}}) հաստատվել է և պատրաստվում է փաթեթավորման։ Հետևել՝ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Ваш заказ {{orderId}} ({{total}}) подтверждён и передан на сборку. Отследить: {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերը հաստատված է։ Մանրամասներ՝ {{trackingUrl}}',
        ru: 'LUMEX: Заказ {{orderId}} подтверждён. Подробнее: {{trackingUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'order_packed',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերը փաթեթավորված է',
        ru: 'LUMEX — Заказ {{orderId}} упакован',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերը ({{total}}) փաթեթավորված է և պատրաստ է առաքման փոխանցելուն։ Հետևել՝ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Заказ {{orderId}} ({{total}}) упакован и готов к передаче в доставку. Отследить: {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերը փաթեթավորված է և պատրաստ է ուղարկման։ {{trackingUrl}}',
        ru: 'LUMEX: Заказ {{orderId}} упакован и готов к отправке. {{trackingUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'order_shipped',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերն ուղարկված է',
        ru: 'LUMEX — Заказ {{orderId}} отправлен',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերը ({{total}}) փոխանցված է առաքման և արդեն ճանապարհին է։ Հետևել՝ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Ваш заказ {{orderId}} ({{total}}) передан в доставку и уже в пути. Отследить: {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերը ճանապարհին է ({{total}})։ {{trackingUrl}}',
        ru: 'LUMEX: Заказ {{orderId}} в пути ({{total}}). Отследить: {{trackingUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'order_delivered',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերն առաքված է',
        ru: 'LUMEX — Заказ {{orderId}} доставлен',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերը ({{total}}) հաջողությամբ առաքվել է։ Շնորհակալություն LUMEX-ից գնում կատարելու համար։ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Заказ {{orderId}} ({{total}}) успешно доставлен. Спасибо за покупку в LUMEX! {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերն առաքված է։ Շնորհակալություն LUMEX-ից գնում կատարելու համար։',
        ru: 'LUMEX: Заказ {{orderId}} доставлен. Спасибо за покупку в LUMEX!',
      },
      updatedAt: nowIso,
    },
    {
      key: 'order_cancelled',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերը չեղարկված է',
        ru: 'LUMEX — Заказ {{orderId}} отменён',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերը ({{total}}) չեղարկված է։ Հարցերի դեպքում կապ հաստատեք մեզ հետ։ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Ваш заказ {{orderId}} ({{total}}) отменён. При наличии вопросов свяжитесь с нами. {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերը չեղարկված է։ {{trackingUrl}}',
        ru: 'LUMEX: Заказ {{orderId}} отменён. {{trackingUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'order_returned',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերի վերադարձը ձևակերպված է',
        ru: 'LUMEX — Возврат по заказу {{orderId}} оформлен',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերի ({{total}}) վերադարձը ձևակերպված է։ Մանրամասներ՝ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Возврат по заказу {{orderId}} ({{total}}) оформлен. Детали: {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերի վերադարձը ձևակերպված է։ {{trackingUrl}}',
        ru: 'LUMEX: Возврат по заказу {{orderId}} оформлен. {{trackingUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'order_delivery_updated',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերի առաքման ժամկետը թարմացվել է',
        ru: 'LUMEX — Срок доставки по заказу {{orderId}} обновлён',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր {{orderId}} պատվերի առաքման նոր ժամկետն է՝ {{promisedRange}}։ Պատճառ՝ {{reason}}։ Մանրամասներ՝ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Новый срок доставки по заказу {{orderId}}: {{promisedRange}}. Причина: {{reason}}. Подробнее: {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվեր — առաքում՝ {{promisedRange}}։ {{trackingUrl}}',
        ru: 'LUMEX: Заказ {{orderId}} — доставка {{promisedRange}}. {{trackingUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'payment_received',
      eventGroup: 'payments',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերի վճարումը ստացված է',
        ru: 'LUMEX — Оплата по заказу {{orderId}} получена',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ {{orderId}} պատվերի {{total}} վճարումը հաջողությամբ ստացվել է։ Կարգավիճակը՝ {{status}}։ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Оплата по заказу {{orderId}} на сумму {{total}} успешно получена. Статус: {{status}}. {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերի վճարումը ({{total}}) ստացված է։',
        ru: 'LUMEX: Оплата {{total}} по заказу {{orderId}} получена.',
      },
      updatedAt: nowIso,
    },
    {
      key: 'payment_refunded',
      eventGroup: 'payments',
      emailSubject: {
        hy: 'LUMEX — {{orderId}} պատվերի գումարի վերադարձ',
        ru: 'LUMEX — Возврат средств по заказу {{orderId}}',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ {{orderId}} պատվերի {{total}} գումարի վերադարձը ձևակերպված է։ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Возврат средств ({{total}}) по заказу {{orderId}} оформлен. {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: {{orderId}} պատվերի գումարի վերադարձը ({{total}}) կատարված է։',
        ru: 'LUMEX: Возврат {{total}} по заказу {{orderId}} выполнен.',
      },
      updatedAt: nowIso,
    },
    {
      key: 'back_in_stock',
      eventGroup: 'backInStock',
      emailSubject: {
        hy: 'LUMEX — «{{productName}}» ապրանքը կրկին առկա է',
        ru: 'LUMEX — Товар «{{productName}}» снова в наличии',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր հետաքրքրած «{{productName}}» (SKU: {{sku}}) ապրանքը կրկին առկա է պահեստում։ Դիտել՝ {{productUrl}}',
        ru: 'Здравствуйте, {{customerName}}! Товар «{{productName}}» (SKU: {{sku}}) снова поступил на склад. Перейти: {{productUrl}}',
      },
      smsBody: {
        hy: 'LUMEX: «{{productName}}» ({{sku}}) ապրանքը կրկին առկա է։ {{productUrl}}',
        ru: 'LUMEX: «{{productName}}» ({{sku}}) снова в наличии. {{productUrl}}',
      },
      updatedAt: nowIso,
    },
    {
      key: 'callback_received',
      eventGroup: 'callbacks',
      emailSubject: {
        hy: 'LUMEX — Հետզանգի հայտն ընդունված է',
        ru: 'LUMEX — Заявка на обратный звонок принята',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ձեր հետզանգի հայտն ընդունված է։ Մեր մասնագետը կկապվի Ձեզ հետ աշխատանքային ժամերին։',
        ru: 'Здравствуйте, {{customerName}}! Ваша заявка на обратный звонок принята. Наш специалист свяжется с вами в рабочее время.',
      },
      smsBody: {
        hy: 'LUMEX: Հարգելի {{customerName}}, Ձեր հետզանգի հայտը գրանցված է։ Կկապվենք Ձեզ հետ։',
        ru: 'LUMEX: {{customerName}}, ваша заявка на обратный звонок принята. Мы скоро свяжемся с вами.',
      },
      updatedAt: nowIso,
    },
    {
      key: 'password_reset',
      eventGroup: 'security',
      emailSubject: {
        hy: 'LUMEX — Գաղտնաբառի վերականգնում',
        ru: 'LUMEX — Восстановление пароля',
      },
      emailBody: {
        hy: 'Բարև Ձեզ, {{customerName}}։ Ստացվել է Ձեր LUMEX հաշվի գաղտնաբառի վերականգնման հարցում։ Եթե Դուք չեք ուղարկել այն, անտեսեք այս նամակը։',
        ru: 'Здравствуйте, {{customerName}}! Получен запрос на восстановление пароля вашего аккаунта LUMEX. Если это были не вы, проигнорируйте это письмо.',
      },
      smsBody: {
        hy: 'LUMEX: Ձեր հաշվի համար գրանցվել է գաղտնաբառի վերականգնման հարցում։',
        ru: 'LUMEX: Зафиксирован запрос на восстановление пароля для вашего аккаунта.',
      },
      updatedAt: nowIso,
    },
  ];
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

const SEEDED_PLACEHOLDER_PREFIX = 'https://picsum.photos/seed/';

/**
 * Stable placeholder URLs for seeded products. The render layer recognizes
 * these markers and shows a missing-image state until an administrator supplies
 * SKU-specific photography. Category studio artwork is not product photography.
 * Keep the stored marker format unchanged for existing seed compatibility.
 */
function buildSeedProductImages(categorySlug: string): string[] {
  return [`${SEEDED_PLACEHOLDER_PREFIX}${categorySlug}/800/800`];
}

function hasSeededPlaceholderImages(images: string[] | undefined): boolean {
  return (
    Array.isArray(images) &&
    images.length > 0 &&
    images.every((src) => src.startsWith(SEEDED_PLACEHOLDER_PREFIX))
  );
}

const LEGACY_BOILERPLATE_HY =
  'ինտենսիվ շինարարական և արհեստանոցային աշխատանքների համար։ Հագեցած է գերտաքացումից պաշտպանությամբ և էրգոնոմիկ բռնակով։';

const LEGACY_CATEGORY_NAMES_HY = new Set([
  'Դռելներ և հարվածային դռելներ',
  'Պերֆորատորներ',
  'Սրճաղացներ (Բոլգարկա)',
  'Մարտկոցային շուռուպավյորտներ',
  'Ցիրկուլյար սղոցներ',
  'Լոբզիկներ',
  'Չափիչ և լազերային գործիքներ',
  'Ձեռքի գործիքներ',
  'Բանալիներ և տափաշուրթեր',
  'Եռակցման ապարատներ',
  'Կոմպրեսորներ',
  'Ավտոմոյկա սարքեր',
  'Հղկող մեքենաներ',
  'Ֆրեզերներ և ստրոգալներ',
  'Գեներատորներ',
  'Սանդուղքներ և տրանսֆորմերներ',
  'Պաշտպանիչ հանդերձանք',
  'Գործիքների արկղեր',
  'Այգեգործական գործիքներ',
  'Գայլիկոններ և պարագաներ',
]);

type CategoryCopySpec = {
  introHy: (title: string) => string;
  introRu: (title: string) => string;
  usageHy: string;
  usageRu: string;
  featuresHy: (params: { weightKg: string; powerW: string; specHy?: string }) => string[];
  featuresRu: (params: { weightKg: string; powerW: string; specRu?: string }) => string[];
};

const CATEGORY_COPY_SPECS: Record<string, CategoryCopySpec> = {
  'cat-1': {
    introHy: (t) => `${t}-ը նախատեսված է փայտի, մետաղի, պլաստիկի և շինարարական հիմքերի հորատման համար։`,
    introRu: (t) => `${t} предназначена для сверления древесины, металла, пластика и минеральных оснований.`,
    usageHy: 'Հարմար է վերանորոգման, հավաքման և շինհրապարակի մոնտաժային աշխատանքների համար։',
    usageRu: 'Подходит для ремонтных, сборочных и монтажных работ.',
    featuresHy: ({ powerW, weightKg }) => [
      `Նշված հզորություն՝ ${powerW} Վտ`,
      `Քաշ՝ ${weightKg} կգ՝ հարմար կառավարման համար`,
      'Հարվածային և պտտական ռեժիմների համադրություն՝ տարբեր նյութերի հետ աշխատելու համար',
    ],
    featuresRu: ({ powerW, weightKg }) => [
      `Номинальная мощность: ${powerW} Вт`,
      `Вес: ${weightKg} кг для удобного контроля во время работы`,
      'Поддержка обычного и ударного режима сверления',
    ],
  },
  'cat-2': {
    introHy: (t) => `${t}-ը նախատեսված է բետոնի, քարի և աղյուսի հորատման ու մոնտաժային փորման համար։`,
    introRu: (t) => `${t} предназначен для бурения и монтажных работ по бетону, камню и кирпичу.`,
    usageHy: 'Օգտագործվում է էլեկտրամոնտաժային, ամրացման և շինարարական աշխատանքներում։',
    usageRu: 'Применяется при прокладке коммуникаций, установке крепежа и строительных работах.',
    featuresHy: ({ powerW, weightKg, specHy }) => [
      ...(specHy ? [`Պատրոնի տեսակ՝ ${specHy}`] : []),
      `Նշված հզորություն՝ ${powerW} Վտ`,
      `Քաշ՝ ${weightKg} կգ`,
    ],
    featuresRu: ({ powerW, weightKg, specRu }) => [
      ...(specRu ? [`Тип патрона: ${specRu}`] : []),
      `Мощность: ${powerW} Вт`,
      `Вес: ${weightKg} кг`,
    ],
  },
  'cat-3': {
    introHy: (t) => `${t}-ը նախատեսված է մետաղի, քարի և շինանյութերի կտրման, մաքրման ու հղկման համար։`,
    introRu: (t) => `${t} предназначена для резки, зачистки и шлифовки металла, камня и строительных материалов.`,
    usageHy: 'Կիրառվում է մետաղական կոնստրուկցիաների, սալիկների և երեսպատման դետալների մշակման ժամանակ։',
    usageRu: 'Используется при обработке металлоконструкций, арматуры, плитки и каменных плит.',
    featuresHy: ({ powerW, weightKg, specHy }) => [
      ...(specHy ? [`Սկավառակի տրամագիծ՝ ${specHy}`] : []),
      `Հզորություն՝ ${powerW} Վտ`,
      `Քաշ՝ ${weightKg} կգ`,
    ],
    featuresRu: ({ powerW, weightKg, specRu }) => [
      ...(specRu ? [`Диаметр диска: ${specRu}`] : []),
      `Мощность: ${powerW} Вт`,
      `Вес: ${weightKg} кг`,
    ],
  },
  'cat-4': {
    introHy: (t) => `${t}-ը նախատեսված է պտուտակների ձգման, հանման և թեթև հորատման աշխատանքների համար՝ առանց ցանցային լարի։`,
    introRu: (t) => `${t} предназначен для закручивания крепежа, сборки и сверления без привязки к электросети.`,
    usageHy: 'Հարմար է կահույքի հավաքման, ներքին հարդարման և բարձրության վրա կատարվող մոնտաժի համար։',
    usageRu: 'Удобен для сборки мебели, внутренней отделки и монтажных задач на объектах без розетки.',
    featuresHy: ({ weightKg, specHy }) => [
      ...(specHy ? [`Սնուցման լարում՝ ${specHy}`] : []),
      'Մարտկոցային սնուցում՝ աշխատանքային տարածքում ազատ տեղաշարժի համար',
      `Թեթև կառուցվածք՝ ${weightKg} կգ`,
    ],
    featuresRu: ({ weightKg, specRu }) => [
      ...(specRu ? [`Напряжение аккумулятора: ${specRu}`] : []),
      'Автономная работа от аккумулятора в труднодоступных местах',
      `Вес: ${weightKg} кг`,
    ],
  },
  'cat-5': {
    introHy: (t) => `${t}-ը նախատեսված է փայտանյութի, նրբատախտակի և սալիկային նյութերի ուղիղ ու անկյունային կտրման համար։`,
    introRu: (t) => `${t} предназначена для прямолинейного и косого распила древесины, фанеры и листовых плит.`,
    usageHy: 'Կիրառվում է տանիքային, հատակային և ատաղձագործական աշխատանքներում։',
    usageRu: 'Применяется в плотницких, кровельных и столярных работах.',
    featuresHy: ({ powerW, weightKg, specHy }) => [
      ...(specHy ? [`Սկավառակի տրամագիծ՝ ${specHy}`] : []),
      `Հզորություն՝ ${powerW} Վտ`,
      `Քաշ՝ ${weightKg} կգ`,
    ],
    featuresRu: ({ powerW, weightKg, specRu }) => [
      ...(specRu ? [`Диаметр пильного диска: ${specRu}`] : []),
      `Мощность: ${powerW} Вт`,
      `Вес: ${weightKg} кг`,
    ],
  },
  'cat-6': {
    introHy: (t) => `${t}-ը նախատեսված է փայտի, պլաստիկի և թերթավոր մետաղի ուղիղ և կորագիծ կտրման համար։`,
    introRu: (t) => `${t} предназначен для прямого и криволинейного реза древесины, пластика и тонколистового металла.`,
    usageHy: 'Հարմար է հարդարման, լամինատի տեղադրման և ատաղձագործական ձևավոր կտրումների համար։',
    usageRu: 'Подходит для подгонки напольных покрытий, столешниц и фигурной резки заготовок.',
    featuresHy: ({ powerW, weightKg }) => [
      `Հզորություն՝ ${powerW} Վտ`,
      `Կոմպակտ քաշ՝ ${weightKg} կգ`,
      'Հարմար է մաքուր և ճշգրիտ կտրվածքներ ստանալու համար',
    ],
    featuresRu: ({ powerW, weightKg }) => [
      `Мощность: ${powerW} Вт`,
      `Вес: ${weightKg} кг`,
      'Обеспечивает аккуратный рез по прямой и криволинейной траектории',
    ],
  },
  'cat-7': {
    introHy: (t) => `${t}-ը նախատեսված է շինհրապարակում և ներքին հարդարման ընթացքում հորիզոնական ու ուղղահայաց առանցքների ճշգրիտ նշագրման համար։`,
    introRu: (t) => `${t} предназначен для точной проекции горизонтальных и вертикальных линий при ремонте и строительстве.`,
    usageHy: 'Օգտագործվում է պատերի հարթեցման, սալիկապատման, գիպսակարտոնի մոնտաժի և կահույքի տեղադրման ժամանակ։',
    usageRu: 'Применяется при укладке плитки, монтаже перегородок, натяжных потолков и установке мебели.',
    featuresHy: ({ weightKg, specHy }) => [
      ...(specHy ? [`Պրոյեկցիայի ծածկույթ՝ ${specHy}`] : []),
      `Թեթև և հարմարավետ տեղափոխվող կորպուս (${weightKg} կգ)`,
      'Հստակ տեսանելի լազերային գծեր՝ ներքին նշագրման համար',
    ],
    featuresRu: ({ weightKg, specRu }) => [
      ...(specRu ? [`Развёртка луча: ${specRu}`] : []),
      `Компактный корпус весом ${weightKg} кг`,
      'Чёткая разметка плоскостей для ускорения монтажных работ',
    ],
  },
  'cat-8': {
    introHy: (t) => `${t}-ը ներառում է հիմնական ձեռքի գործիքները՝ կենցաղային, արհեստանոցային և մոնտաժային խնդիրների համար։`,
    introRu: (t) => `${t} объединяет базовые ручные инструменты для бытового ремонта, монтажа и работы в мастерской.`,
    usageHy: 'Հարմար է տան պայմաններում վերանորոգման, կահույքի հավաքման և մեխանիկական սպասարկման համար։',
    usageRu: 'Подходит для домашнего ремонта, сборки конструкций и мелких слесарных работ.',
    featuresHy: ({ weightKg }) => [
      'Կազմակերպված հավաքածու՝ հաճախ օգտագործվող գործիքների արագ հասանելիությամբ',
      `Հավաքածուի ընդհանուր քաշ՝ ${weightKg} կգ`,
      'Մեխանիկական աշխատանքներում հուսալի կիրառություն առանց էլեկտրասնուցման կախվածության',
    ],
    featuresRu: ({ weightKg }) => [
      'Упорядоченное хранение и быстрый доступ к нужным инструментам',
      `Вес комплекта: ${weightKg} кг`,
      'Практичное решение для выездных и стационарных работ',
    ],
  },
  'cat-9': {
    introHy: (t) => `${t}-ը նախատեսված է լարերի, մալուխների և մանր մետաղական դետալների բռնման, կտրման ու էլեկտրամոնտաժի համար։`,
    introRu: (t) => `${t} предназначены для захвата, удержания, перекусывания проводов и выполнения электромонтажных операций.`,
    usageHy: 'Օգտագործվում է էլեկտրական վահանակների հավաքման, մալուխների մշակման և մոնտաժային աշխատանքներում։',
    usageRu: 'Используются при сборке электрощитов, прокладке кабелей и ремонтных работах.',
    featuresHy: ({ weightKg }) => [
      'Մեկուսացված բռնակներ՝ էլեկտրամոնտաժային աշխատանքներին հարմար կառուցվածքով',
      `Քաշ՝ ${weightKg} կգ`,
      'Ճշգրիտ շուրթեր՝ կայուն բռնման և կտրման համար',
    ],
    featuresRu: ({ weightKg }) => [
      'Изолированные рукоятки для удобной работы с электропроводкой',
      `Вес: ${weightKg} кг`,
      'Точная геометрия губок для уверенного захвата и реза',
    ],
  },
  'cat-10': {
    introHy: (t) => `${t}-ը նախատեսված է սև և ցածր լեգիրված մետաղական դետալների աղեղային եռակցման համար։`,
    introRu: (t) => `${t} предназначен для дуговой сварки конструкций из чёрной и низколегированной стали.`,
    usageHy: 'Կիրառվում է արհեստանոցներում, շինհրապարակում, մետաղական կոնստրուկցիաների և ցանկապատերի հավաքման ժամանակ։',
    usageRu: 'Применяется в мастерских, на стройплощадках и при монтаже металлоконструкций.',
    featuresHy: ({ powerW, weightKg }) => [
      `Ինվերտորային տեխնոլոգիա՝ կոմպակտ չափսերով (${weightKg} կգ)`,
      `Հաշվարկային հզորություն՝ ${powerW} Վտ`,
      'Հարմար է տեղափոխելու և տարբեր օբյեկտներում աշխատելու համար',
    ],
    featuresRu: ({ powerW, weightKg }) => [
      `Компактный инверторный корпус весом ${weightKg} кг`,
      `Мощность: ${powerW} Вт`,
      'Удобен для выездных сварочных и монтажных работ',
    ],
  },
  'cat-11': {
    introHy: (t) => `${t}-ը նախատեսված է սեղմված օդի մատակարարման համար՝ պնևմատիկ գործիքների, ներկման և մաքրման աշխատանքներում։`,
    introRu: (t) => `${t} предназначен для подачи сжатого воздуха к пневмоинструменту, покрасочным пистолетам и продувочному оборудованию.`,
    usageHy: 'Օգտագործվում է արհեստանոցներում, ավտոսպասարկման կետերում և շինարարական աշխատանքներում։',
    usageRu: 'Используется в мастерских, сервисах и при отделочных работах.',
    featuresHy: ({ powerW, weightKg, specHy }) => [
      ...(specHy ? [`Ռեսիվերի տարողություն՝ ${specHy}`] : []),
      `Շարժիչի հզորություն՝ ${powerW} Վտ`,
      `Քաշ՝ ${weightKg} կգ`,
    ],
    featuresRu: ({ powerW, weightKg, specRu }) => [
      ...(specRu ? [`Объём ресивера: ${specRu}`] : []),
      `Мощность двигателя: ${powerW} Вт`,
      `Вес: ${weightKg} кг`,
    ],
  },
  'cat-12': {
    introHy: (t) => `${t}-ը նախատեսված է ավտոմեքենաների, այգեգործական տեխնիկայի, սալիկների և շինությունների ճակատների արդյունավետ լվացման համար։`,
    introRu: (t) => `${t} предназначен для быстрой очистки автомобилей, садовой техники, плитки и фасадов от загрязнений.`,
    usageHy: 'Հարմար է բակային տարածքների, արհեստանոցների և տնտեսական մաքրման խնդիրների համար։',
    usageRu: 'Подходит для ухода за придомовой территорией, транспортом и рабочими площадками.',
    featuresHy: ({ powerW, weightKg }) => [
      `Հզորություն՝ ${powerW} Վտ`,
      `Շարժական կառուցվածք՝ ${weightKg} կգ քաշով`,
      'Ջրի տնտեսող և կենտրոնացված հոսք՝ տարբեր մակերեսների համար',
    ],
    featuresRu: ({ powerW, weightKg }) => [
      `Мощность: ${powerW} Вт`,
      `Мобильная конструкция весом ${weightKg} кг`,
      'Направленный напор воды для очистки сложных поверхностей',
    ],
  },
  'cat-13': {
    introHy: (t) => `${t}-ը նախատեսված է փայտի, մետաղի, ծեփած և ներկված մակերեսների մաքրման ու հարթեցման համար։`,
    introRu: (t) => `${t} предназначена для шлифовки и финишной подготовки деревянных, металлических и окрашенных поверхностей.`,
    usageHy: 'Կիրառվում է կահույքագործության, վերանորոգման և ներկարարական նախապատրաստման աշխատանքներում։',
    usageRu: 'Используется в столярных работах, при реставрации и подготовке поверхностей под покраску.',
    featuresHy: ({ powerW, weightKg }) => [
      `Հզորություն՝ ${powerW} Վտ`,
      `Հավասարակշռված քաշ՝ ${weightKg} կգ`,
      'Հարմար է երկարատև մակերեսային մշակման ժամանակ վերահսկելի արդյունքի համար',
    ],
    featuresRu: ({ powerW, weightKg }) => [
      `Мощность: ${powerW} Вт`,
      `Сбалансированный вес: ${weightKg} кг`,
      'Равномерная обработка ровных и слегка изогнутых участков',
    ],
  },
  'cat-14': {
    introHy: (t) => `${t}-ը նախատեսված է փայտի եզրերի ձևավորման, ակոսների բացման և ատաղձագործական դետալների ճշգրիտ մշակման համար։`,
    introRu: (t) => `${t} предназначен для выборки пазов, обработки кромок и фигурного профилирования древесины.`,
    usageHy: 'Օգտագործվում է դռների, կահույքի և փայտյա կառույցների արտադրության ու մոնտաժի ընթացքում։',
    usageRu: 'Применяется при установке дверей, изготовлении мебели и столярных изделий.',
    featuresHy: ({ powerW, weightKg }) => [
      `Շարժիչի հզորություն՝ ${powerW} Վտ`,
      `Կայուն կառուցվածք՝ ${weightKg} կգ քաշով`,
      'Ճշգրիտ ուղղորդում՝ կրկնվող մաքուր կտրվածքների համար',
    ],
    featuresRu: ({ powerW, weightKg }) => [
      `Мощность: ${powerW} Вт`,
      `Устойчивая конструкция весом ${weightKg} кг`,
      'Точное ведение инструмента при пазовании и профилировании',
    ],
  },
  'cat-15': {
    introHy: (t) => `${t}-ը նախատեսված է շինհրապարակի, արհեստանոցի և տան պահուստային էլեկտրասնուցումն ապահովելու համար։`,
    introRu: (t) => `${t} предназначен для автономного и резервного электроснабжения стройплощадки, мастерской или дома.`,
    usageHy: 'Կիրառվում է էլեկտրական գործիքների միացման և հոսանքի անջատումների ժամանակ հիմնական սարքավորումների սնուցման համար։',
    usageRu: 'Используется для питания электроинструмента в полевых условиях и при отключениях электроэнергии.',
    featuresHy: ({ weightKg, specHy }) => [
      ...(specHy ? [`Անվանական հզորություն՝ ${specHy}`] : []),
      `Կայուն շրջանակ՝ ${weightKg} կգ քաշով`,
      'Հարմար է արտագնա շինարարական և տնտեսական աշխատանքների համար',
    ],
    featuresRu: ({ weightKg, specRu }) => [
      ...(specRu ? [`Номинальная мощность: ${specRu}`] : []),
      `Усиленная рама (вес ${weightKg} кг)`,
      'Надёжный источник питания вдали от стационарной электросети',
    ],
  },
  'cat-16': {
    introHy: (t) => `${t}-ը նախատեսված է բարձրության վրա անվտանգ և հարմարավետ մոնտաժային, ներկարարական ու տնտեսական աշխատանքների համար։`,
    introRu: (t) => `${t} предназначена для устойчивых монтажных, малярных и хозяйственных работ на высоте.`,
    usageHy: 'Հարմար է ինչպես ներքին վերանորոգման, այնպես էլ պահեստային և այգեգործական խնդիրների համար։',
    usageRu: 'Подходит для ремонта помещений, обслуживания фасадов, склада и участка.',
    featuresHy: ({ weightKg }) => [
      'Ալյումինե թեթև և դիմացկուն շրջանակ',
      `Հեշտ տեղափոխելի և ծալովի կառուցվածք՝ ${weightKg} կգ քաշով`,
      'Կայուն հենման համակարգ՝ աշխատանքային տարածքում հուսալի տեղադրման համար',
    ],
    featuresRu: ({ weightKg }) => [
      'Лёгкий и коррозионностойкий алюминиевый профиль',
      `Компактно складывается для хранения и перевозки (вес ${weightKg} кг)`,
      'Устойчивые опоры для уверенной фиксации на рабочей поверхности',
    ],
  },
  'cat-17': {
    introHy: (t) => `${t}-ը նախատեսված է շինհրապարակում և արտադրական տարածքներում գլխի ու աչքերի պաշտպանության համար։`,
    introRu: (t) => `${t} предназначены для защиты головы и органов зрения на стройплощадке и в производственных цехах.`,
    usageHy: 'Կիրառվում է մոնտաժային, հղկման, հորատման և շինարարական աշխատանքների ընթացքում։',
    usageRu: 'Используются при сверлении, резке, шлифовке и общестроительных работах.',
    featuresHy: ({ weightKg }) => [
      `Թեթև և հարմարավետ կրելու համար (${weightKg} կգ)`,
      'Պաշտպանում է փոշուց, մանր մասնիկներից և մեխանիկական ազդեցություններից',
      'Հարմարեցվող կառուցվածք՝ աշխատանքային հերթափոխի ընթացքում հարմարավետության համար',
    ],
    featuresRu: ({ weightKg }) => [
      `Небольшой вес (${weightKg} кг) для комфортного длительного ношения`,
      'Защита от пыли, мелких осколков и случайных ударов',
      'Регулируемая посадка для надёжной фиксации во время работы',
    ],
  },
  'cat-18': {
    introHy: (t) => `${t}-ը նախատեսված է ձեռքի և էլեկտրական գործիքների, ինչպես նաև մանր ամրակների համակարգված պահեստավորման ու տեղափոխման համար։`,
    introRu: (t) => `${t} предназначен для аккуратного хранения и удобной транспортировки инструмента, оснастки и крепежа.`,
    usageHy: 'Օգտագործվում է արհեստանոցներում, արտագնա մոնտաժային թիմերում և անձնական գործիքակազմի կազմակերպման համար։',
    usageRu: 'Удобен для выездных мастеров, мастерских и упорядоченного хранения дома или в авто.',
    featuresHy: ({ weightKg }) => [
      'Ամուր կորպուս և հարմարավետ փակման մեխանիզմներ',
      `Դատարկ քաշ՝ ${weightKg} կգ`,
      'Մոդուլային ձևաչափ՝ գործիքների և ծախսվող նյութերի արագ դասավորման համար',
    ],
    featuresRu: ({ weightKg }) => [
      'Ударопрочный корпус и надёжные защёлки',
      `Вес кейса: ${weightKg} кг`,
      'Удобная организация пространства для инструмента и мелких деталей',
    ],
  },
  'cat-19': {
    introHy: (t) => `${t}-ը նախատեսված է սիզամարգերի, եզրաշերտերի և դժվարամատչելի այգեգործական հատվածների կոկիկ մաքրման համար։`,
    introRu: (t) => `${t} предназначен для стрижки травы вдоль дорожек, заборов и на сложных участках сада.`,
    usageHy: 'Հարմար է բակային տարածքների, ամառանոցների և կանաչ գոտիների կանոնավոր խնամքի համար։',
    usageRu: 'Подходит для регулярного ухода за приусадебным участком и газоном.',
    featuresHy: ({ weightKg }) => [
      'Մարտկոցային սնուցում՝ առանց երկարացման լարերի աշխատանքի համար',
      `Թեթև կառուցվածք (${weightKg} կգ)՝ հարմար կառավարմամբ`,
      'Ցածր աղմուկ և արագ պատրաստություն աշխատանքին',
    ],
    featuresRu: ({ weightKg }) => [
      'Автономная работа без сетевых проводов',
      `Лёгкая конструкция (${weightKg} кг) для комфортного управления`,
      'Быстрый запуск и удобство при обработке труднодоступных мест',
    ],
  },
  'cat-20': {
    introHy: (t) => `${t}-ը նախատեսված է մետաղի, փայտի և պլաստիկի մաքուր ու ճշգրիտ հորատման համար՝ տարբեր տրամագծերով։`,
    introRu: (t) => `${t} предназначен для точного сверления отверстий разного диаметра в металле, древесине и пластике.`,
    usageHy: 'Համատեղելի է ստանդարտ էլեկտրական և մարտկոցային գայլիկոնիչների պատրոնների հետ։',
    usageRu: 'Совместим со стандартными кулачковыми и быстрозажимными патронами дрелей и шуруповёртов.',
    featuresHy: ({ weightKg }) => [
      'Հավաքածուն ներառում է հաճախ օգտագործվող չափսերի գայլիկոններ',
      `Պահեստավորման տուփով հավաքածուի քաշ՝ ${weightKg} կգ`,
      'Հարմար է արհեստանոցային և մոնտաժային ամենօրյա աշխատանքների համար',
    ],
    featuresRu: ({ weightKg }) => [
      'Набор популярных диаметров в одном компактном кейсе',
      `Вес комплекта: ${weightKg} кг`,
      'Универсальное применение при монтаже и ремонтных работах',
    ],
  },
};

/**
 * Per-category buying guidance appended to every seeded product description.
 * It explains which verified characteristics a customer should compare before
 * purchase, so cards are not filled with repeated generic marketing lines.
 */
const CATEGORY_SELECTION_ADVICE: Record<string, LocalizedString> = {
  'cat-1': {
    hy: 'Համեմատեք հզորությունը, պատրոնի տեսակը և պտույտների քանակը՝ նյութին համապատասխան։',
    ru: 'Сравнивайте мощность, тип патрона и число оборотов — в зависимости от материала.',
  },
  'cat-2': {
    hy: 'Ուշադրություն դարձրեք հարվածի էներգիային, պատրոնի տեսակին և աշխատանքային ծանրաբեռնվածությանը։',
    ru: 'Обращайте внимание на энергию удара, тип патрона и рабочий режим.',
  },
  'cat-3': {
    hy: 'Ընտրեք սկավառակի տրամագիծը և հզորությունը՝ ըստ կտրվող նյութի, և ստուգեք պաշտպանիչ պատյանը։',
    ru: 'Выбирайте диаметр диска и мощность под материал и проверяйте наличие защитного кожуха.',
  },
  'cat-4': {
    hy: 'Համեմատեք ոլորող մոմենտը, լարումը և մարտկոցի տարողությունը՝ աշխատանքի ծավալին համապատասխան։',
    ru: 'Сравнивайте крутящий момент, напряжение и ёмкость аккумулятора под объём работ.',
  },
  'cat-5': {
    hy: 'Ստուգեք կտրման խորությունը, սկավառակի տրամագիծը և լրացուցիչ ուղղորդիչի հնարավորությունը։',
    ru: 'Проверяйте глубину пропила, диаметр диска и возможность подключения направляющей.',
  },
  'cat-6': {
    hy: 'Համեմատեք կտրման խորությունը, ռեժիմները և շեղբի փոխման հարմարավետությունը։',
    ru: 'Сравнивайте глубину реза, режимы работы и удобство замены пилки.',
  },
  'cat-7': {
    hy: 'Ստուգեք ճշգրտությունը, պրոյեկցիայի ծածկույթը և աշխատանքային հեռավորությունը ձեր օբյեկտի համար։',
    ru: 'Проверяйте точность, развёртку луча и рабочую дальность для вашего объекта.',
  },
  'cat-8': {
    hy: 'Համադրեք լրակազմը ձեր խնդիրների հետ և ստուգեք բռնակների ու աշխատանքային մասերի որակը։',
    ru: 'Сопоставьте состав набора с вашими задачами и проверьте качество рукояток и рабочих частей.',
  },
  'cat-9': {
    hy: 'Ստուգեք աշխատանքային մասի չափը և մեկուսացման առկայությունը էլեկտրական աշխատանքների համար։',
    ru: 'Проверяйте размер рабочей части и наличие изоляции для электрических работ.',
  },
  'cat-10': {
    hy: 'Համեմատեք եռակցման հոսանքը, ծանրաբեռնվածության ռեժիմը և սնուցման պահանջները։',
    ru: 'Сравнивайте сварочный ток, режим нагрузки и требования к электропитанию.',
  },
  'cat-11': {
    hy: 'Ստուգեք ռեսիվերի տարողությունը, արտադրողականությունը և աղմուկի մակարդակը գործիքների հետ աշխատելու համար։',
    ru: 'Проверяйте объём ресивера, производительность и уровень шума для работы с инструментом.',
  },
  'cat-12': {
    hy: 'Համեմատեք ճնշումը, ջրի ծախսը և համակարգի լարերի երկարությունը՝ ըստ մաքրման պահանջների։',
    ru: 'Сравнивайте давление, расход воды и длину подключения под ваши задачи очистки.',
  },
  'cat-13': {
    hy: 'Ստուգեք տատանումների ամպլիտուդը, հղկաթղթի չափը և սարքի քաշը երկար աշխատանքի համար։',
    ru: 'Проверяйте амплитуду колебаний, размер шлифбумаги и вес устройства для долгой работы.',
  },
  'cat-14': {
    hy: 'Համեմատեք պտույտների քանակը, կտրման խորությունը և ֆրեզների հավաքածուի համապատասխանությունը։',
    ru: 'Сравнивайте число оборотов, глубину обработки и соответствие набора фрез вашим пазам.',
  },
  'cat-15': {
    hy: 'Նախ հաշվարկեք միացվող սարքերի ընդհանուր հզորությունը, ապա ընտրեք հզորությունը, բաքը և անվտանգային համակարգերը։',
    ru: 'Сначала рассчитайте суммарную мощность устройств, затем выбирайте мощность, бак и системы безопасности.',
  },
  'cat-16': {
    hy: 'Ստուգեք աշխատանքային բարձրությունը, թույլատրելի ծանրաբեռնվածությունը և հենման կայունությունը։',
    ru: 'Проверяйте рабочую высоту, допустимую нагрузку и устойчивость опор.',
  },
  'cat-17': {
    hy: 'Համեմատեք պաշտպանության դասը, չափը և հարմարավետությունը ձեր աշխատանքի ռիսկերին համապատասխան։',
    ru: 'Сравнивайте класс защиты, размер и удобство — в соответствии с рисками вашей работы.',
  },
  'cat-18': {
    hy: 'Ստուգեք չափերը, ներքին բաժանումները և փակման մեխանիզմը՝ ձեր գործիքակազմին համապատասխան։',
    ru: 'Проверяйте размеры, внутренние отделения и замки — под ваш набор инструмента.',
  },
  'cat-19': {
    hy: 'Համեմատեք սնուցման տեսակը, կտրման լայնությունը և աշխատանքային ժամանակը տարածքի չափին համապատասխան։',
    ru: 'Сравнивайте тип питания, ширину кошения и время работы под размер участка.',
  },
  'cat-20': {
    hy: 'Ստուգեք նյութը, տրամագիծը և համատեղելիությունը ձեր գործիքի պատրոնի հետ։',
    ru: 'Проверяйте материал, диаметр и совместимость с патроном вашего инструмента.',
  },
};

function buildSeedProductName(
  categoryId: string,
  brandName: string,
  modelCode: string,
): LocalizedString {
  const tpl = CATEGORY_TOOL_TEMPLATES[categoryId];
  const typeHy = tpl?.typeHy ?? tpl?.hy ?? '';
  const typeRu = tpl?.typeRu ?? tpl?.ru ?? '';
  const nameHy = tpl?.specHy
    ? `${typeHy} ${brandName} ${modelCode}, ${tpl.specHy}`
    : `${typeHy} ${brandName} ${modelCode}`;
  const nameRu = tpl?.specRu
    ? `${typeRu} ${brandName} ${modelCode}, ${tpl.specRu}`
    : `${typeRu} ${brandName} ${modelCode}`;
  return { hy: nameHy.trim(), ru: nameRu.trim() };
}

type SeedProductDescriptionParams = {
  categoryId: string;
  brandName: string;
  modelCode: string;
  powerW: string;
  weightKg: string;
  hasVariants: boolean;
  warrantyYears?: string;
  country?: LocalizedString;
};

/**
 * Output of the previous product-copy template. Kept byte-for-byte identical so
 * the non-destructive upgrade can recognise persisted records that still hold
 * the untouched generated text before replacing it.
 */
function buildLegacySeedProductDescription(
  params: SeedProductDescriptionParams,
): LocalizedString {
  const tpl = CATEGORY_TOOL_TEMPLATES[params.categoryId];
  const spec = CATEGORY_COPY_SPECS[params.categoryId] ?? CATEGORY_COPY_SPECS['cat-1'];
  const fullHyTitle = `${tpl?.typeHy ?? tpl?.hy ?? ''} ${params.brandName} ${params.modelCode}${tpl?.specHy ? ` (${tpl.specHy})` : ''}`.trim();
  const fullRuTitle = `${tpl?.typeRu ?? tpl?.ru ?? ''} ${params.brandName} ${params.modelCode}${tpl?.specRu ? ` (${tpl.specRu})` : ''}`.trim();

  const hySections = [
    `Ապրանքի նկարագրություն\n${spec.introHy(fullHyTitle)}`,
    `Կիրառություն\n${spec.usageHy}`,
    `Հիմնական առանձնահատկություններ\n${spec
      .featuresHy({ powerW: params.powerW, weightKg: params.weightKg, specHy: tpl?.specHy })
      .map((line) => `• ${line}`)
      .join('\n')}`,
  ];
  if (params.hasVariants) {
    hySections.push(
      `Հավաքածուում ներառված է\nԱռկա է ստանդարտ և ընդլայնված լրակազմի տարբերակներով՝ կախված Ձեր ընտրությունից։`,
    );
  }

  const ruSections = [
    `Описание товара\n${spec.introRu(fullRuTitle)}`,
    `Назначение\n${spec.usageRu}`,
    `Основные характеристики\n${spec
      .featuresRu({ powerW: params.powerW, weightKg: params.weightKg, specRu: tpl?.specRu })
      .map((line) => `• ${line}`)
      .join('\n')}`,
  ];
  if (params.hasVariants) {
    ruSections.push(
      `Комплектация\nДоступен в базовой и расширенной комплектации с кейсом в зависимости от выбранного варианта.`,
    );
  }

  return {
    hy: hySections.join('\n\n'),
    ru: ruSections.join('\n\n'),
  };
}

function pluralizeRuYears(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'год';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'года';
  return 'лет';
}

/**
 * Current product-copy template: the previous description plus verified buying
 * guidance for the category and the warranty facts already stored on the card.
 */
function buildSeedProductDescription(
  params: SeedProductDescriptionParams,
): LocalizedString {
  const base = buildLegacySeedProductDescription(params);
  const hySections = [base.hy];
  const ruSections = [base.ru];

  const advice = CATEGORY_SELECTION_ADVICE[params.categoryId];
  if (advice) {
    hySections.push(`Ընտրության խորհուրդ\n${advice.hy}`);
    ruSections.push(`Совет по выбору\n${advice.ru}`);
  }

  const warrantyYears = params.warrantyYears?.trim() ?? '';
  const countryHy = params.country?.hy?.trim() ?? '';
  const countryRu = params.country?.ru?.trim() ?? '';
  if (warrantyYears) {
    const yearsCount = Number.parseInt(warrantyYears, 10);
    const yearsRu = Number.isFinite(yearsCount)
      ? pluralizeRuYears(yearsCount)
      : 'лет';
    hySections.push(
      `Երաշխիք\nԱրտադրողի երաշխիք՝ ${warrantyYears} տարի${
        countryHy ? `։ Արտադրող երկիր՝ ${countryHy}` : ''
      }։`,
    );
    ruSections.push(
      `Гарантия\nГарантия производителя: ${warrantyYears} ${yearsRu}${
        countryRu ? `. Страна бренда: ${countryRu}` : ''
      }.`,
    );
  }

  return {
    hy: hySections.join('\n\n'),
    ru: ruSections.join('\n\n'),
  };
}

/**
 * Restores the model code of a seeded product from its generated title, so the
 * upgrade can rebuild the previous default description for comparison.
 */
function extractSeedModelCode(
  categoryId: string,
  brandName: string,
  productNameHy: string,
): string {
  const tpl = CATEGORY_TOOL_TEMPLATES[categoryId];
  const typeHy = tpl?.typeHy ?? tpl?.hy ?? '';
  const prefix = `${typeHy} ${brandName} `.trim();
  if (!typeHy || !productNameHy.startsWith(prefix)) return '';
  let rest = productNameHy.slice(prefix.length).trim();
  const suffix = tpl?.specHy ? `, ${tpl.specHy}` : '';
  if (suffix && rest.endsWith(suffix)) {
    rest = rest.slice(0, rest.length - suffix.length).trim();
  }
  return rest;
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

    const images = buildSeedProductImages(category.slug);

    // ~20 out of stock, ~10 inactive
    const stock = i < 20 ? 0 : 2 + ((i * 7) % 49);
    const active = i >= 290 ? false : true;
    const availabilityType: ProductAvailabilityType =
      stock > 0 ? 'in_stock' : i % 7 === 0 ? 'out_of_stock' : 'on_order';
    const leadTimeDays = stock > 0 ? undefined : { min: 4 + (i % 3), max: 7 + (i % 4) };
    const pickupReady = i % 17 !== 0;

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
              label: { hy: 'Ստանդարտ լրակազմ', ru: 'Базовая комплектация' },
              priceDelta: 0,
            },
            {
              id: 'pro',
              label: { hy: 'Ընդլայնված լրակազմ + պատյան', ru: 'Расширенная комплектация + кейс' },
              priceDelta: 12000,
              skuSuffix: '-PRO',
            },
          ]
        : undefined;

    const localizedName = buildSeedProductName(category.id, brand.name, modelCode);
    const localizedDesc = buildSeedProductDescription({
      categoryId: category.id,
      brandName: brand.name,
      modelCode,
      powerW: String(powerW),
      weightKg,
      hasVariants: Boolean(variants),
      warrantyYears: String(warrantyYears),
      country,
    });

    products.push({
      id: `prod-${num}`,
      slug,
      name: localizedName,
      description: localizedDesc,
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
      availabilityType,
      ...(leadTimeDays ? { leadTimeDays } : {}),
      pickupReady,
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
      vatAmount: computeIncludedVat(total, 20),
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
    'Շատ հարմարավետ և հուսալի գործիք է, լիովին արդարացրեց սպասումները։',
    'Отличный инструмент за свою цену, удобный хват и стабильная работа.',
    'Օգտագործում ենք շինհրապարակում ամեն օր, առայժմ որևէ խնդիր չի եղել։',
    'Быстрая доставка по Еревану и удобное оформление заказа.',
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

/** Head of the in-place migration chain in `ensureSeeded()` (asserted by tests). */
export const CURRENT_SEED_VERSION = 14;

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
    markStage('seed:start');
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
    // migrates PG- SKUs -> LX-, refreshes untouched seed categories/products/templates/settings,
    // backfills counters, and preserves admin-edited entities, sessions, users, orders, and carts.
    if (
      seededMeta?.value === true &&
      storedVersion > 0 &&
      storedVersion < CURRENT_SEED_VERSION
    ) {
      const tx = db.transaction(
        [
          'categories',
          'products',
          'orders',
          'settings',
          'meta',
          'notificationTemplates',
        ],
        'readwrite',
      );
      const categoryStore = tx.objectStore('categories');
      const productStore = tx.objectStore('products');
      const orderStore = tx.objectStore('orders');
      const settingsStore = tx.objectStore('settings');
      const metaStore = tx.objectStore('meta');
      const templatesStore = tx.objectStore('notificationTemplates');
      const [
        allCategories,
        allProducts,
        allOrders,
        existingSettings,
        existingTemplates,
      ] = await Promise.all([
        categoryStore.getAll(),
        productStore.getAll(),
        orderStore.getAll(),
        settingsStore.get('default'),
        templatesStore.getAll(),
      ]);

      const seedCatById = new Map(SEED_CATEGORIES.map((cat) => [cat.id, cat]));
      const brandById = new Map(SEED_BRANDS.map((b) => [b.id, b]));

      for (const cat of allCategories) {
        const seedCat = seedCatById.get(cat.id);
        if (!seedCat) continue;
        const currentNameHy = cat.name?.hy?.trim() ?? '';
        const untouched =
          LEGACY_CATEGORY_NAMES_HY.has(currentNameHy) ||
          currentNameHy === seedCat.name.hy;
        if (
          untouched &&
          (cat.name?.hy !== seedCat.name.hy ||
            cat.name?.ru !== seedCat.name.ru ||
            cat.description?.hy !== seedCat.description?.hy ||
            cat.description?.ru !== seedCat.description?.ru)
        ) {
          await categoryStore.put({
            ...cat,
            name: seedCat.name,
            description: seedCat.description,
          });
        }
      }

      const categorySlugById = new Map(
        SEED_CATEGORIES.map((cat) => [cat.id, cat.slug]),
      );

      for (const product of allProducts) {
        const sku = product.sku.startsWith('PG-')
          ? `LX-${product.sku.slice(3)}`
          : product.sku;
        const categorySlug = categorySlugById.get(product.categoryId);
        const needsImages =
          categorySlug !== undefined &&
          hasSeededPlaceholderImages(product.images);
        const availabilityType =
          product.availabilityType ??
          (product.stock > 0 ? 'in_stock' : 'on_order');
        const needsDelivery =
          product.availabilityType === undefined || sku !== product.sku;

        // Refresh copy only while the record still holds untouched generated text:
        // either the legacy boilerplate or an exact match of the previous default.
        let copyPatch:
          | {
              name?: LocalizedString;
              description: LocalizedString;
              variants?: ProductVariant[];
            }
          | undefined;
        const brand = brandById.get(product.brandId);
        const template = CATEGORY_TOOL_TEMPLATES[product.categoryId];
        if (brand && template) {
          const powerSpec = product.specs?.find(
            (s) => s.key?.hy === 'Հզորություն',
          );
          const weightSpec = product.specs?.find((s) => s.key?.hy === 'Քաշ');
          const warrantySpec = product.specs?.find(
            (s) => s.key?.hy === 'Երաշխիք',
          );
          const countrySpec = product.specs?.find(
            (s) => s.key?.hy === 'Արտադրող երկիր',
          );
          const powerW = powerSpec?.value?.hy?.replace(/[^\d]/g, '') || '850';
          const weightKg =
            weightSpec?.value?.hy?.replace(/[^\d.]/g, '') || '2.4';
          const warrantyYears =
            warrantySpec?.value?.hy?.replace(/[^\d]/g, '') ?? '';
          const country = countrySpec?.value;
          const hasVariants = Boolean(
            product.variants && product.variants.length > 0,
          );
          const descriptionHy = product.description?.hy ?? '';
          const refreshedVariants = product.variants?.map((v) =>
            v.id === 'std' && v.label?.hy === 'Ստանդարտ կոմպլեկտ'
              ? {
                  ...v,
                  label: { hy: 'Ստանդարտ լրակազմ', ru: 'Базовая комплектация' },
                }
              : v.id === 'pro' &&
                  v.label?.hy === 'Պրոֆեսիոնալ կոմպլեկտ + պատյան'
                ? {
                    ...v,
                    label: {
                      hy: 'Ընդլայնված լրակազմ + պատյան',
                      ru: 'Расширенная комплектация + кейс',
                    },
                  }
                : v,
          );

          if (descriptionHy.includes(LEGACY_BOILERPLATE_HY)) {
            const modelMatch = /\(([A-Z0-9-]+)\)/.exec(descriptionHy);
            const modelCode = modelMatch?.[1] ?? '';
            if (modelCode) {
              copyPatch = {
                name: buildSeedProductName(
                  product.categoryId,
                  brand.name,
                  modelCode,
                ),
                description: buildSeedProductDescription({
                  categoryId: product.categoryId,
                  brandName: brand.name,
                  modelCode,
                  powerW,
                  weightKg,
                  hasVariants,
                  warrantyYears,
                  country,
                }),
                ...(refreshedVariants ? { variants: refreshedVariants } : {}),
              };
            }
          } else if (descriptionHy) {
            const modelCode = extractSeedModelCode(
              product.categoryId,
              brand.name,
              product.name?.hy ?? '',
            );
            if (modelCode) {
              const previousDefault = buildLegacySeedProductDescription({
                categoryId: product.categoryId,
                brandName: brand.name,
                modelCode,
                powerW,
                weightKg,
                hasVariants,
              });
              const isUntouchedDefault =
                product.description?.hy === previousDefault.hy &&
                product.description?.ru === previousDefault.ru;
              if (isUntouchedDefault) {
                const upgraded = buildSeedProductDescription({
                  categoryId: product.categoryId,
                  brandName: brand.name,
                  modelCode,
                  powerW,
                  weightKg,
                  hasVariants,
                  warrantyYears,
                  country,
                });
                if (
                  upgraded.hy !== product.description?.hy ||
                  upgraded.ru !== product.description?.ru
                ) {
                  copyPatch = {
                    description: upgraded,
                    ...(refreshedVariants
                      ? { variants: refreshedVariants }
                      : {}),
                  };
                }
              }
            }
          }
        }

        const patch = {
          ...product,
          ...copyPatch,
          sku,
          availabilityType,
          leadTimeDays:
            product.leadTimeDays ??
            (product.stock > 0 ? undefined : { min: 5, max: 7 }),
          pickupReady: product.pickupReady ?? true,
          ...(needsImages ? { images: buildSeedProductImages(categorySlug) } : {}),
        };
        if (needsDelivery || needsImages || copyPatch) {
          await productStore.put(patch);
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
        const taglineUntouched =
          !existingSettings.tagline?.hy ||
          existingSettings.tagline.hy === 'Գործիքներ՝ վստահ աշխատանքի համար';
        const greetingUntouched =
          !existingSettings.communication?.defaultGreeting?.hy ||
          existingSettings.communication.defaultGreeting.hy.startsWith('Բարև ձեզ,');
        await settingsStore.put({
          ...defaults,
          ...existingSettings,
          tagline: taglineUntouched ? defaults.tagline : existingSettings.tagline,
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
          communication: existingSettings.communication
            ? {
                ...existingSettings.communication,
                defaultGreeting: greetingUntouched
                  ? (defaults.communication?.defaultGreeting ??
                    existingSettings.communication.defaultGreeting)
                  : existingSettings.communication.defaultGreeting,
              }
            : defaults.communication,
          delivery: existingSettings.delivery
            ? { ...getDefaultDeliverySettings(), ...existingSettings.delivery }
            : getDefaultDeliverySettings(),
          id: 'default',
        });
      }

      const existingTemplateByKey = new Map(
        existingTemplates.map((t) => [t.key, t]),
      );
      const defaultTemplates = buildDefaultNotificationTemplates();
      for (const tpl of defaultTemplates) {
        const existing = existingTemplateByKey.get(tpl.key);
        if (!existing || existing.emailBody?.hy?.includes('Բարև ձեզ,')) {
          await templatesStore.put(tpl);
        }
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
        'notificationTemplates',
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
      tx.objectStore('notificationTemplates').clear(),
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

    const templates = buildDefaultNotificationTemplates(
      new Date(nowMs).toISOString(),
    );
    for (const tpl of templates) {
      ops.push(tx.objectStore('notificationTemplates').put(tpl));
    }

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
    markStage('seed:end');
    seedingPromise = null;
  });

  return seedingPromise;
}