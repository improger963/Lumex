import type { IDBPDatabase } from 'idb';
import { getDb, type LumexDB } from './db';
import { SINGLETON_CONTENT_KEYS, pageKey } from '../lib/contentRules';
import { DEFAULT_TITLE_TEMPLATE } from '../lib/brand';
import type {
  BenefitItem,
  BenefitsContent,
  ContentDataByKind,
  ContentKind,
  ContentRecord,
  CtaContent,
  DailyOfferContent,
  FaqContent,
  HeroSlide,
  HeroSlidesContent,
  HomeBlock,
  HomeContent,
  LocalizedString,
  NavigationContent,
  SeoDefaultsContent,
  SiteInfoContent,
  StoreSettings,
} from './types';
import { STUDIO_HERO_IMAGE, getCategoryStudioImage } from '../lib/studioImages';

/**
 * Default (seed) content for the CMS layer. Seeded lazily and idempotently via
 * its own `meta.contentSeeded` key so it NEVER interferes with the product /
 * order / settings migrations in seed.ts. Faithful to the current storefront
 * text where it is cheap to mirror (Hero, Benefits, CTA, SiteInfo); empty-but-
 * valid elsewhere so the storefront fallback chain (content → seed → i18n /
 * legalContent) keeps rendering identical output until an editor fills it in.
 */
export const CONTENT_SEED_VERSION = 2;

/** Lucide icon names permitted for Benefit items (validated in the editor). */
export const ALLOWED_BENEFIT_ICONS = [
  'ShieldCheck',
  'Truck',
  'Headset',
  'BadgeCheck',
  'Sparkles',
  'PackageCheck',
  'Clock',
  'Award',
] as const;

const L = (hy: string, ru: string): LocalizedString => ({ hy, ru });

/** Registered legal entity printed on invoices until an editor changes it. */
const DEFAULT_LEGAL_NAME: LocalizedString = L(
  '«ԼՈՒՄԵՔՍ ԳՈՐԾԻՔՆԵՐ» ՍՊԸ',
  'ООО «ЛУМЕКС ИНСТРУМЕНТЫ»',
);

/** Meta flag for the one-time legal-name backfill on pre-existing databases. */
const LEGAL_NAME_BACKFILL_KEY = 'contentLegalNameBackfilled';

function nowIso(): string {
  return new Date().toISOString();
}

function makeRecord<K extends ContentKind>(
  kind: K,
  key: string,
  data: ContentDataByKind[K],
): ContentRecord<K> {
  const ts = nowIso();
  return {
    id: `content-${key}`,
    kind,
    key,
    status: 'published',
    data,
    version: 1,
    updatedAt: ts,
    updatedBy: 'system',
    updatedById: 'system',
    history: [],
  };
}

function buildSiteInfo(settings: StoreSettings | undefined): SiteInfoContent {
  return {
    brandName: settings?.storeName ?? L('LUMEX', 'LUMEX'),
    legalName: DEFAULT_LEGAL_NAME,
    tagline:
      settings?.tagline ??
      L('Պրոֆեսիոնալ գործիքներ', 'Профессиональный инструмент'),
    description: L(
      'Հուսալի էլեկտրական, ձեռքի և չափիչ գործիքներ՝ վարպետների և շինարարական թիմերի համար ամբողջ Հայաստանում։',
      'Надёжный электроинструмент, ручной и измерительный инструмент для мастеров и строительных команд по всей Армении.',
    ),
    copyright: L(
      '© {{year}} LUMEX։ Բոլոր իրավունքները պաշտպանված են։',
      '© {{year}} LUMEX. Все права защищены.',
    ),
  };
}

