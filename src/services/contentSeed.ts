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
export const CONTENT_SEED_VERSION = 4;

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
      'Գործիքների, չափիչ սարքերի և տան բարեկարգման պարագաների առցանց խանութ Հայաստանում՝ առաքմամբ Երևանում և մարզերում։',
      'Интернет-магазин инструмента, измерительных приборов и товаров для дома в Армении с доставкой по Еревану и регионам.',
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
        'Էլեկտրական, ձեռքի և չափիչ գործիքներ՝ տան ու մասնագիտական աշխատանքների համար՝ հստակ բնութագրերով և ամբողջ Հայաստանում առաքմամբ։',
        'Электрический, ручной и измерительный инструмент для дома и профессиональных задач — с понятными характеристиками и доставкой по всей Армении.',
      ),
      primaryCta: { label: L('Դիտել տեսականին', 'Смотреть каталог'), url: '/catalog' },
      secondaryCta: { label: L('Զեղչված ապրանքներ', 'Товары со скидкой'), url: '/catalog?discounted=true' },
    },
    {
      id: 'blk-categories',
      kind: 'categoryTiles',
      enabled: true,
      order: 1,
      title: L('Գնումներ ըստ բաժինների', 'Покупки по категориям'),
    },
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
      title: L('Շահավետ առաջարկներ', 'Выгодные предложения'),
      source: 'discounted',
    },
    {
      id: 'blk-brands',
      kind: 'brandsRow',
      enabled: true,
      order: 5,
      title: L('Ընտրեք ըստ բրենդի', 'Выбор по бренду'),
    },
    {
      id: 'blk-benefits',
      kind: 'benefits',
      enabled: true,
      order: 6,
      title: L('Գնումների հարմար պայմաններ', 'Удобные условия покупки'),
    },
    { id: 'blk-cta', kind: 'darkCta', enabled: true, order: 7 },
    { id: 'blk-faq', kind: 'faqTeaser', enabled: true, order: 8 },
  ];
  return { blocks };
}

