import type { Locale } from '../services/types';

/**
 * Single source of truth for technical SEO configuration.
 *
 * Every canonical URL, hreflang alternate, sitemap location and indexing
 * decision derives from this module so a preview deployment can never compete
 * with the approved production origin, and so the Armenian/Russian pair stays
 * consistent across pages, structured data and the XML sitemaps.
 *
 * See LUMEX_SEO_GUIDELINES.md and LUMEX_SEO_INDEXING_POLICY.md.
 */

/** Last-resort approved origin. Overridable per deployment with VITE_SITE_URL. */
const DEFAULT_PRODUCTION_ORIGIN = 'https://lumex.am';

/** Production origin used by every canonical, alternate and structured-data URL. */
export const PRODUCTION_ORIGIN: string = resolveProductionOrigin(
  readEnv('VITE_SITE_URL'),
);

export const PRODUCTION_HOST: string = new URL(PRODUCTION_ORIGIN).hostname;

/** Search Console verification token, injected only when the owner supplies one. */
export const GOOGLE_SITE_VERIFICATION: string = readEnv(
  'VITE_GOOGLE_SITE_VERIFICATION',
);

export type DeploymentEnvironment =
  | 'production'
  | 'preview'
  | 'development'
  | 'local'
  | 'test';

/**
 * Pure classifier (exported for tests): production builds are indexable only on
 * the approved production host. Every other host - Vercel previews, staging
 * domains, localhost, unknown domains - stays out of the index.
 */
export function classifyDeployment(input: {
  isProductionBuild: boolean;
  mode: string;
  hostname: string;
  productionHost?: string;
}): DeploymentEnvironment {
  if (input.mode === 'test') return 'test';
  const host = normalizeHost(input.hostname);
  if (!input.isProductionBuild) {
    return host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '' ||
      host.endsWith('.local')
      ? 'local'
      : 'development';
  }
  if (!host) return 'production';
  const approvedHost = normalizeHost(input.productionHost ?? PRODUCTION_HOST);
  if (host === approvedHost || host === `www.${approvedHost}`) return 'production';
  if (host.endsWith('.vercel.app')) return 'preview';
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
    return 'local';
  }
  // An unapproved production host is treated as a preview deployment: indexing
  // stays restricted until the approved domain is pointed at this build.
  return 'preview';
}

export function isIndexableDeployment(env: DeploymentEnvironment): boolean {
  return env === 'production';
}

const CURRENT_ENVIRONMENT: DeploymentEnvironment = classifyDeployment({
  isProductionBuild: Boolean(import.meta.env.PROD),
  mode: import.meta.env.MODE,
  hostname: typeof window === 'undefined' ? '' : window.location.hostname,
});

export function getDeploymentEnvironment(): DeploymentEnvironment {
  return CURRENT_ENVIRONMENT;
}

export function isIndexableEnvironment(): boolean {
  return isIndexableDeployment(CURRENT_ENVIRONMENT);
}

// --------------------------------------------------------------- URL helpers

/** Non-canonical query keys: filters, sorting, tracking and the language switch. */
const NON_CANONICAL_PARAMS = new Set([
  'lang',
  'q',
  'category',
  'brand',
  'spec',
  'minPrice',
  'maxPrice',
  'inStock',
  'discounted',
  'sort',
  'pageSize',
  'view',
  'gclid',
  'fbclid',
  'yclid',
  'msclkid',
  'ref',
]);

/** Sorting/page-size/language never change the indexable identity of a page. */
export const NON_FILTER_PARAMS = new Set(['lang', 'page', 'sort', 'pageSize', 'view']);

export function normalizePathname(pathname: string): string {
  let path = pathname.trim();
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
}

function isTrackingParam(key: string): boolean {
  return key.startsWith('utm_') || NON_CANONICAL_PARAMS.has(key);
}

/** Absolute URL on the approved production origin. */
export function absoluteUrl(pathname: string, search = ''): string {
  const path = normalizePathname(pathname);
  const params = new URLSearchParams(search);
  for (const key of Array.from(params.keys())) {
    if (isTrackingParam(key)) params.delete(key);
  }
  const query = params.toString();
  return `${PRODUCTION_ORIGIN}${path}${query ? `?${query}` : ''}`;
}

/**
 * Canonical URL for the current page.
 *
 * - Always absolute and on the approved production origin.
 * - Keeps only the pagination state; filters, sorting, internal searches,
 *   tracking parameters and the language switch are removed.
 * - Armenian (`hy`) uses the clean URL, Russian (`ru`) self-canonicalizes on
 *   `?lang=ru` so translated pages are not collapsed into the Armenian page.
 */
export function buildCanonicalUrl(
  pathname: string,
  search: string,
  lang: Locale,
): string {
  const path = normalizePathname(pathname);
  const source = new URLSearchParams(search);
  const page = source.get('page');
  const params = new URLSearchParams();
  if (page && /^\d+$/.test(page) && Number(page) > 1) {
    params.set('page', String(Number(page)));
  }
  if (lang === 'ru') params.set('lang', 'ru');
  const query = params.toString();
  return `${PRODUCTION_ORIGIN}${path}${query ? `?${query}` : ''}`;
}

/** Strips the language switch and returns the language-neutral path + query. */
export function stripLanguageParam(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('lang');
  return params.toString();
}

