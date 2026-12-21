import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import type { Locale } from '../services/types';
import { useUiStore } from '../store/uiStore';
import { resolveBrandTitle } from './brand';
import { useBrand } from './brandContext';
import { useSiteBrand } from '../hooks/useContent';
import { resolveLocalized } from './richText';
import {
  GOOGLE_SITE_VERIFICATION,
  PRODUCTION_ORIGIN,
  buildCanonicalUrl,
  buildLanguageAlternates,
  classifyRoute,
  getLocaleTags,
  hasSeoFilterParams,
  isIndexableEnvironment,
  isIndexableRouteFamily,
  type RouteFamily,
} from './seoConfig';

export { DEFAULT_BRAND_NAME, DEFAULT_TITLE_TEMPLATE, formatBrandTitle } from './brand';

export type RobotsDirective = 'index,follow' | 'noindex,follow' | 'noindex,nofollow';

export type JsonLdSchema = Record<string, unknown> & {
  '@context'?: string;
  '@type'?: string;
};

export type PageSeoOptions = {
  title: string;
  description?: string;
  canonical?: string | null;
  robots?: RobotsDirective;
  ogType?: 'website' | 'product';
  ogImage?: string;
  siteName?: string;
  productPriceAmount?: number;
  productPriceCurrency?: string;
  jsonLd?: JsonLdSchema | JsonLdSchema[];
};

const MAX_TITLE_LEN = 60;
const MAX_DESCRIPTION_LEN = 155;

/** Branded 1200x630 social card shipped in /public. */
const DEFAULT_SOCIAL_IMAGE_PATH = '/og-image.png';
const SOCIAL_IMAGE_WIDTH = '1200';
const SOCIAL_IMAGE_HEIGHT = '630';