function buildHome(): HomeContent {
  const blocks: HomeBlock[] = [
    {
      id: 'blk-hero',
      kind: 'hero',
      enabled: true,
      order: 0,
      eyebrow: L(
        'LUMEX · Պրոֆեսիոնալ գործիքներ',
        'LUMEX · Профессиональный инструмент',
      ),
      headline: L('Պրոֆեսիոնալ գործիքներ', 'Профессиональный инструмент'),
      subtext: L(
        'Գործիքներ և պարագաներ՝ աշխատանքի ու տան համար։ Առաքում ամբողջ Հայաստանում։',
        'Инструменты и оснастка для работы и дома. Доставка по всей Армении.',
      ),
      primaryCta: { label: L('Անցնել կատալոգ', 'Перейти в каталог'), url: '/catalog' },
      secondaryCta: { label: L('Դիտել զեղչերը', 'Смотреть скидки'), url: '/catalog?discounted=true' },
    },
    { id: 'blk-categories', kind: 'categoryTiles', enabled: true, order: 1 },
    {
      id: 'blk-rail-new',
      kind: 'productRail',
      enabled: true,
      order: 2,
      title: L('Նորույթներ', 'Новинки'),
      source: 'new',
    },
    {
      id: 'blk-rail-popular',
      kind: 'productRail',
      enabled: true,
      order: 3,
      title: L('Պահանջված', 'Популярные'),
      source: 'popular',
    },
    {
      id: 'blk-rail-discount',
      kind: 'productRail',
      enabled: true,
      order: 4,
      title: L('Զեղչեր', 'Скидки'),
      source: 'discounted',
    },
    { id: 'blk-brands', kind: 'brandsRow', enabled: true, order: 5 },
    { id: 'blk-benefits', kind: 'benefits', enabled: true, order: 6 },
    { id: 'blk-cta', kind: 'darkCta', enabled: true, order: 7 },
    { id: 'blk-faq', kind: 'faqTeaser', enabled: true, order: 8 },
  ];
  return { blocks };
}

