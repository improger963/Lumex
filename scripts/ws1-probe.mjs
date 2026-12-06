/**
 * Workstream 1 storefront probe: overflow matrix, axe scan, screenshots.
 *
 *   node scripts/ws1-probe.mjs --mode=before [--base=http://127.0.0.1:3000]
 *
 * Writes screenshots to docs/ux/ws1/<mode>/ and a JSON report to
 * docs/ux/ws1/<mode>/report.json.
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value];
  }),
);
const MODE = args.get('mode') || 'before';
const BASE = args.get('base') || process.env.PROBE_URL || 'http://127.0.0.1:3000';
const OUT = resolve('docs/ux/ws1', MODE);
const AXE_PATH = resolve('node_modules/axe-core/axe.min.js');
mkdirSync(OUT, { recursive: true });

const LOCALES = ['hy', 'ru'];
const SHOT_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
const MEASURE_WIDTHS = [320, 390, 768, 1024, 1440, 2560];
const ROUTES = [
  { id: 'home', path: '/' },
  { id: 'catalog', path: '/catalog' },
  { id: 'search', path: '/search?q=ան' },
  { id: 'product', path: null },
  { id: 'cart', path: '/cart' },
  { id: 'checkout', path: '/checkout' },
  { id: 'wishlist', path: '/wishlist' },
  { id: 'compare', path: '/compare' },
  { id: 'track-order', path: '/track-order' },
  { id: 'login', path: '/login' },
  { id: 'styleguide', path: '/dev/styleguide' },
];

const report = { mode: MODE, base: BASE, startedAt: new Date().toISOString(), routes: {}, shots: [], issues: [] };

function note(issue) {
  report.issues.push(issue);
  console.log(`ISSUE ${issue.kind} ${issue.locale} ${issue.width} ${issue.route}: ${issue.detail}`);
}

async function bootstrap(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.locator('main').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(600);
  const catalogHref = await page
    .locator('header a[href^="/category/"]')
    .first()
    .getAttribute('href')
    .catch(() => null);
  await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' });
  const productLink = page.locator('main article a[href^="/product/"]').first();
  await productLink.waitFor({ state: 'visible', timeout: 20000 });
  const slug = await productLink.getAttribute('href');
  return { catalogHref, productPath: slug };
}

async function addCartItem(page, productPath) {
  await page.goto(`${BASE}${productPath}`, { waitUntil: 'networkidle' });
  const add = page.locator('main button:has(svg.lucide-shopping-cart)').first();
  await add.waitFor({ state: 'visible', timeout: 15000 });
  await add.click();
  await page.waitForTimeout(900);
  const close = page.locator('[role="dialog"] button[aria-label]').last();
  if (await close.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape').catch(() => {});
  }
}

async function measure(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const overflow = doc.scrollWidth - window.innerWidth;
    const offenders = [];
    if (overflow > 1) {
      const nodes = document.querySelectorAll('body *');
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right > window.innerWidth + 1.5 || rect.left < -1.5) {
          const style = getComputedStyle(node);
          if (style.position === 'fixed') continue;
          offenders.push({
            tag: node.tagName.toLowerCase(),
            cls: (node.className || '').toString().slice(0, 120),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
          });
          if (offenders.length >= 6) break;
        }
      }
    }
    return {
      overflow,
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      offenders,
    };
  });
}

async function axeScan(page) {
  await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return res.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.length,
      target: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
      summary: v.nodes[0]?.failureSummary?.slice(0, 220) || '',
    }));
  });
  return result;
}

const browser = await chromium.launch();

for (const locale of LOCALES) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
  });
  await context.addInitScript((lang) => {
    window.localStorage.setItem('lumex_lang', lang);
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, locale);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 200));
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err).slice(0, 200)}`));

  const { catalogHref, productPath } = await bootstrap(page);
  await addCartItem(page, productPath);
  const routes = [
    ...ROUTES.map((r) =>
      r.id === 'product' ? { ...r, path: productPath } : r,
    ),
  ];
  if (catalogHref) {
    routes.push({ id: 'category', path: catalogHref });
  }

  for (const width of MEASURE_WIDTHS) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 900 });
    for (const route of routes) {
      errors.length = 0;
      await page.goto(`${BASE}${route.path}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(route.id === 'home' ? 1400 : 900);
      const m = await measure(page);
      const key = `${locale}:${width}:${route.id}`;
      report.routes[key] = { path: route.path, overflow: m.overflow, scrollWidth: m.scrollWidth, innerWidth: m.innerWidth, errors: [...errors] };
      if (m.overflow > 0) note({ kind: 'overflow', locale, width, route: route.id, detail: `${m.overflow}px ${JSON.stringify(m.offenders)}` });
      if (errors.length) note({ kind: 'console', locale, width, route: route.id, detail: errors.slice(0, 2).join(' | ') });

      const wantsShot = SHOT_VIEWPORTS.some((v) => v.width === width) && route.id !== 'login' && route.id !== 'styleguide';
      const wantsAxe = (width === 390 || width === 1440) && ['home', 'catalog', 'product', 'cart', 'checkout', 'search'].includes(route.id);
      if (wantsAxe) {
        const violations = await axeScan(page);
        const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        report.routes[key].axe = violations;
        if (serious.length) note({ kind: 'axe', locale, width, route: route.id, detail: JSON.stringify(serious) });
      }
      if (wantsShot) {
        const file = resolve(OUT, `${route.id}-${locale}-${width}.png`);
        await page.screenshot({ path: file, fullPage: true });
        report.shots.push(file);
      }
    }
  }
  await context.close();
}

await browser.close();
report.finishedAt = new Date().toISOString();
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\nWrote ${report.shots.length} screenshots and ${report.issues.length} issues to ${OUT}`);