function buildHeroSlides(): HeroSlidesContent {
  // The live slides (01, 06, 07, 08) map to the published tool assortment and
  // bundled studio imagery. Campaigns 02 (Renovation), 03 (Plumbing),
  // 04 (Kitchen) and 05 (Bathroom) are stored as drafts (`enabled: false`) until
  // corresponding categories and artwork are published — never expose a campaign
  // whose destination has no assortment.
  const slides: HeroSlide[] = [
    {
      id: 'slide-professional-tools',
      enabled: true,
      order: 0,
      imageUrl: STUDIO_HERO_IMAGE,
      label: L('Մասնագիտական գործիքներ', 'Профессиональный инструмент'),
      heading: L(
        'Ճիշտ գործիքը՝ վստահ աշխատանքի համար',
        'Правильный инструмент — уверенная работа',
      ),
      description: L(
        'Էլեկտրական և ձեռքի գործիքների տեսականի՝ ինչպես մասնագիտական աշխատանքների, այնպես էլ տան առօրյա կարիքների համար։',
        'Электроинструмент и ручной инструмент — для профессиональных задач и повседневных домашних работ.',
      ),
      primaryCta: {
        label: L('Դիտել գործիքները', 'Смотреть инструменты'),
        url: '/catalog',
      },
      secondaryCta: { label: L('Բրենդներ', 'Бренды'), url: '/brands' },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 60,
      focal: 'center',
    },
    {
      id: 'slide-renovation',
      enabled: false,
      order: 1,
      imageUrl: '',
      label: L('Վերանորոգում', 'Ремонт и отделка'),
      heading: L(
        'Վերանորոգումը սկսվում է ճիշտ ընտրությունից',
        'Ремонт начинается с правильного выбора',
      ),
      description: L(
        'Գտեք աշխատանքների յուրաքանչյուր փուլի համար անհրաժեշտ գործիքներն ու պարագաները։',
        'Найдите инструменты и оснастку, необходимые на каждом этапе работ.',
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
      id: 'slide-plumbing',
      enabled: false,
      order: 2,
      imageUrl: '',
      label: L('Սանտեխնիկա', 'Сантехника'),
      heading: L(
        'Հարմարավետություն՝ յուրաքանչյուր դետալում',
        'Комфорт в каждой детали',
      ),
      description: L(
        'Ծորակներ, ցնցուղային համակարգեր և սանտեխնիկական պարագաներ՝ Ձեր տան համար։',
        'Смесители, душевые системы и сантехническая оснастка для вашего дома.',
      ),
      primaryCta: {
        label: L('Դիտել սանտեխնիկան', 'Смотреть сантехнику'),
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
      order: 3,
      imageUrl: '',
      label: L('Խոհանոց', 'Кухня'),
      heading: L('Խոհանոց՝ Ձեր ճաշակով', 'Кухня по вашему вкусу'),
      description: L(
        'Ընտրեք խոհանոցային լվացարաններ, ծորակներ և առօրյան հարմարավետ դարձնող պարագաներ։',
        'Выбирайте кухонные мойки, смесители и принадлежности, которые делают быт удобнее.',
      ),
      primaryCta: {
        label: L('Դիտել տեսականին', 'Смотреть ассортимент'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 58,
      focal: 'center',
    },
    {
      id: 'slide-bathroom',
      enabled: false,
      order: 4,
      imageUrl: '',
      label: L('Լոգասենյակ', 'Ванная комната'),
      heading: L(
        'Նոր տեսք Ձեր լոգասենյակին',
        'Новый облик вашей ванной комнаты',
      ),
      description: L(
        'Բացահայտեք լոգասենյակի ձևավորման և կահավորման համար նախատեսված տեսականին։',
        'Откройте ассортимент для оформления и оснащения ванной комнаты.',
      ),
      primaryCta: {
        label: L('Դիտել առաջարկները', 'Смотреть предложения'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 58,
      focal: 'center',
    },
    {
      id: 'slide-hand-tools',
      enabled: true,
      order: 5,
      imageUrl: getCategoryStudioImage('hand-tools'),
      label: L('Ձեռքի գործիքներ', 'Ручной инструмент'),
      heading: L(
        'Անհրաժեշտ գործիքները՝ ձեռքի տակ',
        'Нужные инструменты — под рукой',
      ),
      description: L(
        'Չափման, ամրացման և վերանորոգման աշխատանքների համար նախատեսված գործիքներ։',
        'Инструменты для измерений, крепления и ремонтных работ.',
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
      id: 'slide-special-offers',
      enabled: true,
      order: 6,
      imageUrl: getCategoryStudioImage('angle-grinders'),
      label: L('Զեղչեր', 'Скидки'),
      heading: L('Ավելի շահավետ գնումներ', 'Более выгодные покупки'),
      description: L(
        'Ծանոթացեք գործող զեղչերին և ընտրեք Ձեզ անհրաժեշտ ապրանքները։',
        'Ознакомьтесь с действующими скидками и выберите нужные товары.',
      ),
      primaryCta: {
        label: L('Դիտել զեղչերը', 'Смотреть скидки'),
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
      id: 'slide-new-arrivals',
      enabled: true,
      order: 7,
      imageUrl: getCategoryStudioImage('measuring-laser'),
      label: L('Նորույթներ', 'Новинки'),
      heading: L('Նորույթներ LUMEX-ում', 'Новинки в LUMEX'),
      description: L(
        'Ծանոթացեք մեր տեսականու վերջին համալրումներին և գտեք նոր լուծումներ Ձեր նախագծերի համար։',
        'Познакомьтесь с последними поступлениями и найдите новые решения для своих задач.',
      ),
      primaryCta: {
        label: L('Դիտել նորույթները', 'Смотреть новинки'),
        url: '/catalog?sort=new',
      },
      secondaryCta: {
        label: L('Բոլոր ապրանքները', 'Все товары'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 60,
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
    heading: L('Ընտրված ապրանքը՝ հատուկ գնով', 'Выбранный товар по особой цене'),
    ctaLabel: L('Դիտել ապրանքը', 'Смотреть товар'),
    showCountdown: true,
  };
}

function buildBenefits(): BenefitsContent {
  const items: BenefitItem[] = [
    {
      id: 'ben-range',
      icon: 'ShieldCheck',
      title: L('Հստակ տեսականի', 'Понятный ассортимент'),
      text: L(
        'Գործիքներ և պարագաներ՝ կարգավորված ըստ բաժինների և հստակ տեխնիկական բնութագրերով։',
        'Инструмент и оснастка, систематизированные по категориям и с понятными характеристиками.',
      ),
      enabled: true,
    },
    {
      id: 'ben-compare',
      icon: 'PackageCheck',
      title: L('Հարմար ընտրություն', 'Удобный выбор'),
      text: L(
        'Զտիչներ, այցագրեր և համեմատման գործիք՝ մի քանի մոդելի պարամետրերը կողք կողքի տեսնելու համար։',
        'Фильтры, навигация по категориям и сравнение, чтобы видеть параметры нескольких моделей рядом.',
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
      title: L('Խորհրդատվություն ընտրության հարցում', 'Помощь в подборе'),
      text: L(
        'Օգնում ենք համեմատել բնութագրերը և ընտրել Ձեր աշխատանքին համապատասխան գործիքը։',
        'Поможем сравнить характеристики и подобрать инструмент под ваши задачи.',
      ),
      enabled: true,
    },
  ];
  return {
    title: L('Գնումների հարմար պայմաններ', 'Удобные условия покупки'),
    items,
  };
}

function buildCta(): CtaContent {
  return {
    enabled: true,
    title: L('Գտեք Ձեր աշխատանքի գործիքը', 'Найдите инструмент для своей задачи'),
    text: L(
      'Դիտեք գործիքների և պարագաների ամբողջ տեսականին՝ ըստ բաժինների, բրենդների և տեխնիկական պարամետրերի։',
      'Ознакомьтесь со всем ассортиментом инструмента и оснастки по категориям, брендам и техническим параметрам.',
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
        'LUMEX՝ գործիքների, չափիչ սարքերի և տան բարեկարգման պարագաների առցանց խանութ Հայաստանում։',
        'LUMEX — интернет-магазин инструмента, измерительных приборов и товаров для дома в Армении.',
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
        'LUMEX առցանց խանութ՝ գործիքներ, չափիչ սարքեր և տան բարեկարգման պարագաներ՝ առաքմամբ Երևանում և մարզերում։',
        'Интернет-магазин LUMEX: инструмент, измерительные приборы и товары для дома с доставкой по Еревану и регионам.',
      ),
    },
    body: {
      hy: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'LUMEX-ը շինարարության, վերանորոգման և տան բարեկարգման համար նախատեսված ապրանքների առցանց խանութ է։ Մեր նպատակն է մեկ հարթակում համախմբել այն գործիքներն ու պարագաները, որոնք անհրաժեշտ են ինչպես մասնագետներին, այնպես էլ սեփական տան բարեկարգմամբ զբաղվող յուրաքանչյուր մարդու։',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Ինչ կարող եք գտնել LUMEX-ում' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Տեսականին ներառում է էլեկտրական և ձեռքի գործիքներ, չափիչ ու լազերային սարքեր, եռակցման և կոմպրեսորային սարքավորումներ, աստիճաններ, անհատական պաշտպանության միջոցներ և ծախսվող նյութեր։ Յուրաքանչյուր ապրանք ներկայացված է հստակ բնութագրերով՝ տեսակը, հզորությունը, քաշը, լարումը և այլ տեխնիկական տվյալներ, որպեսզի ընտրությունը հիմնված լինի փաստերի վրա։',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Մեր մոտեցումը' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Տեսականին ընտրում ենք՝ ելնելով գործիքի գործնական կիրառությունից։ Ապրանքի էջում նշում ենք, թե ինչ աշխատանքների համար է նախատեսված գործիքը, ինչ բնութագրեր պետք է համեմատել գնումից առաջ և ինչ պարագաներ կարող են անհրաժեշտ լինել։ Եթե տվյալ սարքի մասին տեղեկությունը բավարար չէ, մեր մասնագետը կօգնի ճշտել մանրամասները։',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Գնումների հարմարավետություն' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Պատվերները կարող եք ձևակերպել առցանց՝ գրանցմամբ կամ առանց գրանցման։ Առաքումն իրականացվում է Երևանում և Հայաստանի բոլոր մարզերում, իսկ պատվերը կարող եք նաև անվճար վերցնել Երևանի խանութ-սրահից։ Տեսականու էջերում կարող եք համեմատել ապրանքները, պահպանել նախընտրածները և ստուգել առկայությունը։',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Կապ մեզ հետ' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Գործիքի ընտրության, պատվերի կամ առաքման հետ կապված հարցերով կարող եք զանգահարել, գրել էլ․ փոստով կամ օգտվել հետադարձ կապի ձևից։ Մեր թիմը պատասխանում է աշխատանքային ժամերին՝ Երևան, Արշակունյաց պողոտա 48 հասցեում։',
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
              text: 'LUMEX — интернет-магазин товаров для строительства, ремонта и благоустройства дома. Наша цель — собрать на одной площадке инструменты и оснастку, которые нужны и профессионалам, и каждому, кто занимается благоустройством собственного дома.',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Что можно найти в LUMEX' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'В ассортименте — электроинструмент и ручной инструмент, измерительные и лазерные приборы, сварочное и компрессорное оборудование, лестницы, средства индивидуальной защиты и расходные материалы. У каждого товара указаны понятные характеристики: тип, мощность, вес, напряжение и другие технические данные, чтобы выбор опирался на факты.',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Наш подход' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Ассортимент мы подбираем исходя из практического применения инструмента. В карточке товара указываем, для каких работ он предназначен, какие характеристики стоит сравнить перед покупкой и какие принадлежности могут понадобиться. Если информации о конкретном приборе недостаточно, наш специалист поможет уточнить детали.',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Удобство покупки' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Заказать товар можно онлайн — с регистрацией или без неё. Доставка выполняется по Еревану и всем регионам Армении, также можно бесплатно забрать заказ из магазина в Ереване. На страницах каталога можно сравнивать товары, сохранять избранное и проверять наличие.',
            },
          ],
        },
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Связаться с нами' }],
        },
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'По вопросам подбора инструмента, заказа или доставки можно позвонить, написать на электронную почту или воспользоваться формой обратной связи. Наша команда отвечает в рабочие часы по адресу: Ереван, проспект Аршакуняц 48.',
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
  // The seeded About page is refreshed only while it is still the untouched
  // system default (see `updatedBy === 'system'` guard below); an article
  // edited by an administrator is never replaced.
  pageKey('about'),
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
  }
  await tx.objectStore('meta').put({
    key: 'contentSeeded',
    value: CONTENT_SEED_VERSION,
  });
  await tx.done;
  await backfillSiteInfoLegalName(database);
}