function buildHeroSlides(): HeroSlidesContent {
  // Three honest campaigns built from the bundled studio photography. Each
  // slide uses a different photograph (the art direction forbids recycling the
  // same hero image) and no slide invents a discount that the pricing engine
  // does not back.
  const slides: HeroSlide[] = [
    {
      id: 'slide-professional-tools',
      enabled: true,
      order: 0,
      imageUrl: STUDIO_HERO_IMAGE,
      label: L('LUMEX · Պրոֆեսիոնալ գործիքներ', 'LUMEX · Профессиональный инструмент'),
      heading: L('Պրոֆեսիոնալ գործիքներ', 'Профессиональный инструмент'),
      description: L(
        'Գործիքներ և պարագաներ՝ աշխատանքի ու տան համար։ Առաքում ամբողջ Հայաստանում։',
        'Инструменты и оснастка для работы и дома. Доставка по всей Армении.',
      ),
      primaryCta: { label: L('Անցնել կատալոգ', 'Перейти в каталог'), url: '/catalog' },
      secondaryCta: {
        label: L('Դիտել զեղչերը', 'Смотреть скидки'),
        url: '/catalog?discounted=true',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 62,
      focal: 'center',
    },
    {
      id: 'slide-power-tools',
      enabled: true,
      order: 1,
      imageUrl: getCategoryStudioImage('drills-drivers'),
      label: L('Էլեկտրական գործիքներ', 'Электроинструмент'),
      heading: L(
        'Հզորություն ամեն աշխատանքի համար',
        'Мощность для любой задачи',
      ),
      description: L(
        'Գայլիկոններ, հարվածային գայլիկոններ և սրճաղացներ՝ առաջատար արտադրողներից։',
        'Дрели, перфораторы и шлифмашины от ведущих производителей.',
      ),
      primaryCta: {
        label: L('Էլեկտրական գործիքներ', 'Электроинструмент'),
        url: '/catalog?category=drills-drivers',
      },
      secondaryCta: { label: L('Բրենդեր', 'Бренды'), url: '/brands' },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 58,
      focal: 'center',
    },
    {
      id: 'slide-hand-tools',
      enabled: true,
      order: 2,
      imageUrl: getCategoryStudioImage('hand-tools'),
      label: L('Ձեռքի գործիքներ', 'Ручной инструмент'),
      heading: L('Ճշգրտություն ամեն շարժման մեջ', 'Точность в каждом движении'),
      description: L(
        'Բանալիներ, պտուտակիչներ և չափիչ գործիքներ՝ վարպետի ամեն օրվա համար։',
        'Ключи, отвёртки и измерительный инструмент для ежедневной работы мастера.',
      ),
      primaryCta: { label: L('Դիտել ձեռքի գործիքները', 'Смотреть ручной инструмент'), url: '/catalog?category=hand-tools' },
      secondaryCta: {
        label: L('Առաքում և վճարում', 'Доставка и оплата'),
        url: '/legal/delivery',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 55,
      focal: 'center',
    },
  ];
  return { enabled: true, autoplayMs: 6000, transition: 'fade', slides };
}

function buildDailyOffer(): DailyOfferContent {
  // `auto` is the honest default: the card shows the strongest genuine product
  // discount from the existing pricing engine. No product id is invented here
  // (ids are generated when the catalogue is seeded).
  return {
    enabled: true,
    mode: 'auto',
    label: L('Օրվա առաջարկ', 'Предложение дня'),
    heading: L('Օրվա լավագույն զեղչը', 'Лучшая скидка дня'),
    ctaLabel: L('Դիտել ապրանքը', 'Смотреть товар'),
    showCountdown: true,
  };
}

function buildBenefits(): BenefitsContent {
  const items: BenefitItem[] = [
    {
      id: 'ben-genuine',
      icon: 'ShieldCheck',
      title: L('Իրական ապրանքներ', 'Оригинальный товар'),
      text: L(
        'Պաշտոնական մատակարարում և երաշխիքային սպասարկում առաջատար արտադրողներից։',
        'Официальные поставки и гарантийное обслуживание от ведущих производителей.',
      ),
      enabled: true,
    },
    {
      id: 'ben-delivery',
      icon: 'Truck',
      title: L('Արագ առաքում', 'Быстрая доставка'),
      text: L(
        'Երևանում առաքում 1–2 օրում, Հայաստանի մարզերում՝ 2–5 աշխատանքային օրում։',
        'Доставка по Еревану за 1–2 дня, по регионам Армении — за 2–5 рабочих дней.',
      ),
      enabled: true,
    },
    {
      id: 'ben-support',
      icon: 'Headset',
      title: L('Փորձառու աջակցություն', 'Экспертная поддержка'),
      text: L(
        'Տեխնիկական խորհրդատվություն՝ ճիշտ գործիքը ճիշտ խնդրի համար ընտրելու հարցում։',
        'Техническая консультация для подбора точного инструмента под вашу задачу.',
      ),
      enabled: true,
    },
    {
      id: 'ben-warranty',
      icon: 'BadgeCheck',
      title: L('Պաշտոնական երաշխիք', 'Официальная гарантия'),
      text: L(
        'Արտադրողի երաշխիք և սերտիֆիկացված սպասարկում ամբողջ տեսականու համար։',
        'Гарантия производителя и сервисная поддержка на весь ассортимент.',
      ),
      enabled: true,
    },
  ];
  return {
    title: L(
      'Որակ, որ զգացվում է յուրաքանչյուր շրջադարձում',
      'Качество, которое чувствуется в каждой детали',
    ),
    items,
  };
}

function buildCta(): CtaContent {
  return {
    enabled: true,
    title: L('Գտիր քո գործիքը', 'Найди свой инструмент'),
    text: L(
      'Ավելի քան 300 պրոֆեսիոնալ գործիք և աքսեսուար՝ պատրաստ անմիջական առաքման։',
      'Более 300 профессиональных инструментов и оснастки — готовы к быстрой отгрузке.',
    ),
    button: { label: L('Որոնել', 'Найти'), url: '/catalog' },
  };
}

function buildFaq(): FaqContent {
  return { categories: [], items: [] };
}

function buildNavigation(): NavigationContent {
  return { header: [], megaMenuFeatured: [], footerColumns: [], bottomNav: [] };
}

function buildSeo(settings: StoreSettings | undefined): SeoDefaultsContent {
  return {
    titleTemplate: DEFAULT_TITLE_TEMPLATE,
    defaultDescription:
      settings?.tagline ??
      L('Պրոֆեսիոնալ գործիքներ', 'Профессиональный инструмент'),
    hreflang: { hy: 'hy', ru: 'ru' },
    overrides: [],
  };
}

const SEED_PAGE_SLUGS = [
  'about',
  'contact',
  'delivery',
  'returns',
  'warranty',
  'payment-info',
  'privacy',
  'terms',
  'cookies',
] as const;

/** Builds every default content record from the current store settings. */
export function buildSeedContentRecords(
  settings: StoreSettings | undefined,
): ContentRecord[] {
  const records: ContentRecord[] = [
    makeRecord('siteInfo', SINGLETON_CONTENT_KEYS.siteInfo, buildSiteInfo(settings)),
    makeRecord('navigation', SINGLETON_CONTENT_KEYS.navigation, buildNavigation()),
    makeRecord('home', SINGLETON_CONTENT_KEYS.home, buildHome()),
    makeRecord('banners', SINGLETON_CONTENT_KEYS.banners, { items: [] }),
    makeRecord(
      'heroSlides',
      SINGLETON_CONTENT_KEYS.heroSlides,
      buildHeroSlides(),
    ),
    makeRecord(
      'dailyOffer',
      SINGLETON_CONTENT_KEYS.dailyOffer,
      buildDailyOffer(),
    ),
    makeRecord('announcement', SINGLETON_CONTENT_KEYS.announcement, {
      enabled: false,
      text: L('', ''),
    }),
    makeRecord('benefits', SINGLETON_CONTENT_KEYS.benefits, buildBenefits()),
    makeRecord('cta', SINGLETON_CONTENT_KEYS.cta, buildCta()),
    makeRecord('faq', SINGLETON_CONTENT_KEYS.faq, buildFaq()),
    makeRecord('consent', SINGLETON_CONTENT_KEYS.consent, {
      cookieBanner: {
        title: L('Cookie-ների օգտագործում', 'Использование cookie'),
        text: L(
          'Մենք օգտագործում ենք cookie-ներ՝ կայքի աշխատանքը բարելավելու համար։',
          'Мы используем cookie-файлы, чтобы улучшить работу сайта.',
        ),
        acceptLabel: L('Ընդունել', 'Принять'),
        rejectLabel: L('Մերժել', 'Отклонить'),
        policyLink: '/legal/privacy',
      },
    }),
    makeRecord('seo', SINGLETON_CONTENT_KEYS.seo, buildSeo(settings)),
  ];

  for (const slug of SEED_PAGE_SLUGS) {
    records.push(
      makeRecord('page', pageKey(slug), {
        slug,
        title: L('', ''),
        body: { hy: [], ru: [] },
      }),
    );
  }

  return records;
}

/**
 * One-time, non-destructive migration: older seeds mirrored `storeName` into
 * `legalName`, so invoices never showed the registered entity. Only records
 * still holding that untouched default are updated; an editor's own legal name
 * is never overwritten.
 */
async function backfillSiteInfoLegalName(
  database: IDBPDatabase<LumexDB>,
): Promise<void> {
  const done = await database.get('meta', LEGAL_NAME_BACKFILL_KEY);
  if (done) return;

  const record = await database.get(
    'content',
    `content-${SINGLETON_CONTENT_KEYS.siteInfo}`,
  );
  if (record && record.kind === 'siteInfo') {
    const siteInfo = record.data as SiteInfoContent;
    const brandHy = siteInfo.brandName?.hy?.trim() ?? '';
    const brandRu = siteInfo.brandName?.ru?.trim() ?? '';
    const legalHy = siteInfo.legalName?.hy?.trim() ?? '';
    const legalRu = siteInfo.legalName?.ru?.trim() ?? '';
    const untouched =
      (!legalHy || legalHy === brandHy) && (!legalRu || legalRu === brandRu);
    if (untouched) {
      await database.put('content', {
        ...record,
        kind: 'siteInfo',
        data: { ...siteInfo, legalName: DEFAULT_LEGAL_NAME },
        version: record.version + 1,
        updatedAt: nowIso(),
        updatedBy: 'system',
        updatedById: 'system',
      } satisfies ContentRecord<'siteInfo'>);
    }
  }

  await database.put('meta', { key: LEGAL_NAME_BACKFILL_KEY, value: 1 });
}

/**
 * Idempotently seeds default content the first time the CMS is accessed. Safe
 * for existing data: only writes when `meta.contentSeeded` is absent, and never
 * overwrites records an editor has already changed.
 */
export async function ensureContentSeeded(
  db?: IDBPDatabase<LumexDB>,
): Promise<void> {
  const database = db ?? (await getDb());
  const meta = await database.get('meta', 'contentSeeded');
  if (meta?.value === CONTENT_SEED_VERSION) {
    await backfillSiteInfoLegalName(database);
    return;
  }

  const settings = await database.get('settings', 'default');
  const existing = await database.getAll('content');
  const existingKeys = new Set(existing.map((record) => record.key));

  const tx = database.transaction(['content', 'meta'], 'readwrite');
  const store = tx.objectStore('content');
  for (const record of buildSeedContentRecords(settings)) {
    if (existingKeys.has(record.key)) continue;
    await store.put(record);
  }
  await tx.objectStore('meta').put({
    key: 'contentSeeded',
    value: CONTENT_SEED_VERSION,
  });
  await tx.done;
  await backfillSiteInfoLegalName(database);
}
