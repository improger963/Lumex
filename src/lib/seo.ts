import { useEffect } from 'react';
import defaultOgHeroImg from '../assets/images/hero_lumex_tools_1200.webp';

import type { Locale, StoreSettings } from '../services/types';

export const DEFAULT_BRAND_NAME = 'LUMEX';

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

export function formatBrandTitle(
  pageTitle: string,
  template?: string | null,
  brandName?: string | null,
): string {
  const brand = (brandName || DEFAULT_BRAND_NAME).trim() || DEFAULT_BRAND_NAME;
  const tpl = (template || `%s — ${DEFAULT_BRAND_NAME}`).trim();
  const cleanTitle = pageTitle.trim();
  if (!cleanTitle) return brand;
  const applied = tpl.includes('%s')
    ? tpl.replace(/%s/g, cleanTitle)
    : `${cleanTitle} — ${brand}`;
  return brand !== DEFAULT_BRAND_NAME && applied.includes(DEFAULT_BRAND_NAME)
    ? applied.split(DEFAULT_BRAND_NAME).join(brand)
    : applied;
}

export function resolvePickupAddress(
  settings: StoreSettings | undefined | null,
  lang: Locale,
  fallback: string,
): string {
  if (!settings?.address) return fallback;
  const primary = settings.address[lang]?.trim();
  if (primary) return primary;
  const other = settings.address[lang === 'ru' ? 'hy' : 'ru']?.trim();
  return other || fallback;
}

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
    logo: params.logo,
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
}): JsonLdSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: params.name,
    url: params.url,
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
    image: params.images,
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
    offers: {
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
    },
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
      ...(item.image ? { image: item.image } : {}),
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
    const safeTitle = truncateSeoText(title, MAX_TITLE_LEN);
    const safeDesc = description
      ? truncateSeoText(description, MAX_DESCRIPTION_LEN)
      : undefined;

    document.title = safeTitle;

    upsertMeta('name', 'description', safeDesc);
    upsertMeta('name', 'robots', robots);

    const existingCanonical = document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (canonical) {
      const link = existingCanonical ?? document.createElement('link');
      link.rel = 'canonical';
      link.href = canonical;
      if (!existingCanonical) {
        document.head.appendChild(link);
      }
      const sep = canonical.includes('?') ? '&' : '?';
      upsertAlternateLink('hy', `${canonical}${sep}lang=hy`);
      upsertAlternateLink('ru', `${canonical}${sep}lang=ru`);
      upsertAlternateLink('x-default', canonical);
    } else {
      existingCanonical?.remove();
      upsertAlternateLink('hy', undefined);
      upsertAlternateLink('ru', undefined);
      upsertAlternateLink('x-default', undefined);
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const fallbackOgImg = defaultOgHeroImg.startsWith('http')
      ? defaultOgHeroImg
      : origin
        ? `${origin}${defaultOgHeroImg.startsWith('/') ? defaultOgHeroImg : `/${defaultOgHeroImg}`}`
        : undefined;
    const resolvedOgImage = ogImage
      ? ogImage.startsWith('http') || ogImage.startsWith('data:')
        ? ogImage
        : `${origin}${ogImage.startsWith('/') ? ogImage : `/${ogImage}`}`
      : fallbackOgImg;

    upsertMeta('property', 'og:site_name', siteName?.trim() || DEFAULT_BRAND_NAME);
    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', safeTitle);
    upsertMeta('property', 'og:description', safeDesc);
    upsertMeta('property', 'og:url', canonical ?? undefined);
    upsertMeta('property', 'og:image', resolvedOgImage);

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', safeTitle);
    upsertMeta('name', 'twitter:description', safeDesc);
    upsertMeta('name', 'twitter:image', resolvedOgImage);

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
    title,
    description,
    canonical,
    robots,
    ogType,
    ogImage,
    siteName,
    productPriceAmount,
    productPriceCurrency,
    schemaKey,
  ]);
}
