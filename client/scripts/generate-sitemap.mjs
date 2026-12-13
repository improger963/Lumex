import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SEED_BRANDS,
  SEED_CATEGORIES,
} from '../src/services/catalogSeedData.mjs';

/**
 * Builds the XML sitemap architecture described in LUMEX_SEO_GUIDELINES.md:
 * one sitemap index plus typed child sitemaps, every URL emitted as the
 * canonical production URL with reciprocal Armenian/Russian hreflang
 * alternates. `lastmod` is intentionally omitted: the demo store has no
 * trustworthy per-resource modification timestamps and fabricated dates are
 * worse than none.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.resolve(rootDir, 'public');
const sitemapsDir = path.resolve(publicDir, 'sitemaps');

const RAW_ORIGIN =
  process.env.VITE_SITE_URL || process.env.SITE_URL || 'https://lumex.am';
const BASE_URL = resolveOrigin(RAW_ORIGIN);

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

const CATEGORIES = SEED_CATEGORIES.map((category) => `/category/${category.slug}`);
const BRANDS = SEED_BRANDS.map((brand) => `/brand/${brand.slug}`);

// Active seeded products (290 of 300; index >= 290 is inactive) follow the
// documented slug pattern `${brand.slug}-${category.slug}-${num}`.
const PRODUCTS = [];
for (let i = 0; i < 290; i += 1) {
  const num = i + 1;
  const category = SEED_CATEGORIES[i % SEED_CATEGORIES.length];
  const brand =
    SEED_BRANDS[(i * 3 + Math.floor(i / 20)) % SEED_BRANDS.length];
  PRODUCTS.push(`/product/${brand.slug}-${category.slug}-${num}`);
}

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