export function truncateSeoText(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Resolves an image reference to a crawler-fetchable absolute URL.
 *
 * Only build assets and public files can be fetched by Google, social crawlers
 * and Merchant Center. Session-scoped `blob:` URLs (IndexedDB media in the demo
 * store) and inline `data:` payloads are dropped instead of being published as
 * broken structured data.
 */
export function crawlerImageUrl(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return null;
  if (/^(?:https?:)?\/\//i.test(trimmed)) return trimmed;
  return `${PRODUCTION_ORIGIN}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

function collectCrawlerImages(values?: (string | undefined)[]): string[] {
  if (!values) return [];
  return values
    .map((value) => crawlerImageUrl(value))
    .filter((value): value is string => Boolean(value));
}

/**
 * Normalizes a page-supplied canonical (absolute or relative) onto the approved
 * production origin, keeping only the pagination and language state. Preview
 * deployments therefore always point crawlers at production.
 */
export function resolveCanonicalUrl(
  canonical?: string | null,
  lang: Locale = 'hy',
): string | null {
  if (!canonical) return null;
  try {
    const url = new URL(canonical, PRODUCTION_ORIGIN);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return buildCanonicalUrl(url.pathname, url.search, lang);
  } catch {
    return null;
  }
}

/**
 * Single robots policy for the whole application.
 *
 * - Non-approved deployments (preview, staging, local) are always excluded.
 * - Route families that are not crawlable stay excluded; internal search keeps
 *   `follow` so product links are still discovered.
 * - Faceted/filtered views of an otherwise indexable page downgrade to
 *   `noindex,follow` instead of disappearing from the index.
 */
export function resolveRobotsDirective(params: {
  requested: RobotsDirective;
  environmentIndexable: boolean;
  family: RouteFamily;
  filtered: boolean;
}): RobotsDirective {
  const { requested, environmentIndexable, family, filtered } = params;
  if (!environmentIndexable) return 'noindex,nofollow';
  if (!isIndexableRouteFamily(family)) {
    return family === 'search' ? 'noindex,follow' : 'noindex,nofollow';
  }
  if (requested === 'noindex,nofollow') return 'noindex,nofollow';
  if (requested === 'noindex,follow' || filtered) return 'noindex,follow';
  return 'index,follow';
}

export function buildOrganizationJsonLd(params: {
  name: string;
  url: string;
  logo: string;
  telephone?: string;
  email?: string;
  sameAs?: string[];
}): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: params.name,
    url: params.url,
    ...(crawlerImageUrl(params.logo)
      ? { logo: crawlerImageUrl(params.logo) }
      : {}),
    ...(params.telephone || params.email
      ? {
          contactPoint: {
            '@type': 'ContactPoint',
            contactType: 'customer service',
            ...(params.telephone ? { telephone: params.telephone } : {}),
            ...(params.email ? { email: params.email } : {}),
            availableLanguage: ['hy', 'ru'],
          },
        }
      : {}),
    ...(params.sameAs && params.sameAs.length > 0 ? { sameAs: params.sameAs } : {}),
  };
}

export function buildWebSiteJsonLd(params: {
  name: string;
  url: string;
  searchUrlTemplate: string;
  inLanguage?: Locale;
}): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: params.name,
    url: params.url,
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: params.searchUrlTemplate,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function buildWebPageJsonLd(params: {
  name: string;
  description?: string;
  url: string;
  siteUrl: string;
  siteName: string;
  inLanguage?: Locale;
  primaryImage?: string;
}): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: params.name,
    ...(params.description ? { description: params.description } : {}),
    url: params.url,
    isPartOf: {
      '@type': 'WebSite',
      name: params.siteName,
      url: params.siteUrl,
    },
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
    ...(crawlerImageUrl(params.primaryImage)
      ? { primaryImageOfPage: crawlerImageUrl(params.primaryImage) }
      : {}),
  };
}

export function buildBreadcrumbJsonLd(
  items: { name: string; url: string }[],
): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildBrandJsonLd(params: {
  name: string;
  url: string;
  logo?: string;
  description?: string;
}): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'Brand',
    name: params.name,
    url: params.url,
    ...(crawlerImageUrl(params.logo) ? { logo: crawlerImageUrl(params.logo) } : {}),
    ...(params.description ? { description: params.description } : {}),
  };
}

export type ProductSchemaAvailability =
  | 'InStock'
  | 'PreOrder'
  | 'OutOfStock'
  | 'Discontinued';

export type ProductShippingDetails = {
  handlingMinDays: number;
  handlingMaxDays: number;
  transitMinDays: number;
  transitMaxDays: number;
  countryCode?: string;
};

type OfferSchemaParams = {
  price: number;
  priceCurrency?: string;
  inStock: boolean;
  availability?: ProductSchemaAvailability;
  url: string;
  shippingDetails?: ProductShippingDetails;
};

function buildOfferJsonLd(params: OfferSchemaParams): Record<string, unknown> {
  return {
    '@type': 'Offer',
    price: params.price,
    priceCurrency: params.priceCurrency ?? 'AMD',
    availability: `https://schema.org/${
      params.availability ?? (params.inStock ? 'InStock' : 'OutOfStock')
    }`,
    url: params.url,
    ...(params.shippingDetails
      ? {
          shippingDetails: {
            '@type': 'OfferShippingDetails',
            shippingDestination: {
              '@type': 'DefinedRegion',
              addressCountry: params.shippingDetails.countryCode ?? 'AM',
            },
            deliveryTime: {
              '@type': 'ShippingDeliveryTime',
              handlingTime: {
                '@type': 'QuantitativeValue',
                minValue: params.shippingDetails.handlingMinDays,
                maxValue: params.shippingDetails.handlingMaxDays,
                unitCode: 'DAY',
              },
              transitTime: {
                '@type': 'QuantitativeValue',
                minValue: params.shippingDetails.transitMinDays,
                maxValue: params.shippingDetails.transitMaxDays,
                unitCode: 'DAY',
              },
            },
          },
        }
      : {}),
  };
}

export function buildProductJsonLd(params: {
  name: string;
  description: string;
  images: string[];
  sku: string;
  brandName?: string;
  price: number;
  priceCurrency?: string;
  inStock: boolean;
  /** Overrides the InStock/OutOfStock default derived from `inStock`. */
  availability?: ProductSchemaAvailability;
  shippingDetails?: ProductShippingDetails;
  url: string;
  ratingValue?: number;
  reviewCount?: number;
}): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: params.name,
    description: params.description,
    ...(collectCrawlerImages(params.images).length > 0
      ? { image: collectCrawlerImages(params.images) }
      : {}),
    sku: params.sku,
    ...(params.brandName
      ? {
          brand: {
            '@type': 'Brand',
            name: params.brandName,
          },
        }
      : {}),
    ...(params.reviewCount && params.reviewCount > 0 && params.ratingValue
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(params.ratingValue.toFixed(1)),
            reviewCount: params.reviewCount,
          },
        }
      : {}),
    offers: buildOfferJsonLd({
      price: params.price,
      priceCurrency: params.priceCurrency,
      inStock: params.inStock,
      availability: params.availability,
      url: params.url,
      shippingDetails: params.shippingDetails,
    }),
  };
}

export type ProductGroupVariant = {
  name: string;
  sku: string;
  url: string;
  price: number;
  priceCurrency?: string;
  inStock: boolean;
  availability?: ProductSchemaAvailability;
  image?: string;
};

/**
 * Schema.org ProductGroup for products with selectable variants. Each variant
 * carries its own Offer so price and availability stay accurate per SKU; the
 * group itself carries no invented range or aggregate rating.
 */
export function buildProductGroupJsonLd(params: {
  name: string;
  url: string;
  productGroupID: string;
  description?: string;
  images?: string[];
  brandName?: string;
  variants: ProductGroupVariant[];
}): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'ProductGroup',
    name: params.name,
    productGroupID: params.productGroupID,
    ...(params.description ? { description: params.description } : {}),
    ...(params.images && collectCrawlerImages(params.images).length > 0
      ? { image: collectCrawlerImages(params.images) }
      : {}),
    ...(params.brandName
      ? { brand: { '@type': 'Brand', name: params.brandName } }
      : {}),
    variesBy: ['https://schema.org/sku'],
    hasVariant: params.variants.map((variant) => ({
      '@type': 'Product',
      name: variant.name,
      sku: variant.sku,
      ...(crawlerImageUrl(variant.image)
        ? { image: [crawlerImageUrl(variant.image)] }
        : {}),
      offers: buildOfferJsonLd({
        price: variant.price,
        priceCurrency: variant.priceCurrency,
        inStock: variant.inStock,
        availability: variant.availability,
        url: variant.url,
      }),
    })),
  };
}

export function buildItemListJsonLd(
  items: { name: string; url: string; image?: string; position: number }[],
): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((item) => ({
      '@type': 'ListItem',
      position: item.position,
      name: item.name,
      url: item.url,
      ...(crawlerImageUrl(item.image) ? { image: crawlerImageUrl(item.image) } : {}),
    })),
  };
}

function upsertMeta(
  attr: 'name' | 'property',
  key: string,
  content?: string,
) {
  const selector = `meta[${attr}="${key}"]`;
  const existing = document.head.querySelector<HTMLMetaElement>(selector);
  if (!content) {
    existing?.remove();
    return;
  }
  const el = existing ?? document.createElement('meta');
  el.setAttribute(attr, key);
  el.content = content;
  if (!existing) {
    document.head.appendChild(el);
  }
}

function upsertAlternateLink(hreflang: string, href?: string) {
  const selector = `link[rel="alternate"][hreflang="${hreflang}"]`;
  const existing = document.head.querySelector<HTMLLinkElement>(selector);
  if (!href) {
    existing?.remove();
    return;
  }
  const link = existing ?? document.createElement('link');
  link.rel = 'alternate';
  link.hreflang = hreflang;
  link.href = href;
  if (!existing) {
    document.head.appendChild(link);
  }
}

export function usePageSeo({
  title,
  description,
  canonical,
  robots = 'index,follow',
  ogType = 'website',
  ogImage,
  siteName,
  productPriceAmount,
  productPriceCurrency,
  jsonLd,
}: PageSeoOptions) {
  const brand = useBrand();
  const lang = useUiStore((state) => state.lang);
  // Tracked so filter/pagination changes re-evaluate the robots directive
  // even when the canonical URL itself is unchanged.
  const { pathname, search } = useLocation();
  const { seoDefaults, defaultOgImageUrl } = useSiteBrand();
  const override = seoDefaults?.overrides?.find((item) => item.path === pathname);
  const overrideTitle = override?.title == null ? undefined : resolveLocalized(override.title, lang, '');
  const resolvedTitle = overrideTitle ?? resolveBrandTitle(title, brand.brandName, brand.titleTemplate);
  const resolvedDescription = override?.description != null
    ? resolveLocalized(override.description, lang, '')
    : description ?? (seoDefaults ? resolveLocalized(seoDefaults.defaultDescription, lang, '') : undefined);
  const socialImage = ogImage ?? defaultOgImageUrl;
  const alternateHy = seoDefaults?.hreflang?.hy ?? 'hy';
  const alternateRu = seoDefaults?.hreflang?.ru ?? 'ru';
  const resolvedSiteName = siteName?.trim() || brand.brandName;
  const resolvedCanonical = resolveCanonicalUrl(canonical, lang);
  const { htmlLang, ogLocale, ogLocaleAlternate } = getLocaleTags(lang);
  const serializedSchemas = (() => {
    if (!jsonLd) return [];
    const list = Array.isArray(jsonLd) ? jsonLd : [jsonLd];
    const seenTypes = new Set<string>();
    const deduped: JsonLdSchema[] = [];
    for (const schema of list) {
      const schemaType = typeof schema['@type'] === 'string' ? schema['@type'] : '';
      if (schemaType && seenTypes.has(schemaType)) continue;
      if (schemaType) seenTypes.add(schemaType);
      deduped.push(schema);
    }
    return deduped.map((schema) => ({
      type: typeof schema['@type'] === 'string' ? schema['@type'] : 'Schema',
      json: safeJsonLdStringify(schema),
    }));
  })();
  const schemaKey = serializedSchemas.map((s) => `${s.type}:${s.json}`).join('|');

  useEffect(() => {
    const family = classifyRoute(pathname);
    const effectiveRobots = resolveRobotsDirective({
      requested: robots,
      environmentIndexable: isIndexableEnvironment(),
      family,
      filtered: hasSeoFilterParams(search),
    });
    const currentUrl = buildCanonicalUrl(pathname, search, lang);

    const safeTitle = truncateSeoText(resolvedTitle, MAX_TITLE_LEN);
    const safeDesc = resolvedDescription
      ? truncateSeoText(resolvedDescription, MAX_DESCRIPTION_LEN)
      : undefined;

    document.title = safeTitle;
    document.documentElement.lang = htmlLang;

    upsertMeta('name', 'description', safeDesc);
    upsertMeta('name', 'robots', effectiveRobots);
    upsertMeta(
      'name',
      'google-site-verification',
      GOOGLE_SITE_VERIFICATION || undefined,
    );

    // Remove previous locale tags too when an administrator changes or clears them.
    document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((link) => link.remove());
    const existingCanonical = document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (resolvedCanonical) {
      const link = existingCanonical ?? document.createElement('link');
      link.rel = 'canonical';
      link.href = resolvedCanonical;
      if (!existingCanonical) {
        document.head.appendChild(link);
      }
      if (effectiveRobots === 'index,follow') {
        const target = new URL(resolvedCanonical);
        const alternates = buildLanguageAlternates(
          target.pathname,
          target.search,
        );
        if (/^hy(?:-[a-zA-Z0-9]+)*$/.test(alternateHy)) upsertAlternateLink(alternateHy, alternates.hy);
        if (/^ru(?:-[a-zA-Z0-9]+)*$/.test(alternateRu)) upsertAlternateLink(alternateRu, alternates.ru);
        upsertAlternateLink('x-default', alternates['x-default']);
      } else {
        upsertAlternateLink('hy', undefined);
        upsertAlternateLink('ru', undefined);
        upsertAlternateLink('x-default', undefined);
      }
    } else {
      existingCanonical?.remove();
      upsertAlternateLink('hy', undefined);
      upsertAlternateLink('ru', undefined);
      upsertAlternateLink('x-default', undefined);
    }

    const resolvedOgImage = socialImage === undefined
      ? `${PRODUCTION_ORIGIN}${DEFAULT_SOCIAL_IMAGE_PATH}`
      : crawlerImageUrl(socialImage) ?? undefined;
    const usingDefaultCard =
      resolvedOgImage === `${PRODUCTION_ORIGIN}${DEFAULT_SOCIAL_IMAGE_PATH}`;

    upsertMeta('property', 'og:site_name', resolvedSiteName);
    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', safeTitle);
    upsertMeta('property', 'og:description', safeDesc);
    upsertMeta('property', 'og:url', resolvedCanonical ?? currentUrl);
    upsertMeta('property', 'og:image', resolvedOgImage);
    upsertMeta(
      'property',
      'og:image:width',
      usingDefaultCard ? SOCIAL_IMAGE_WIDTH : undefined,
    );
    upsertMeta(
      'property',
      'og:image:height',
      usingDefaultCard ? SOCIAL_IMAGE_HEIGHT : undefined,
    );
    upsertMeta('property', 'og:image:alt', resolvedOgImage ? safeTitle : undefined);
    upsertMeta('property', 'og:locale', ogLocale);
    upsertMeta('property', 'og:locale:alternate', ogLocaleAlternate);

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', safeTitle);
    upsertMeta('name', 'twitter:description', safeDesc);
    upsertMeta('name', 'twitter:image', resolvedOgImage);
    upsertMeta('name', 'twitter:image:alt', resolvedOgImage ? safeTitle : undefined);

    if (ogType === 'product' && productPriceAmount !== undefined) {
      upsertMeta('property', 'product:price:amount', String(productPriceAmount));
      upsertMeta(
        'property',
        'product:price:currency',
        productPriceCurrency ?? 'AMD',
      );
    } else {
      upsertMeta('property', 'product:price:amount', undefined);
      upsertMeta('property', 'product:price:currency', undefined);
    }

    // Remove any previously injected JSON-LD tags (including legacy id)
    document.getElementById('page-jsonld-schema')?.remove();
    document.head
      .querySelectorAll('script[data-lumex-jsonld]')
      .forEach((node) => node.remove());

    for (const item of serializedSchemas) {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-lumex-jsonld', item.type);
      script.textContent = item.json;
      document.head.appendChild(script);
    }
  }, [
    resolvedTitle,
    resolvedSiteName,
    resolvedDescription,
    resolvedCanonical,
    robots,
    ogType,
    socialImage,
    alternateHy,
    alternateRu,
    productPriceAmount,
    productPriceCurrency,
    schemaKey,
    htmlLang,
    ogLocale,
    ogLocaleAlternate,
    lang,
    pathname,
    search,
  ]);
}
