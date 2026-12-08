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
 * order / settings migrations in seed.ts.
 */
export const CONTENT_SEED_VERSION = 3;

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
      L('Լույս քո աշխատանքին', 'Свет твоей работе'),
    description: L(
      'Շինարարական, էլեկտրական, չափիչ և ձեռքի գործիքների առցանց խանութ Հայաստանում՝ առաքմամբ Երևանում և մարզերում։',
      'Интернет-магазин строительного, электрического, измерительного и ручного инструмента в Армении с доставкой по Еревану и регионам.',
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
        'LUMEX · Լույս քո աշխատանքին',
        'LUMEX · Свет твоей работе',
      ),
      headline: L('Լույս քո աշխատանքին', 'Свет твоей работе'),
      subtext: L(
        'Էլեկտրական, ձեռքի և չափիչ գործիքներ՝ տան և մասնագիտական աշխատանքների համար։',
        'Электрический, ручной и измерительный инструмент для дома и профессиональных задач.',
      ),
      primaryCta: { label: L('Դիտել տեսականին', 'Смотреть каталог'), url: '/catalog' },
      secondaryCta: { label: L('Զեղչված ապրանքներ', 'Товары со скидкой'), url: '/catalog?discounted=true' },
    },
    { id: 'blk-categories', kind: 'categoryTiles', enabled: true, order: 1 },
    {
      id: 'blk-rail-new',
      kind: 'productRail',
      enabled: true,
      order: 2,
      title: L('Նոր տեսականի', 'Новинки'),
      source: 'new',
    },
    {
      id: 'blk-rail-popular',
      kind: 'productRail',
      enabled: true,
      order: 3,
      title: L('Պահանջված ապրանքներ', 'Популярные товары'),
      source: 'popular',
    },
    {
      id: 'blk-rail-discount',
      kind: 'productRail',
      enabled: true,
      order: 4,
      title: L('Զեղչված ապրանքներ', 'Товары со скидкой'),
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
  // Campaigns 1, 5, and 6 match the active tool assortment and bundled studio
  // imagery, so they are published live. Campaigns 2 (Plumbing), 3 (Renovation),
  // and 4 (Kitchen) remain stored as drafts (`enabled: false`) until corresponding
  // assortment and imagery are published.
  const slides: HeroSlide[] = [
    {
      id: 'slide-power-tools',
      enabled: true,
      order: 0,
      imageUrl: STUDIO_HERO_IMAGE,
      label: L('Էլեկտրական գործիքներ', 'Электроинструмент'),
      heading: L(
        'Ճիշտ գործիքը՝ վստահ աշխատանքի համար',
        'Правильный инструмент для уверенной работы',
      ),
      description: L(
        'Բացահայտեք էլեկտրական գործիքների տեսականին՝ առօրյա և մասնագիտական աշխատանքների համար։',
        'Откройте для себя ассортимент электроинструмента для повседневных и профессиональных задач.',
      ),
      primaryCta: {
        label: L('Դիտել տեսականին', 'Смотреть каталог'),
        url: '/catalog?category=drills-drivers',
      },
      secondaryCta: { label: L('Բրենդներ', 'Бренды'), url: '/brands' },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 60,
      focal: 'center',
    },
    {
      id: 'slide-hand-tools',
      enabled: true,
      order: 1,
      imageUrl: getCategoryStudioImage('hand-tools'),
      label: L('Ձեռքի գործիքներ', 'Ручной инструмент'),
      heading: L(
        'Ամեն ինչ՝ վարպետի ձեռքի տակ',
        'Всё необходимое под рукой мастера',
      ),
      description: L(
        'Ձեռքի գործիքներ և անհրաժեշտ պարագաներ՝ տարբեր աշխատանքների համար։',
        'Ручной инструмент и необходимые принадлежности для разных задач.',
      ),
      primaryCta: {
        label: L('Ընտրել գործիքներ', 'Выбрать инструменты'),
        url: '/catalog?category=hand-tools',
      },
      secondaryCta: {
        label: L('Բոլոր ապրանքները', 'Все товары'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 58,
      focal: 'center',
    },
    {
      id: 'slide-discounts',
      enabled: true,
      order: 2,
      imageUrl: getCategoryStudioImage('angle-grinders'),
      label: L('Զեղչեր', 'Скидки'),
      heading: L('Շահավետ ընտրություն', 'Выгодный выбор'),
      description: L(
        'Ծանոթացեք գործող զեղչերին և գտեք Ձեզ անհրաժեշտ ապրանքները։',
        'Ознакомьтесь с действующими скидками и найдите нужные товары.',
      ),
      primaryCta: {
        label: L('Դիտել առաջարկները', 'Смотреть предложения'),
        url: '/catalog?discounted=true',
      },
      secondaryCta: {
        label: L('Ապրանքների բաժիններ', 'Категории товаров'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 60,
      focal: 'center',
    },
    {
      id: 'slide-plumbing',
      enabled: false,
      order: 3,
      imageUrl: '',
      label: L('Սանտեխնիկա', 'Сантехника'),
      heading: L('Նոր շունչ Ձեր լոգասենյակին', 'Обновление для вашей ванной комнаты'),
      description: L(
        'Ծորակներ, ցնցուղային համակարգեր և աքսեսուարներ՝ Ձեր ինտերիերին համապատասխան։',
        'Смесители, душевые системы и аксессуары в соответствии с вашим интерьером.',
      ),
      primaryCta: {
        label: L('Ընտրել սանտեխնիկա', 'Выбрать сантехнику'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 58,
      focal: 'center',
    },
    {
      id: 'slide-renovation',
      enabled: false,
      order: 4,
      imageUrl: '',
      label: L('Վերանորոգում', 'Ремонт и отделка'),
      heading: L(
        'Փոփոխությունները սկսվում են այստեղից',
        'Перемены начинаются здесь',
      ),
      description: L(
        'Գործիքներ և պարագաներ՝ վերանորոգման առաջին քայլից մինչև վերջին դետալը։',
        'Инструменты и оснастка для ремонта — от первых замеров до финальных деталей.',
      ),
      primaryCta: {
        label: L('Բացահայտել տեսականին', 'Открыть ассортимент'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 58,
      focal: 'center',
    },
    {
      id: 'slide-kitchen',
      enabled: false,
      order: 5,
      imageUrl: '',
      label: L('Խոհանոց', 'Кухня'),
      heading: L(
        'Խոհանոց՝ Ձեր հարմարավետության համար',
        'Кухня для вашего комфорта',
      ),
      description: L(
        'Ընտրեք լվացարաններ, ծորակներ և խոհանոցային պարագաներ՝ ըստ Ձեր կարիքների։',
        'Выбирайте мойки, смесители и кухонные принадлежности под ваши задачи.',
      ),
      primaryCta: {
        label: L('Դիտել հավաքածուն', 'Смотреть коллекцию'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 58,
      focal: 'center',
    },
  ];
  return { enabled: true, autoplayMs: 6000, transition: 'fade', slides };
}

function buildDailyOffer(): DailyOfferContent {
  return {
    enabled: true,
    mode: 'auto',
    label: L('Օրվա հատուկ առաջարկ', 'Спецпредложение дня'),
    heading: L('Օրվա հատուկ առաջարկ', 'Спецпредложение дня'),
    ctaLabel: L('Դիտել ապրանքը', 'Смотреть товар'),
    showCountdown: true,
  };
}

function buildBenefits(): BenefitsContent {
  const items: BenefitItem[] = [
    {
      id: 'ben-genuine',
      icon: 'ShieldCheck',
      title: L('Ընտրված տեսականի', 'Проверенный ассортимент'),
      text: L(
        'Էլեկտրական, ձեռքի և չափիչ գործիքներ՝ առօրյա ու մասնագիտական աշխատանքների համար։',
        'Электрический, ручной и измерительный инструмент для повседневных и профессиональных задач.',
      ),
      enabled: true,
    },
    {
      id: 'ben-delivery',
      icon: 'Truck',
      title: L('Առաքում և ինքնաստացում', 'Доставка и самовывоз'),
      text: L(
        'Առաքում Երևանում ու մարզերում, ինչպես նաև անվճար ստացում Երևանի խանութ-սրահից։',
        'Доставка по Еревану и регионам, а также бесплатный самовывоз из магазина в Ереване.',
      ),
      enabled: true,
    },
    {
      id: 'ben-support',
      icon: 'Headset',
      title: L('Մասնագիտական խորհրդատվություն', 'Консультация по подбору'),
      text: L(
        'Օգնում ենք համեմատել բնութագրերը և ընտրել Ձեր աշխատանքին համապատասխան գործիքը։',
        'Поможем сравнить характеристики и подобрать инструмент под ваши задачи.',
      ),
      enabled: true,
    },
    {
      id: 'ben-warranty',
      icon: 'BadgeCheck',
      title: L('Հստակ պայմաններ', 'Прозрачные условия'),
      text: L(
        'Պատվերի կարգավիճակի հետևում և հասանելի տեխնիկական տվյալներ յուրաքանչյուր քարտում։',
        'Отслеживание статуса заказа и подробные технические данные в карточке каждого товара.',
      ),
      enabled: true,
    },
  ];
  return {
    title: L(
      'Գնումների հարմար պայմաններ',
      'Удобные условия покупки',
    ),
    items,
  };
}

function buildCta(): CtaContent {
  return {
    enabled: true,
    title: L('Ընտրեք Ձեր գործիքները', 'Подберите нужные инструменты'),
    text: L(
      'Դիտեք գործիքների և հարակից պարագաների ամբողջ տեսականին՝ ըստ բաժինների և բրենդների։',
      'Ознакомьтесь со всем ассортиментом инструментов и оснастки по категориям и брендам.',
    ),
    button: { label: L('Բոլոր ապրանքները', 'Все товары'), url: '/catalog' },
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
      L(
        'Շինարարական, էլեկտրական, չափիչ և ձեռքի գործիքների առցանց խանութ Հայաստանում։',
        'Интернет-магазин строительного, электрического, измерительного и ручного инструмента в Армении.',
      ),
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

function buildAboutPageData(): ContentDataByKind['page'] {
  return {
    slug: 'about',
    title: L('Մեր մասին', 'О нас'),
    seo: {
      title: L('Մեր մասին — LUMEX', 'О нас — LUMEX'),
      description: L(
        'LUMEX առցանց խանութ՝ շինարարական, էլեկտրական, չափիչ և ձեռքի գործիքներ Հայաստանում։',
        'Интернет-магазин LUMEX: строительный, электрический, измерительный и ручной инструмент в Армении.',
      ),
    },
    body: {
      hy: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'LUMEX-ը մասնագիտացված առցանց խանութ է Հայաստանում, որը ներկայացնում է շինարարական, էլեկտրական, ձեռքի և չափիչ գործիքներ, արհեստանոցային սարքավորումներ և հարակից պարագաներ։',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Ինչ ենք առաջարկում' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Տեսականին կազմված է առօրյա վերանորոգման, արհեստանոցային և շինհրապարակի մասնագիտական աշխատանքների համար՝ ներառելով գայլիկոնիչներ, շաղափիչներ, անկյունային հղկող մեքենաներ, չափիչ սարքեր, ձեռքի գործիքներ, եռակցման ու կոմպրեսորային սարքավորումներ, ինչպես նաև ծախսվող նյութեր և անհատական պաշտպանության միջոցներ։',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Առաքում և խորհրդատվություն' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Պատվերները կարող եք ստանալ առաքմամբ Երևանում և Հայաստանի բոլոր մարզերում, կամ անվճար վերցնել Երևանի խանութ-սրահից։ Անհրաժեշտության դեպքում մեր թիմը կօգնի համեմատել բնութագրերը և ընտրել Ձեր խնդրին համապատասխան գործիքը։',
            },
          ],
        },
      ],
      ru: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'LUMEX — специализированный интернет-магазин в Армении, предлагающий строительный, электрический, ручной и измерительный инструмент, оборудование для мастерских и сопутствующую оснастку.',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Наш ассортимент' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'В каталоге собраны решения для повседневного ремонта, мастерской и строительных задач: дрели, перфораторы, угловые шлифмашины, измерительные приборы, ручной инструмент, сварочное и компрессорное оборудование, а также расходные материалы и средства индивидуальной защиты.',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Доставка и поддержка' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Заказы доставляются по Еревану и регионам Армении, также доступен бесплатный самовывоз из магазина в Ереване. При необходимости мы поможем сравнить характеристики и подобрать подходящий инструмент.',
            },
          ],
        },
      ],
    },
  };
}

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
    if (slug === 'about') {
      records.push(makeRecord('page', pageKey(slug), buildAboutPageData()));
      continue;
    }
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

const REFRESHABLE_SYSTEM_KEYS = new Set<string>([
  SINGLETON_CONTENT_KEYS.siteInfo,
  SINGLETON_CONTENT_KEYS.home,
  SINGLETON_CONTENT_KEYS.heroSlides,
  SINGLETON_CONTENT_KEYS.dailyOffer,
  SINGLETON_CONTENT_KEYS.benefits,
  SINGLETON_CONTENT_KEYS.cta,
  SINGLETON_CONTENT_KEYS.seo,
]);

/**
 * Idempotently seeds default content and non-destructively refreshes untouched
 * system-seeded CMS defaults when CONTENT_SEED_VERSION increases. Records
 * edited by administrators (`updatedBy !== 'system'`) are never overwritten.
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
  const existingByKey = new Map(existing.map((record) => [record.key, record]));

  const tx = database.transaction(['content', 'meta'], 'readwrite');
  const store = tx.objectStore('content');
  for (const record of buildSeedContentRecords(settings)) {
    const prev = existingByKey.get(record.key);
    if (!prev) {
      await store.put(record);
      continue;
    }

    const isUntouchedSystemRecord = prev.updatedBy === 'system';
    if (!isUntouchedSystemRecord) continue;

    if (REFRESHABLE_SYSTEM_KEYS.has(record.key)) {
      await store.put({
        ...record,
        version: prev.version + 1,
      });
      continue;
    }

    if (record.key === pageKey('about')) {
      const prevPage = prev.data as ContentDataByKind['page'];
      if (!prevPage.body?.hy?.length && !prevPage.body?.ru?.length) {
        await store.put({
          ...record,
          version: prev.version + 1,
        });
      }
    }
  }
  await tx.objectStore('meta').put({
    key: 'contentSeeded',
    value: CONTENT_SEED_VERSION,
  });
  await tx.done;
  await backfillSiteInfoLegalName(database);
}