/** Crawlable URL for one language version of the current page. */
export function buildLanguageUrl(
  pathname: string,
  search: string,
  lang: Locale,
): string {
  const path = normalizePathname(pathname);
  const params = new URLSearchParams(stripLanguageParam(search));
  for (const key of Array.from(params.keys())) {
    if (key.startsWith('utm_')) params.delete(key);
  }
  if (lang === 'ru') params.set('lang', 'ru');
  const query = params.toString();
  return `${PRODUCTION_ORIGIN}${path}${query ? `?${query}` : ''}`;
}

/** Relative href for in-app language links (keeps the SPA on the same origin). */
export function buildLanguageHref(
  pathname: string,
  search: string,
  lang: Locale,
): string {
  const path = normalizePathname(pathname);
  const params = new URLSearchParams(stripLanguageParam(search));
  if (lang === 'ru') params.set('lang', 'ru');
  const query = params.toString();
  return `${path}${query ? `?${query}` : ''}`;
}

export type LanguageAlternates = {
  hy: string;
  ru: string;
  'x-default': string;
};

/**
 * Reciprocal hreflang set for one page. Armenian is the primary market
 * language and therefore the `x-default` target.
 */
export function buildLanguageAlternates(
  pathname: string,
  search: string,
): LanguageAlternates {
  const cleanSearch = stripLanguageParam(search);
  return {
    hy: buildLanguageUrl(pathname, cleanSearch, 'hy'),
    ru: buildLanguageUrl(pathname, cleanSearch, 'ru'),
    'x-default': buildLanguageUrl(pathname, cleanSearch, 'hy'),
  };
}

/** Reads a valid `?lang=` value from a raw search string. */
export function getLanguageFromSearch(search: string): Locale | null {
  const value = new URLSearchParams(search).get('lang');
  return value === 'ru' ? 'ru' : value === 'hy' ? 'hy' : null;
}

/** `<html lang>` / Open Graph locale pair for the active language. */
export function getLocaleTags(lang: Locale): {
  htmlLang: Locale;
  ogLocale: string;
  ogLocaleAlternate: string;
} {
  return lang === 'ru'
    ? { htmlLang: 'ru', ogLocale: 'ru_RU', ogLocaleAlternate: 'hy_AM' }
    : { htmlLang: 'hy', ogLocale: 'hy_AM', ogLocaleAlternate: 'ru_RU' };
}

/**
 * True when the current URL carries a state that should not be indexed:
 * category/brand/spec/price/stock/discount filters or an internal search.
 * Sorting, page size, pagination and the language switch are not filters.
 */
export function hasSeoFilterParams(search: string): boolean {
  const params = new URLSearchParams(search);
  for (const key of params.keys()) {
    if (key.startsWith('utm_')) continue;
    if (!NON_FILTER_PARAMS.has(key)) return true;
  }
  return false;
}

// ------------------------------------------------------------ route families

export type RouteFamily =
  | 'home'
  | 'catalog'
  | 'category'
  | 'brands'
  | 'brand'
  | 'product'
  | 'editorial'
  | 'legal'
  | 'search'
  | 'commerce'
  | 'account'
  | 'auth'
  | 'admin'
  | 'internal';

/** Classifies a pathname into the documented indexing families. */
export function classifyRoute(pathname: string): RouteFamily {
  const path = normalizePathname(pathname);
  if (path === '/') return 'home';
  if (path === '/catalog') return 'catalog';
  if (path.startsWith('/category/')) return 'category';
  if (path === '/brands') return 'brands';
  if (path.startsWith('/brand/') || path.startsWith('/brands/')) return 'brand';
  if (path.startsWith('/product/')) return 'product';
  if (path === '/faq' || path === '/contact' || path.startsWith('/page/')) {
    return 'editorial';
  }
  if (path.startsWith('/legal/')) return 'legal';
  if (path === '/search') return 'search';
  if (
    path === '/wishlist' ||
    path === '/compare' ||
    path === '/cart' ||
    path === '/checkout' ||
    path === '/invoice' ||
    path === '/payment-simulator' ||
    path === '/order-confirmation' ||
    path === '/track-order'
  ) {
    return 'commerce';
  }
  if (path.startsWith('/account')) return 'account';
  if (
    path === '/login' ||
    path === '/register' ||
    path === '/forgot-password' ||
    path === '/reset-password' ||
    path === '/verify-email' ||
    path === '/403'
  ) {
    return 'auth';
  }
  if (path.startsWith('/admin')) return 'admin';
  return 'internal';
}

const INDEXABLE_FAMILIES: ReadonlySet<RouteFamily> = new Set([
  'home',
  'catalog',
  'category',
  'brands',
  'brand',
  'product',
  'editorial',
  'legal',
]);

/** Route family that may be indexed in a production deployment. */
export function isIndexableRouteFamily(family: RouteFamily): boolean {
  return INDEXABLE_FAMILIES.has(family);
}

// ------------------------------------------------------------------ helpers

function readEnv(key: string): string {
  const env = import.meta.env as Record<string, string | undefined>;
  return (env[key] ?? '').trim();
}

function resolveProductionOrigin(configured: string): string {
  const normalized = normalizeHttpsOrigin(configured);
  return normalized ?? DEFAULT_PRODUCTION_ORIGIN;
}

function normalizeHttpsOrigin(value: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

function normalizeHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^www\./, '');
}
