import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Builds the XML sitemap architecture described in LUMEX_SEO_GUIDELINES.md:
 * one sitemap index plus typed child sitemaps, every URL emitted as the
 * canonical production URL with reciprocal Armenian/Russian hreflang
 * alternates. `lastmod` is intentionally omitted: the server's per-resource
 * modification timestamps are not exposed publicly and fabricated dates are
 * worse than none.
 *
 * Catalog slugs (categories, brands, products) are read from the real backend
 * — there is no seeded catalog in the repository (§ real-backend-only). When
 * the API is unreachable the dynamic urlsets stay empty and the build warns;
 * static pages are always emitted.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.resolve(rootDir, 'public');
const sitemapsDir = path.resolve(publicDir, 'sitemaps');

const RAW_ORIGIN =
  process.env.VITE_SITE_URL || process.env.SITE_URL || 'https://lumex.am';
const BASE_URL = resolveOrigin(RAW_ORIGIN);
const API_BASE = (process.env.LUMEX_API_URL || 'http://localhost:8000/api/v1/catalog').replace(/\/+$/, '');

async function fetchJson(pathname, searchParams = {}) {
  const url = new URL(`${API_BASE}${pathname}`);
  for (const [key, value] of Object.entries(searchParams)) url.searchParams.set(key, String(value));
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`${pathname}: HTTP ${response.status}`);
  return response.json();
}

/** Collects every published slug the live catalog exposes, paginating fully. */
async function collectCatalogSlugs() {
  const categories = [];
  const brands = [];
  const products = [];
  try {
    const categoryPage = await fetchJson('/categories');
    for (const category of categoryPage.items ?? []) {
      if (category.slug) categories.push(`/category/${category.slug}`);
    }
    const brandPage = await fetchJson('/brands');
    for (const brand of brandPage.items ?? []) {
      if (brand.slug) brands.push(`/brand/${brand.slug}`);
    }
    let page = 1;
    for (;;) {
      const productPage = await fetchJson('/products', { page, pageSize: 100 });
      for (const product of productPage.items ?? []) {
        if (product.slug) products.push(`/product/${product.slug}`);
      }
      if (page >= (productPage.totalPages ?? 1)) break;
      page += 1;
    }
  } catch (error) {
    console.warn(
      `[sitemap] Catalog API unreachable (${API_BASE}): ${error.message}. ` +
        'Dynamic urlsets will be empty; start the backend before a full build.',
    );
  }
  return { categories, brands, products };
}

function resolveOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') {
      throw new Error('SITE_URL must use https');
    }
    return `${url.protocol}//${url.host}`;
  } catch {
    console.warn(
      `[sitemap] Ignoring invalid site origin "${value}"; using https://lumex.am`,
    );
    return 'https://lumex.am';
  }
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Armenian is the default URL, Russian self-canonicalizes on ?lang=ru. */
function languageUrls(loc) {
  const path = loc.startsWith('/') ? loc : `/${loc}`;
  const hy = `${BASE_URL}${path}`;
  const ru = `${BASE_URL}${path}${path.includes('?') ? '&' : '?'}lang=ru`;
  return { hy, ru };
}

function buildUrlEntry(loc) {
  const { hy, ru } = languageUrls(loc);
  return [
    '  <url>',
    `    <loc>${escapeXml(hy)}</loc>`,
    `    <xhtml:link rel="alternate" hreflang="hy" href="${escapeXml(hy)}" />`,
    `    <xhtml:link rel="alternate" hreflang="ru" href="${escapeXml(ru)}" />`,
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(hy)}" />`,
    '  </url>',
  ].join('\n');
}

function writeUrlset(name, locations) {
  const unique = Array.from(new Set(locations));
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...unique.map(buildUrlEntry),
    '</urlset>',
    '',
  ].join('\n');
  const file = path.resolve(sitemapsDir, `${name}.xml`);
  fs.writeFileSync(file, xml, 'utf8');
  console.log(`[sitemap] ${name}.xml: ${unique.length} URLs`);
  return unique.length;
}

function writeSitemapIndex(names) {
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...names.map(
      (name) =>
        `  <sitemap><loc>${escapeXml(`${BASE_URL}/sitemaps/${name}.xml`)}</loc></sitemap>`,
    ),
    '</sitemapindex>',
    '',
  ].join('\n');
  fs.writeFileSync(path.resolve(publicDir, 'sitemap.xml'), xml, 'utf8');
  console.log(`[sitemap] sitemap.xml index: ${names.length} child sitemaps`);
}

// Only crawlable, indexable public routes belong here. User-state pages
// (/wishlist, /compare, /cart), checkout/auth flows, admin and the internal
// search results are excluded by policy.
const PAGES = [
  '/',
  '/catalog',
  '/brands',
  '/faq',
  '/contact',
  '/legal/delivery',
  '/legal/returns',
  '/legal/privacy',
  '/legal/terms',
];

const { categories: CATEGORIES, brands: BRANDS, products: PRODUCTS } = await collectCatalogSlugs();

fs.mkdirSync(sitemapsDir, { recursive: true });

const children = [
  ['pages', PAGES],
  ['categories', CATEGORIES],
  ['brands', BRANDS],
  ['products', PRODUCTS],
];

for (const [name, locations] of children) {
  writeUrlset(name, locations);
}
writeSitemapIndex(children.map(([name]) => name));
