/**
 * Single source for the storefront brand name used in document titles.
 *
 * Everything visitor-facing (SEO titles, `<title>`, `og:site_name`, invoice
 * headers, chat auto-reply sender) must resolve the brand from the CMS
 * `siteInfo` content + `settings.storeName` via `useSiteBrand()`. These
 * constants only serve as the last-resort seed fallback and must stay in sync
 * with `services/contentSeed.ts`.
 */

export const DEFAULT_BRAND_NAME = 'LUMEX';

/** `%s` is replaced with the page title; keep the em-dash separator. */
export const DEFAULT_TITLE_TEMPLATE = `%s — ${DEFAULT_BRAND_NAME}`;

/** Trailing " — Brand" / " | Brand" / " · Brand" segment of a composed title. */
const TRAILING_BRAND_SEGMENT = /\s*[—–|·•]\s*([^—–|·•]{1,80})$/u;

export function resolveBrandName(brandName?: string | null): string {
  return brandName == null ? DEFAULT_BRAND_NAME : brandName.trim();
}

export function resolveTitleTemplate(titleTemplate?: string | null): string {
  return titleTemplate == null ? DEFAULT_TITLE_TEMPLATE : titleTemplate.trim();
}

export function formatBrandTitle(
  pageTitle: string,
  template?: string | null,
  brandName?: string | null,
): string {
  const brand = resolveBrandName(brandName);
  const tpl = resolveTitleTemplate(template);
  const cleanTitle = pageTitle.replace(/\s+/g, ' ').trim();
  if (!tpl) return '';
  if (!brand) return cleanTitle;
  if (!cleanTitle) return brand;
  const applied = tpl.includes('%s')
    ? tpl.replace(/%s/g, cleanTitle)
    : `${cleanTitle} — ${brand}`;
  return brand !== DEFAULT_BRAND_NAME && applied.includes(DEFAULT_BRAND_NAME)
    ? applied.split(DEFAULT_BRAND_NAME).join(brand)
    : applied;
}

/**
 * Normalises a page title so its trailing brand segment matches the brand
 * configured in admin.
 *
 * - Titles that already end with the configured brand (or the seed brand) are
 *   rebuilt with the configured brand, so an admin rename propagates without
 *   touching every page / i18n string.
 * - Titles without any brand segment get the brand appended through the
 *   configured template (the previous per-page `— LUMEX` behaviour).
 * - An empty title resolves to the brand itself.
 */
export function resolveBrandTitle(
  pageTitle: string,
  brandName?: string | null,
  titleTemplate?: string | null,
): string {
  if (titleTemplate != null && !titleTemplate.trim()) return '';
  const brand = resolveBrandName(brandName);
  const lowerBrand = brand.toLocaleLowerCase();
  const cleanTitle = pageTitle.replace(/\s+/g, ' ').trim();
  if (!cleanTitle) return brand;
  if (cleanTitle.toLocaleLowerCase() === lowerBrand) return brand;

  const knownBrands = new Set([lowerBrand, DEFAULT_BRAND_NAME.toLocaleLowerCase()]);
  const match = cleanTitle.match(TRAILING_BRAND_SEGMENT);
  let base = cleanTitle;
  if (match && match.index !== undefined) {
    const segment = match[1].trim().toLocaleLowerCase();
    if (knownBrands.has(segment)) {
      base = cleanTitle.slice(0, match.index).trim();
    }
  }

  if (!base) return brand;
  if (base.toLocaleLowerCase() === lowerBrand) return brand;
  return formatBrandTitle(base, titleTemplate, brand);
}
