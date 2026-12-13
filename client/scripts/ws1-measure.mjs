/**
 * Workstream 1 sticky-bar audit: measures fixed bottom bars (and their
 * children) at narrow widths for horizontal overflow / child collisions.
 *
 *   node scripts/ws1-measure.mjs [--base=http://127.0.0.1:3000]
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value];
  }),
);
const BASE = args.get('base') || 'http://127.0.0.1:3000';
const WIDTHS = [320, 390];
const LOCALES = ['hy', 'ru'];
mkdirSync('docs/ux/ws1/after/bars', { recursive: true });

const browser = await chromium.launch();
const results = [];

async function newPage(locale, width) {
  const context = await browser.newContext({
    viewport: { width, height: 764 },
    locale: locale === 'hy' ? 'hy-AM' : 'ru-RU',
  });
  await context.addInitScript((lang) => {
    localStorage.setItem('lumex_lang', lang);
    localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, locale);
  const page = await context.newPage();
  return { context, page };
}

async function addToCart(page) {
  const button = page.locator('main button:has(svg.lucide-shopping-cart)').first();
  await button.click({ timeout: 10000 });
  await page.waitForTimeout(800);
}

async function auditBars(page, route, locale, width) {
  return page.evaluate(
    ({ route, locale, width }) => {
      const bars = [...document.querySelectorAll('body *')].filter((el) => {
        const style = getComputedStyle(el);
        if (style.position !== 'fixed') return false;
        const rect = el.getBoundingClientRect();
        if (rect.height > 220) return false;
        if (rect.width < window.innerWidth * 0.8) return false;
        return rect.top > window.innerHeight * 0.5;
      });
      return bars.map((bar) => {
        const barRect = bar.getBoundingClientRect();
        const kids = [...bar.children].map((child) => {
          const rect = child.getBoundingClientRect();
          return {
            tag: child.tagName.toLowerCase(),
            text: (child.textContent || '').trim().slice(0, 40),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
            overflowsRight: Math.round(rect.right - barRect.right),
            overflowsLeft: Math.round(barRect.left - rect.left),
          };
        });
        const collisions = [];
        const leaves = [...bar.querySelectorAll('*')].filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 20 && rect.height > 14 && (el.textContent || '').trim();
        });
        for (let i = 0; i < leaves.length; i += 1) {
          for (let j = i + 1; j < leaves.length; j += 1) {
            const a = leaves[i].getBoundingClientRect();
            const b = leaves[j].getBoundingClientRect();
            if (leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (overlapX > 4 && overlapY > 4) {
              collisions.push({
                a: (leaves[i].textContent || '').trim().slice(0, 24),
                b: (leaves[j].textContent || '').trim().slice(0, 24),
                overlapX: Math.round(overlapX),
                overlapY: Math.round(overlapY),
              });
            }
          }
        }
        return {
          route,
          locale,
          width,
          className: bar.className.slice(0, 120),
          rect: {
            left: Math.round(barRect.left),
            right: Math.round(barRect.right),
            top: Math.round(barRect.top),
            height: Math.round(barRect.height),
          },
          scrollOverflow: bar.scrollWidth - bar.clientWidth,
          kids,
          collisions,
        };
      });
    },
    { route, locale, width },
  );
}

for (const locale of LOCALES) {
  for (const width of WIDTHS) {
    const { context, page } = await newPage(locale, width);
    await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' });
    await page.locator('main').first().waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    const productHref = await page
      .locator('main a[href^="/product/"]')
      .first()
      .getAttribute('href');
    if (!productHref) {
      results.push({ route: 'catalog', locale, width, error: 'no product link' });
      await context.close();
      continue;
    }

    await page.goto(`${BASE}${productHref}`, { waitUntil: 'networkidle' });
    await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(800);
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.waitForTimeout(400);
    results.push(...(await auditBars(page, 'product', locale, width)));
    await page.screenshot({ path: `docs/ux/ws1/after/bars/product-${locale}-${width}.png` });

    await addToCart(page);
    await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
    await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.waitForTimeout(400);
    results.push(...(await auditBars(page, 'cart', locale, width)));
    await page.screenshot({ path: `docs/ux/ws1/after/bars/cart-${locale}-${width}.png` });

    await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
    await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(800);
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.waitForTimeout(400);
    results.push(...(await auditBars(page, 'checkout', locale, width)));
    await page.screenshot({ path: `docs/ux/ws1/after/bars/checkout-${locale}-${width}.png` });

    await context.close();
  }
}

await browser.close();
writeFileSync(
  'docs/ux/ws1/after/bars/report.json',
  JSON.stringify(results, null, 2),
);
for (const row of results) {
  if (row.error) {
    console.log(`${row.route} ${row.locale} ${row.width} ERROR ${row.error}`);
    continue;
  }
  const kids = row.kids
    .map((kid) => `${kid.tag}:${kid.width}(${kid.left}-${kid.right})`)
    .join(' ');
  console.log(
    `${row.route} ${row.locale} ${row.width} top=${row.rect.top} h=${row.rect.height} overflow=${row.scrollOverflow} collisions=${row.collisions.length} | ${kids}`,
  );
  for (const collision of row.collisions) {
    console.log(
      `  COLLISION "${collision.a}" / "${collision.b}" ${collision.overlapX}x${collision.overlapY}`,
    );
  }
}
