import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SEED_BRANDS,
  SEED_CATEGORIES,
} from '../src/services/catalogSeedData.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.resolve(rootDir, 'public');

const BASE_URL = (process.env.SITE_URL || 'https://lumex.am').replace(/\/+$/, '');
const REFERENCE_NOW_MS = new Date('2026-01-01T00:00:00.000Z').getTime();

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildEntry(loc, lastmod, changefreq, priority) {
  return [
    '  <url>',
    `    <loc>${escapeXml(`${BASE_URL}${loc}`)}</loc>`,
    `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
    `    <changefreq>${escapeXml(changefreq)}</changefreq>`,
    `    <priority>${escapeXml(priority)}</priority>`,
    '  </url>',
  ].join('\n');
}

const staticDate = '2026-01-01';
const entries = [];

// Core static public routes
entries.push(buildEntry('/', staticDate, 'daily', '1.0'));
entries.push(buildEntry('/catalog', staticDate, 'daily', '0.9'));
entries.push(buildEntry('/brands', staticDate, 'weekly', '0.8'));
entries.push(buildEntry('/wishlist', staticDate, 'weekly', '0.6'));
entries.push(buildEntry('/compare', staticDate, 'weekly', '0.6'));
entries.push(buildEntry('/faq', staticDate, 'monthly', '0.6'));
entries.push(buildEntry('/contact', staticDate, 'monthly', '0.5'));

// Legal pages
for (const legalPath of [
  '/legal/delivery',
  '/legal/returns',
  '/legal/privacy',
  '/legal/terms',
]) {
  entries.push(buildEntry(legalPath, staticDate, 'monthly', '0.3'));
}

// Categories
for (const cat of SEED_CATEGORIES) {
  entries.push(buildEntry(`/category/${cat.slug}`, staticDate, 'weekly', '0.8'));
}

// Brands
for (const brand of SEED_BRANDS) {
  entries.push(buildEntry(`/brand/${brand.slug}`, staticDate, 'weekly', '0.8'));
}

// Active seeded products (290 active out of 300; i >= 290 are inactive)
for (let i = 0; i < 290; i++) {
  const num = i + 1;
  const category = SEED_CATEGORIES[i % SEED_CATEGORIES.length];
  const brand =
    SEED_BRANDS[(i * 3 + Math.floor(i / 20)) % SEED_BRANDS.length];
  const slug = `${brand.slug}-${category.slug}-${num}`;
  const createdOffsetDays = i % 90;
  const lastmod = new Date(
    REFERENCE_NOW_MS - createdOffsetDays * 24 * 60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 10);
  entries.push(buildEntry(`/product/${slug}`, lastmod, 'weekly', '0.7'));
}

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...entries,
  '</urlset>',
  '',
].join('\n');

if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

const outFile = path.resolve(publicDir, 'sitemap.xml');
fs.writeFileSync(outFile, xml, 'utf8');
console.log(`Generated sitemap.xml with ${entries.length} URLs at ${outFile}`);
