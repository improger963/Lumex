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
  FaqCategory,
  FaqItem,
  HeroSlide,
  HeroSlidesContent,
  HomeBlock,
  HomeContent,
  LocalizedRichText,
  LocalizedString,
  NavigationContent,
  SeoDefaultsContent,
  SiteInfoContent,
  StoreSettings,
} from './types';
import { HERO_CAMPAIGN_ARTWORK } from '../lib/studioImages';

/**
 * Default (seed) content for the CMS layer. Seeded lazily and idempotently via
 * its own `meta.contentSeeded` key so it NEVER interferes with the product /
 * order / settings migrations in seed.ts.
 */
export const CONTENT_SEED_VERSION = 12;

const L = (hy: string, ru: string): LocalizedString => ({ hy, ru });

/** Single-paragraph rich answer for the seeded FAQ. */
const RT = (hy: string, ru: string): LocalizedRichText => ({
  hy: [{ type: 'paragraph', children: [{ type: 'text', text: hy }] }],
  ru: [{ type: 'paragraph', children: [{ type: 'text', text: ru }] }],
});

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
      'Շինարարության, վերանորոգման և տան բարեկարգման առցանց հարթակ։',
      'Интернет-магазин товаров для строительства, ремонта и обустройства дома.',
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
        'Գաղափարից մինչև իրականացում․ բացահայտեք ձեր տան և մասնագիտական նախագծերի համար նախատեսված տեսականին։',
        'От идеи до реализации: откройте ассортимент для дома и профессиональных проектов.',
      ),
      primaryCta: { label: L('Դիտել տեսականին', 'Смотреть каталог'), url: '/catalog' },
      secondaryCta: { label: L('Զեղչված ապրանքներ', 'Товары со скидкой'), url: '/catalog?discounted=true' },
    },
    {
      id: 'blk-categories',
      kind: 'categoryTiles',
      enabled: true,
      order: 1,
      title: L('Ընտրեք ըստ բաժինների', 'Категории товаров'),
    },
    {
      id: 'blk-rail-new',
      kind: 'productRail',
      enabled: true,
      order: 2,
      title: L('Նորույթներ LUMEX-ում', 'Новинки'),
      source: 'new',
    },
    {
      id: 'blk-rail-popular',
      kind: 'productRail',
      enabled: true,
      order: 3,
      title: L('Հանրաճանաչ ապրանքներ', 'Популярные товары'),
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
      title: L('Ապրանքանիշներ', 'Бренды'),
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
  // Every campaign is art-directed as a pair: a wide desktop frame and an
  // independently composed portrait frame for phones. Only campaigns whose
  // artwork, assortment and destination are all live are published; the rest
  // stay as drafts (`enabled: false`) so the storefront never promises a
  // category it cannot fulfil yet.
  const slides: HeroSlide[] = [
    {
      id: 'slide-brand-world',
      enabled: true,
      order: 0,
      imageUrl: HERO_CAMPAIGN_ARTWORK['brand-world'].desktop,
      mobileImageUrl: HERO_CAMPAIGN_ARTWORK['brand-world'].mobile,
      label: L('LUMEX-ի ընտրությունը', 'Выбор LUMEX'),
      heading: L(
        'Որակ՝ մտածված դետալներով',
        'Качество, продуманное в деталях',
      ),
      description: L(
        'Ընտրում ենք ապրանքանիշներ, որոնց վրա կարելի է հույս դնել՝ և՛ աշխատանքում, և՛ տանը։',
        'Выбираем бренды, на которые можно положиться — и в работе, и дома.',
      ),
      primaryCta: {
        label: L('Դիտել կատալոգը', 'Смотреть каталог'),
        url: '/catalog',
      },
      secondaryCta: { label: L('Մեր մասին', 'О нас'), url: '/page/about' },
      // The left third is sunlit travertine: graphite copy over a white scrim.
      align: 'left',
      textTheme: 'dark',
      overlayIntensity: 74,
      focal: 'center',
    },
    {
      id: 'slide-professional-tools',
      enabled: true,
      order: 1,
      imageUrl: HERO_CAMPAIGN_ARTWORK['professional-tools'].desktop,
      mobileImageUrl: HERO_CAMPAIGN_ARTWORK['professional-tools'].mobile,
      label: L('Մասնագիտական գործիքներ', 'Профессиональный инструмент'),
      heading: L(
        'Ամեն ինչ սկսվում է ճիշտ ընտրությունից',
        'Всё начинается с правильного выбора',
      ),
      description: L(
        'Բացահայտեք շինարարության, վերանորոգման և տան բարեկարգման ապրանքները։',
        'Откройте товары для строительства, ремонта и обустройства дома.',
      ),
      primaryCta: {
        label: L('Դիտել տեսականին', 'Смотреть каталог'),
        url: '/catalog',
      },
      secondaryCta: { label: L('Ապրանքանիշներ', 'Бренды'), url: '/brands' },
      // Mid-grey graphite bench behind the copy: the veil carries most of the
      // contrast load here, so this slide runs a heavier overlay than the
      // campaigns composed over pale walls.
      align: 'left',
      textTheme: 'light',
      overlayIntensity: 70,
      focal: 'center',
    },
    {
      id: 'slide-hand-tools',
      enabled: true,
      order: 2,
      imageUrl: HERO_CAMPAIGN_ARTWORK['hand-tools'].desktop,
      mobileImageUrl: HERO_CAMPAIGN_ARTWORK['hand-tools'].mobile,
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
      // Honey oak and travertine behind the copy: graphite over a white scrim.
      align: 'left',
      textTheme: 'dark',
      overlayIntensity: 74,
      focal: 'center',
    },
    {
      id: 'slide-new-arrivals',
      enabled: true,
      order: 3,
      imageUrl: HERO_CAMPAIGN_ARTWORK['new-arrivals'].desktop,
      mobileImageUrl: HERO_CAMPAIGN_ARTWORK['new-arrivals'].mobile,
      label: L('Նորույթներ', 'Новинки'),
      heading: L('Նորույթներ LUMEX-ում', 'Новинки в LUMEX'),
      description: L(
        'Ծանոթացեք մեր տեսականու վերջին համալրումներին և գտեք նոր լուծումներ ձեր նախագծերի համար։',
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
      textTheme: 'dark',
      overlayIntensity: 70,
      focal: 'center',
    },
    {
      id: 'slide-selected-offers',
      enabled: true,
      order: 4,
      imageUrl: HERO_CAMPAIGN_ARTWORK['selected-offers'].desktop,
      mobileImageUrl: HERO_CAMPAIGN_ARTWORK['selected-offers'].mobile,
      label: L('Զեղչեր', 'Скидки'),
      heading: L('Ավելի շահավետ գնումներ', 'Более выгодные покупки'),
      description: L(
        'Ծանոթացեք գործող զեղչերին և ընտրեք ձեզ անհրաժեշտ ապրանքները։',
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
      textTheme: 'dark',
      overlayIntensity: 68,
      focal: 'center',
    },
    {
      // Artwork is finished, but the catalog has no building-materials
      // category yet, so the campaign stays unpublished (see
      // LUMEX_VISUAL_ASSET_MANIFEST.md → blocked dependencies).
      id: 'slide-materials',
      enabled: false,
      order: 5,
      imageUrl: HERO_CAMPAIGN_ARTWORK.materials.desktop,
      mobileImageUrl: HERO_CAMPAIGN_ARTWORK.materials.mobile,
      label: L('Նյութեր և հարդարանք', 'Материалы и отделка'),
      heading: L(
        'Նյութեր յուրաքանչյուր փուլի համար',
        'Материалы для каждого этапа',
      ),
      description: L(
        'Սալիկ, քար, մետաղ և փայտ՝ ընտրված նույն որակի սկզբունքով, ինչ մեր գործիքները։',
        'Плитка, камень, металл и дерево — с тем же подходом к качеству, что и наш инструмент.',
      ),
      primaryCta: {
        label: L('Ծանոթանալ տեսականուն', 'Познакомиться с ассортиментом'),
        url: '/catalog',
      },
      align: 'left',
      textTheme: 'dark',
      overlayIntensity: 72,
      focal: 'center',
    },
    {
      // No artwork yet: keep the editorial direction, publish once the
      // renovation category and its photography exist.
      id: 'slide-renovation',
      enabled: false,
      order: 6,
      imageUrl: '',
      label: L('Վերանորոգում', 'Ремонт и отделка'),
      heading: L(
        'Վերանորոգումը սկսվում է ճիշտ ընտրությունից',
        'Ремонт начинается с правильного выбора',
      ),
      description: L(
        'Յուրաքանչյուր փուլի համար ընտրեք ձեր նախագծին համապատասխան նյութերը, պարագաներն ու գործիքները։',
        'Подберите материалы, принадлежности и инструменты для каждого этапа проекта.',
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
      // No plumbing assortment in the catalog: direction stored, not shown.
      id: 'slide-plumbing',
      enabled: false,
      order: 7,
      imageUrl: '',
      label: L('Սանտեխնիկա', 'Сантехника'),
      heading: L(
        'Հարմարավետություն՝ յուրաքանչյուր մանրուքում',
        'Комфорт в каждой детали',
      ),
      description: L(
        'Ծորակներ, ցնցուղային համակարգեր, խողովակներ, կցամասեր և ջրի մաքրման լուծումներ՝ ձեր տարածքի համար։',
        'Смесители, душевые системы, трубы, фитинги и решения для очистки воды.',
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
      // No kitchen assortment in the catalog: direction stored, not shown.
      id: 'slide-kitchen',
      enabled: false,
      order: 8,
      imageUrl: '',
      label: L('Խոհանոց', 'Кухня'),
      heading: L('Խոհանոց՝ ձեր կենսակերպին համապատասխան', 'Кухня в вашем стиле'),
      description: L(
        'Խոհանոցային լվացարաններ, ծորակներ և աշխատանքային մակերեսներ՝ գեղեցիկ ու գործնական միջավայրի համար։',
        'Кухонные мойки, смесители и рабочие поверхности для красивого и функционального пространства.',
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
      // No bathroom assortment in the catalog: direction stored, not shown.
      id: 'slide-bathroom',
      enabled: false,
      order: 9,
      imageUrl: '',
      label: L('Լոգասենյակ', 'Ванная комната'),
      heading: L(
        'Լոգասենյակ՝ մտածված մինչև վերջին մանրուքը',
        'Ванная, продуманная до мелочей',
      ),
      description: L(
        'Սանիտարական կերամիկա, լվացարաններ, կահույք, հայելիներ և աքսեսուարներ՝ միասնական ինտերիերի համար։',
        'Санитарная керамика, раковины, мебель, зеркала и аксессуары для целостного интерьера.',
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
  ];
  return { enabled: true, autoplayMs: 6000, transition: 'fade', slides };
}

function buildDailyOffer(): DailyOfferContent {
  return {
    enabled: true,
    mode: 'auto',
    label: L('Օրվա հատուկ առաջարկ', 'Спецпредложение дня'),
    heading: L('Օրվա առաջարկ', 'Предложение дня'),
    ctaLabel: L('Դիտել ապրանքը', 'Смотреть товар'),
    showCountdown: true,
  };
}

function buildBenefits(): BenefitsContent {
  const items: BenefitItem[] = [
    {
      id: 'ben-range',
      icon: 'ShieldCheck',
      title: L('Տեղեկացված ընտրություն', 'Осознанный выбор'),
      text: L(
        'Ապրանքներ՝ ըստ բաժինների, ընտրության համար անհրաժեշտ բնութագրերով։',
        'Товары по категориям с характеристиками, необходимыми для выбора.',
      ),
      enabled: true,
    },
    {
      id: 'ben-compare',
      icon: 'PackageCheck',
      title: L('Համեմատեք և ընտրեք', 'Сравнивайте и выбирайте'),
      text: L(
        'Զտեք ապրանքներն ըստ անհրաժեշտ բնութագրերի և համեմատեք մոդելները՝ տեղեկացված ընտրություն կատարելու համար։',
        'Фильтруйте товары по нужным характеристикам и сравнивайте модели для осознанного выбора.',
      ),
      enabled: true,
    },
    {
      id: 'ben-delivery',
      icon: 'Truck',
      title: L('Առաքում և ինքնուրույն ստացում', 'Доставка и самовывоз'),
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
        'Օգնում ենք համեմատել բնութագրերը և ընտրել ձեր նախագծին համապատասխան ապրանքը։',
        'Поможем сравнить характеристики и подобрать товар для вашего проекта.',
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
    title: L('Գտեք ձեր նախագծի լուծումը', 'Найдите решение для своего проекта'),
    text: L(
      'Բացահայտեք տեսականին՝ ըստ բաժինների, ապրանքանիշների և ապրանքների բնութագրերի։',
      'Изучите ассортимент по категориям, брендам и характеристикам товаров.',
    ),
    button: { label: L('Բոլոր ապրանքները', 'Все товары'), url: '/catalog' },
  };
}

function buildFaq(): FaqContent {
  // Every answer below describes behaviour that exists in this codebase (search,
  // filters, comparison, back-in-stock alerts, payment methods, tracking,
  // invoices, returns flow). Values the owner edits in admin — delivery prices,
  // free-shipping thresholds, warranty terms, return deadlines, opening hours —
  // are never hardcoded here: those answers point at the page that owns them.
  const categories: FaqCategory[] = [
    { id: 'faq-cat-order', title: L('Պատվեր և վճարում', 'Заказ и оплата'), order: 0 },
    { id: 'faq-cat-delivery', title: L('Առաքում և ստացում', 'Доставка и получение'), order: 1 },
    { id: 'faq-cat-warranty', title: L('Երաշխիք և վերադարձ', 'Гарантия и возврат'), order: 2 },
    { id: 'faq-cat-selection', title: L('Ընտրություն և համեմատում', 'Выбор и сравнение'), order: 3 },
    { id: 'faq-cat-account', title: L('Հաշիվ և աջակցություն', 'Аккаунт и поддержка'), order: 4 },
  ];
  const items: FaqItem[] = [
    {
      id: 'faq-place-order',
      categoryId: 'faq-cat-order',
      question: L('Ինչպե՞ս ձևակերպել պատվեր։', 'Как оформить заказ?'),
      answer: RT(
        'Ավելացրեք ապրանքները զամբյուղ, անցեք պատվերի ձևակերպմանը և նշեք կոնտակտային տվյալներն ու առաքման եղանակը։ Պատվիրել կարելի է նաև առանց հաշվի. հաշիվը պահում է պատվերների պատմությունը։ Հաստատումից հետո կստանաք պատվերի համարը։',
        'Добавьте товары в корзину, перейдите к оформлению и укажите контактные данные и способ доставки. Заказать можно и без аккаунта; аккаунт сохраняет историю заказов. После подтверждения вы получите номер заказа.',
      ),
      order: 0,
      enabled: true,
    },
    {
      id: 'faq-payment-methods',
      categoryId: 'faq-cat-order',
      question: L('Որո՞նք են վճարման եղանակները։', 'Какие способы оплаты доступны?'),
      answer: RT(
        'Կանխիկ կամ քարտով վճարում առաքման պահին, բանկային փոխանցում, ինչպես նաև առցանց վճարում Idram, Telcell Wallet և ArCa / Visa / Mastercard համակարգերով։ Պատվերի ձևակերպմանը ցուցադրվում են միայն այն եղանակները, որոնք այդ պահին հասանելի են։',
        'Оплата наличными или картой при получении, банковский перевод, а также онлайн-оплата через Idram, Telcell Wallet и ArCa / Visa / Mastercard. При оформлении заказа показываются только доступные в этот момент способы.',
      ),
      order: 1,
      enabled: true,
    },
    {
      id: 'faq-prices-vat',
      categoryId: 'faq-cat-order',
      question: L('Գները ներառու՞մ են ԱԱՀ։', 'Включён ли НДС в цены?'),
      answer: RT(
        'Գները նշվում են հայկական դրամով (֏) և ներառում են ԱԱՀ՝ ըստ գործող դրույքի։ Կիրառված դրույքը ցուցադրվում է պատվերի էջում և հաշիվ-ապրանքագրում։',
        'Цены указаны в армянских драмах (֏) и включают НДС по действующей ставке. Применённая ставка отображается на странице заказа и в счёте.',
      ),
      order: 2,
      enabled: true,
    },
    {
      id: 'faq-coupon',
      categoryId: 'faq-cat-order',
      question: L('Ինչպե՞ս կիրառել զեղչի կոդը։', 'Как применить промокод?'),
      answer: RT(
        'Զամբյուղում կամ պատվերի ձևակերպման քայլում մուտքագրեք զեղչի կոդը և սեղմեք «Կիրառել»։ Վավեր կոդի դեպքում զեղչը ցուցադրվում է պատվերի ամփոփման մեջ։',
        'В корзине или на шаге оформления введите промокод и нажмите «Применить». Для действующего кода скидка отображается в итогах заказа.',
      ),
      order: 3,
      enabled: true,
    },
    {
      id: 'faq-change-order',
      categoryId: 'faq-cat-order',
      question: L('Կարո՞ղ եմ փոփոխել կամ չեղարկել պատվերը։', 'Можно ли изменить или отменить заказ?'),
      answer: RT(
        'Մինչև պատվերի մշակման մեկնարկը կապվեք մեզ հետ՝ փոփոխության կամ չեղարկման խնդրանքով։ Արդեն մշակված պատվերի դեպքում գործում է վերադարձի կարգը։',
        'До начала обработки заказа свяжитесь с нами с просьбой об изменении или отмене. Для уже обработанного заказа действует порядок возврата.',
      ),
      order: 4,
      enabled: true,
    },
    {
      id: 'faq-invoice',
      categoryId: 'faq-cat-order',
      question: L('Կարո՞ղ եմ ստանալ հաշիվ-ապրանքագիր։', 'Можно ли получить счёт?'),
      answer: RT(
        'Այո, ձևակերպված պատվերի համար հաշիվ-ապրանքագիրն ունի առանձին էջ և հասանելի է պատվերի էջից։ Կազմակերպության տվյալները նշեք պատվերը ձևակերպելիս կամ ուղարկեք մեզ։',
        'Да, у оформленного заказа есть отдельная страница счёта, доступная со страницы заказа. Реквизиты организации укажите при оформлении или отправьте нам.',
      ),
      order: 5,
      enabled: true,
    },
    {
      id: 'faq-delivery-terms',
      categoryId: 'faq-cat-delivery',
      question: L('Ինչպե՞ս են հաշվարկվում առաքման պայմանները։', 'Как рассчитываются условия доставки?'),
      answer: RT(
        'Առաքման եղանակները, արժեքը և սպասվող ժամկետը ցուցադրվում են պատվերի ձևակերպման ժամանակ՝ ըստ նշված հասցեի։ Երևանի և մարզերի սակագները, ինչպես նաև անվճար առաքման շեմերը ներկայացված են «Առաքման պայմաններ» էջում։',
        'Способы доставки, стоимость и срок отображаются при оформлении заказа по указанному адресу. Тарифы по Еревану и регионам, а также пороги бесплатной доставки указаны на странице «Условия доставки».',
      ),
      order: 6,
      enabled: true,
    },
    {
      id: 'faq-pickup',
      categoryId: 'faq-cat-delivery',
      question: L('Կարո՞ղ եմ պատվերը վերցնել խանութից։', 'Можно ли забрать заказ из магазина?'),
      answer: RT(
        'Այո, պատվերի ձևակերպմանը ընտրեք «Խանութից վերցնել» եղանակը։ Հայտնվելուց հետո պատվերին կարող եք հետևել անձնական էջից։ Հասցեն և աշխատանքային ժամերը նշված են «Կապ մեզ հետ» էջում։',
        'Да, при оформлении выберите способ «Самовывоз». После поступления заказ можно отслеживать в личном кабинете. Адрес и часы работы указаны на странице «Контакты».',
      ),
      order: 7,
      enabled: true,
    },
    {
      id: 'faq-track-order',
      categoryId: 'faq-cat-delivery',
      question: L('Ինչպե՞ս հետևել պատվերին։', 'Как отследить заказ?'),
      answer: RT(
        'Բացեք «Հետևել պատվերին» էջը և նշեք պատվերի համարը։ Եթե ունեք հաշիվ, պատվերներն ու դրանց կարգավիճակները տեսանելի են նաև անձնական էջում։',
        'Откройте страницу «Отследить заказ» и укажите номер заказа. Если у вас есть аккаунт, заказы и их статусы также доступны в личном кабинете.',
      ),
      order: 8,
      enabled: true,
    },
    {
      id: 'faq-warranty',
      categoryId: 'faq-cat-warranty',
      question: L('Ինչպե՞ս է գործում երաշխիքը։', 'Как действует гарантия?'),
      answer: RT(
        'Երաշխիքային ժամկետը նշված է յուրաքանչյուր ապրանքի էջում՝ բնութագրերի աղյուսակում։ Երաշխիքային դիմումի դեպքում պահպանեք գնման կտրոնը և գործարանային փաթեթավորումը։',
        'Гарантийный срок указан на странице каждого товара в таблице характеристик. Для гарантийного обращения сохраните чек и заводскую упаковку.',
      ),
      order: 9,
      enabled: true,
    },
    {
      id: 'faq-returns',
      categoryId: 'faq-cat-warranty',
      question: L('Որո՞նք են վերադարձի պայմանները։', 'Каковы условия возврата?'),
      answer: RT(
        'Վերադարձի ժամկետները, պայմաններն ու բացառությունները նկարագրված են «Վերադարձ և փոխանակում» էջում։ Ընդհանուր պահանջներն են՝ գործարանային փաթեթավորում, ամբողջական լրակազմ և գնման կտրոն։',
        'Сроки, условия и исключения возврата описаны на странице «Возврат и обмен». Общие требования: заводская упаковка, полная комплектация и чек.',
      ),
      order: 10,
      enabled: true,
    },
    {
      id: 'faq-damaged',
      categoryId: 'faq-cat-warranty',
      question: L('Ի՞նչ անել, եթե ապրանքը վնասված է կամ թերի։', 'Что делать, если товар повреждён или неполный?'),
      answer: RT(
        'Կապվեք մեզ հետ առաքումից հետո՝ նշելով պատվերի համարը և նկարագրելով խնդիրը։ Կառաջարկենք փոխանակում կամ վերադարձ՝ ըստ վերադարձի պայմանների։',
        'Свяжитесь с нами после доставки, указав номер заказа и описав проблему. Мы предложим обмен или возврат согласно условиям возврата.',
      ),
      order: 11,
      enabled: true,
    },
    {
      id: 'faq-find-product',
      categoryId: 'faq-cat-selection',
      question: L('Ինչպե՞ս գտնել անհրաժեշտ ապրանքը։', 'Как найти нужный товар?'),
      answer: RT(
        'Օգտագործեք որոնման դաշտը՝ ապրանքի անվանումով, ապրանքանիշով կամ կոդով։ Տեսականու էջերում ապրանքները կարող եք զտել ըստ բաժնի, ապրանքանիշի, գնի և առկայության։',
        'Используйте поиск по названию товара, бренду или артикулу. В каталоге товары можно отфильтровать по категории, бренду, цене и наличию.',
      ),
      order: 12,
      enabled: true,
    },
    {
      id: 'faq-compare-products',
      categoryId: 'faq-cat-selection',
      question: L('Ինչպե՞ս համեմատել մի քանի ապրանք։', 'Как сравнить несколько товаров?'),
      answer: RT(
        'Ավելացրեք ապրանքները համեմատման ցուցակում և բացեք համեմատման էջը՝ բնութագրերը կողք կողքի տեսնելու համար։ Աղյուսակում կարող եք ցուցադրել միայն տարբերությունները։',
        'Добавьте товары в список сравнения и откройте страницу сравнения, чтобы увидеть характеристики рядом. В таблице можно показать только отличия.',
      ),
      order: 13,
      enabled: true,
    },
    {
      id: 'faq-availability',
      categoryId: 'faq-cat-selection',
      question: L('Ինչպե՞ս իմանալ՝ ապրանքն առկա է։', 'Как узнать, есть ли товар в наличии?'),
      answer: RT(
        'Առկայության կարգավիճակը ցուցադրվում է ապրանքի քարտում և էջում։ Եթե ապրանքը ժամանակավորապես առկա չէ, ապրանքի էջում թողեք Ձեր էլ․ հասցեն «Տեղեկացնել, երբ առկա լինի» ձևով։',
        'Наличие указано в карточке и на странице товара. Если товара временно нет, оставьте e-mail в форме «Сообщить о поступлении» на странице товара.',
      ),
      order: 14,
      enabled: true,
    },
    {
      id: 'faq-account',
      categoryId: 'faq-cat-account',
      question: L('Ի՞նչ է տալիս գրանցված հաշիվը։', 'Что даёт зарегистрированный аккаунт?'),
      answer: RT(
        'Անձնական էջում հասանելի են պատվերների պատմությունը, հասցեները, նախընտրածները և ծանուցումները, ինչպես նաև անձնական տվյալների ու գաղտնաբառի կառավարումը։',
        'В личном кабинете доступны история заказов, адреса, избранное и уведомления, а также управление личными данными и паролем.',
      ),
      order: 15,
      enabled: true,
    },
    {
      id: 'faq-password-reset',
      categoryId: 'faq-cat-account',
      question: L('Մոռացե՞լ եք գաղտնաբառը։', 'Забыли пароль?'),
      answer: RT(
        'Մուտքի էջում ընտրեք «Մոռացե՞լ եք գաղտնաբառը» և մուտքագրեք էլ․ հասցեն։ Եթե հասցեն գրանցված է, կստանաք վերականգնման հղում։',
        'На странице входа выберите «Забыли пароль?» и укажите e-mail. Если адрес зарегистрирован, вы получите ссылку для восстановления.',
      ),
      order: 16,
      enabled: true,
    },
    {
      id: 'faq-wishlist',
      categoryId: 'faq-cat-account',
      question: L('Ինչպե՞ս պահպանել ընտրված ապրանքները։', 'Как сохранить выбранные товары?'),
      answer: RT(
        'Սեղմեք սրտիկը ապրանքի քարտի վրա՝ ապրանքը նախընտրածներին ավելացնելու համար։ Պահված ապրանքները ցուցադրվում են «Նախընտրածներ» էջում։',
        'Нажмите на сердечко в карточке товара, чтобы добавить его в избранное. Сохранённые товары отображаются на странице «Избранное».',
      ),
      order: 17,
      enabled: true,
    },
    {
      id: 'faq-contact',
      categoryId: 'faq-cat-account',
      question: L('Ինչպե՞ս կապվել ձեզ հետ։', 'Как с вами связаться?'),
      answer: RT(
        'Կոնտակտային տվյալներն ու աշխատանքային ժամերը նշված են «Կապ մեզ հետ» էջում։ Այնտեղից կարող եք նաև պատվիրել հետադարձ զանգ, և մասնագետը կկապվի Ձեզ հետ աշխատանքային ժամերին։',
        'Контактные данные и часы работы указаны на странице «Контакты». Там же можно заказать обратный звонок — специалист свяжется с вами в рабочее время.',
      ),
      order: 18,
      enabled: true,
    },
  ];
  return { categories, items };
}

function buildNavigation(): NavigationContent {
  return { header: [], megaMenuFeatured: [], footerColumns: [], bottomNav: [] };
}

function buildSeo(): SeoDefaultsContent {
  return {
    titleTemplate: DEFAULT_TITLE_TEMPLATE,
    defaultDescription: L(
      'LUMEX՝ շինանյութերի, սանտեխնիկայի, սանիտարական կերամիկայի, լոգարանի կահույքի և պրոֆեսիոնալ գործիքների առցանց հարթակ Հայաստանում։',
      'LUMEX — онлайн-площадка сантехники, санитарной керамики, мебели для ванной и профессионального инструмента в Армении.',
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
        'LUMEX՝ շինարարության, վերանորոգման և ինտերիերի լուծումների առցանց հարթակ։',
        'LUMEX — онлайн-площадка для строительства, ремонта и интерьерных решений.',
      ),
    },
    body: {
      hy: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'LUMEX-ը շինարարության, վերանորոգման և տան բարեկարգման համար նախատեսված ապրանքների առցանց խանութ է։ Մեր նպատակն է մեկ հարթակում միավորել սանտեխնիկայի, սանիտարական կերամիկայի, լոգարանի կահույքի, խոհանոցի, ինժեներական համակարգերի և մասնագիտական գործիքների ուղղությունները։',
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
              text: 'LUMEX-ը նախատեսված է շինարարության, վերանորոգման և տարածքների կահավորման նախագծերի համար։ Ուսումնասիրեք ընթացիկ տեսականին, համեմատեք ապրանքների բնութագրերը և ընտրեք ձեր նախագծին համապատասխան լուծումները։',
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
              text: 'Մեր մոտեցման հիմքում գործնական կիրառությունն ու տեղեկացված ընտրությունն են։ Համեմատեք ապրանքների բնութագրերը և ընտրեք ձեր տարածքին ու նախագծին համապատասխան լուծումը։',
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
              text: 'Ապրանքի ընտրության, պատվերի կամ առաքման հետ կապված հարցերով կարող եք զանգահարել, գրել էլ․ փոստով կամ օգտվել հետադարձ կապի ձևից։ Մեր թիմը պատասխանում է աշխատանքային ժամերին՝ Երևան, Արշակունյաց պողոտա 48 հասցեում։',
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
              text: 'LUMEX — интернет-магазин товаров для строительства, ремонта и благоустройства дома. Наша цель — объединить на одной площадке сантехнику, санитарную керамику, мебель для ванной, товары для кухни, инженерные системы и профессиональные инструменты.',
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
              text: 'LUMEX создан для проектов строительства, ремонта и обустройства помещений. Изучайте актуальный ассортимент, сравнивайте характеристики товаров и выбирайте решения, подходящие для вашего проекта.',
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
              text: 'В основе нашего подхода — практическое применение и осознанный выбор. Сравнивайте характеристики товаров и выбирайте решение для своего пространства и проекта.',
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
              text: 'По вопросам подбора товара, заказа или доставки можно позвонить, написать на электронную почту или воспользоваться формой обратной связи. Наша команда отвечает в рабочие часы по адресу: Ереван, проспект Аршакуняц 48.',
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
    makeRecord('seo', SINGLETON_CONTENT_KEYS.seo, buildSeo()),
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
  // Earlier seeds shipped an empty FAQ placeholder, so editor installs kept
  // falling back to the static i18n list. The FAQ is refreshed only while it is
  // still that untouched system default; a FAQ an administrator edited or
  // reordered is never replaced.
  SINGLETON_CONTENT_KEYS.faq,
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

    const isUntouchedSystemRecord = prev.updatedBy === 'system' && prev.history.length === 0;
    if (!isUntouchedSystemRecord) continue;

    if (REFRESHABLE_SYSTEM_KEYS.has(record.key)) {
      await store.put({
        ...record,
        version: prev.version + 1,
        history: prev.history,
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
