/**
 * Workstream 07 — full responsive / fixed-layer matrix.
 *
 * Loads every storefront, account and admin route on the production preview at
 * the 16 widths mandated by the QA brief, in hy and ru, and records:
 *   - page-level horizontal overflow (documentElement.scrollWidth - clientWidth)
 *   - elements that stick out of the viewport outside a scrollable container
 *   - collisions between bottom-anchored fixed layers (nav, purchase bar,
 *     support dock, back-to-top, cookie consent, chat panel)
 *   - controls that collapsed to an unusable size
 *   - console errors, page errors and same-origin failed requests
 *
 * Usage:  node scripts/qa-matrix.mjs [--json] [--shot]
 * Env:    PROBE_URL   reuse a running preview instead of spawning one
 *         QA_OUT_DIR  artifact directory (default ../lumex-qa-ws7)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const BASE_URL = process.env.PROBE_URL || 'http://127.0.0.1:4193';
const JSON_MODE = process.argv.includes('--json');
const SHOT = process.argv.includes('--shot');
const OUT_DIR = path.resolve(process.env.QA_OUT_DIR || path.join('..', 'lumex-qa-ws7'));

const VIEWPORTS = [
  ['320x568', 320, 568, true],
  ['360x800', 360, 800, true],
  ['375x812', 375, 812, true],
  ['390x844', 390, 844, true],
  ['430x932', 430, 932, true],
  ['740x900', 740, 900, true],
  ['768x1024', 768, 1024, true],
  ['788x1024', 788, 1024, true],
  ['820x1180', 820, 1180, true],
  ['1024x768', 1024, 768, false],
  ['1280x800', 1280, 800, false],
  ['1366x768', 1366, 768, false],
  ['1440x900', 1440, 900, false],
  ['1536x864', 1536, 864, false],
  ['1920x1080', 1920, 1080, false],
  ['2560x1440', 2560, 1440, false],
].map(([name, width, height, touch]) => ({ name, width, height, touch }));

const PUBLIC_ROUTES = [
  '/',
  '/catalog',
  '/catalog?inStock=true&sort=price-asc',
  '/cart',
  '/checkout',
  '/wishlist',
  '/compare',
  '/track-order',
  '/contact',
  '/faq',
  '/legal/privacy',
  '/login',
  '/this-route-does-not-exist',
];

const ADMIN_ROUTES = [
  '/admin',
  '/admin/orders',
  '/admin/products',
  '/admin/products/new',
  '/admin/inventory',
  '/admin/finance',
  '/admin/settings',
  '/admin/content',
  '/admin/backup',
];

const ACCOUNT_ROUTES = ['/account', '/account/orders', '/account/addresses', '/account/notifications'];

const SHOT_ROUTES = new Set(['/', '/catalog', '/cart', '/checkout']);
const SHOT_WIDTHS = new Set(['320x568', '768x1024', '1024x768', '1440x900', '2560x1440']);

async function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server at ${url} did not become ready within ${timeoutMs}ms`);
}

function rectsOverlap(a, b) {
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

/** In-page measurement. Returns a plain object so it can cross the CDP bridge. */
function measure() {
  const vw = window.innerWidth;

  // Declared inside the page context: evaluated functions cannot close over the
  // Node-side helpers above.
  const overlap = (a, b) =>
    !(
      a.x + a.width <= b.x + 1 ||
      b.x + b.width <= a.x + 1 ||
      a.y + a.height <= b.y + 1 ||
      b.y + b.height <= a.y + 1
    );

  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const testId = el.getAttribute('data-testid');
    const layer = el.getAttribute('data-fixed-layer');
    const cls = typeof el.className === 'string' ? el.className.split(/\s+/).slice(0, 3).join('.') : '';
    return `${tag}${id}${testId ? `[${testId}]` : ''}${layer ? `{${layer}}` : ''}${cls ? `.${cls}` : ''}`;
  };

  const isVisible = (el) => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const inScrollX = (el) => {
    let node = el.parentElement;
    while (node && node !== document.body) {
      const style = getComputedStyle(node);
      if (/(auto|scroll|hidden|clip)/.test(`${style.overflowX}${style.overflow}`)) {
        if (node.scrollWidth > node.clientWidth + 1) return true;
      }
      node = node.parentElement;
    }
    return false;
  };

  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;

  const wide = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.right <= vw + 1 && r.left >= -1) continue;
    if (r.right > vw + 2 && !inScrollX(el)) {
      wide.push(`${describe(el)} right=${Math.round(r.right)}/${vw}`);
    }
    if (wide.length >= 6) break;
  }

  // Bottom-anchored fixed layers + back-to-top stack.
  const layers = [];
  for (const el of document.querySelectorAll(
    '[data-fixed-layer], .lumex-back-to-top, nav.safe-bottom, main div.fixed.inset-x-0',
  )) {
    if (!isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.top > window.innerHeight) continue;
    const key = describe(el);
    if (layers.some((layer) => layer.key === key)) continue;
    layers.push({ key, x: r.x, y: r.y, width: r.width, height: r.height });
  }
  const collisions = [];
  for (let i = 0; i < layers.length; i += 1) {
    for (let j = i + 1; j < layers.length; j += 1) {
      const a = layers[i];
      const b = layers[j];
      if (overlap(a, b)) collisions.push(`${a.key} ∩ ${b.key}`);
    }
  }

  // Controls that collapsed to an unusable size while carrying text.
  const squeezed = [];
  for (const el of document.querySelectorAll('button, a, [role="button"], h1, h2, h3')) {
    if (!isVisible(el)) continue;
    // Visually hidden helpers (skip links, sr-only labels) are 1x1 by design.
    const cls = typeof el.className === 'string' ? el.className : '';
    if (cls.includes('sr-only')) continue;
    const text = (el.textContent || '').trim();
    if (text.length < 2) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) {
      squeezed.push(`${describe(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    if (squeezed.length >= 5) break;
  }

  return {
    overflow,
    wide,
    collisions,
    layers: layers.map((layer) => `${layer.key}@${Math.round(layer.width)}x${Math.round(layer.height)}`),
    squeezed,
    headerHeight: document.querySelector('header')?.getBoundingClientRect().height ?? 0,
    mainText: (document.querySelector('main')?.textContent || '').trim().length,
  };
}

async function run() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npm run build first.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let server;
  if (!process.env.PROBE_URL) {
    server = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', '4193', '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
  }

  const executablePath = resolveExecutablePath();
  let browser;
  const results = [];
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

    for (const lang of ['hy', 'ru']) {
      for (const vp of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          hasTouch: vp.touch,
          isMobile: vp.touch && vp.width < 768,
          reducedMotion: 'reduce',
        });
        const page = await context.newPage();
        await page.addInitScript((l) => {
          window.localStorage.setItem('lumex_lang', l);
          window.localStorage.setItem('lumex_cookie_consent', 'accepted');
        }, lang);

        page.on('console', (msg) => {
          if (msg.type() !== 'error') return;
          const text = msg.text();
          if (text.includes('picsum.photos') || text.includes('WebSocket')) return;
          const origin = msg.location()?.url ?? '';
          if (/^https?:\/\/(?!127\.0\.0\.1|localhost)/.test(origin)) return;
          consoleErrors.push(`[${lang} ${vp.name}] ${text}`);
        });
        page.on('pageerror', (err) => pageErrors.push(`[${lang} ${vp.name}] ${err.message}`));
        page.on('requestfailed', (req) => {
          const url = req.url();
          if (!url.startsWith('http://127.0.0.1')) return;
          // ERR_ABORTED is the page being navigated away mid-chunk-load, not a defect.
          if (req.failure()?.errorText === 'net::ERR_ABORTED') return;
          failedRequests.push(`[${lang} ${vp.name}] ${url} :: ${req.failure()?.errorText}`);
        });

        const visit = async (route, group) => {
          await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(450);
          const data = await page.evaluate(measure);
          results.push({ lang, viewport: vp.name, route, group, ...data });
          if (SHOT && SHOT_WIDTHS.has(vp.name) && SHOT_ROUTES.has(route) && group === 'public') {
            await page.screenshot({
              path: path.join(OUT_DIR, `${route.replace(/\W+/g, '_') || 'home'}-${lang}-${vp.name}.png`),
            });
          }
        };

        for (const route of PUBLIC_ROUTES) await visit(route, 'public');

        // Product page: reuse the first real catalog link.
        await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'domcontentloaded' });
        const productHref = await page.evaluate(
          () => document.querySelector('main a[href^="/product/"]')?.getAttribute('href') || null,
        );
        if (productHref) await visit(productHref, 'public');

        // Customer account (guest → login redirect is measured as well).
        for (const route of ACCOUNT_ROUTES) await visit(route, 'account');

        // Admin console.
        await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded' });
        await page.fill('#admin-email', 'admin@lumex.am');
        await page.fill('#admin-password', 'admin123');
        await page.locator('form button[type="submit"]').click();
        await page.waitForURL(/\/admin$/, { timeout: 20000 });
        for (const route of ADMIN_ROUTES) await visit(route, 'admin');

        await context.close();
      }
    }

    const bad = results.filter(
      (r) => r.overflow > 1 || r.wide.length || r.collisions.length || r.squeezed.length,
    );
    const summary = {
      states: results.length,
      overflowStates: results.filter((r) => r.overflow > 1).length,
      wideStates: results.filter((r) => r.wide.length).length,
      collisionStates: results.filter((r) => r.collisions.length).length,
      squeezedStates: results.filter((r) => r.squeezed.length).length,
      consoleErrorCount: consoleErrors.length,
      pageErrorCount: pageErrors.length,
      failedRequestCount: failedRequests.length,
      consoleErrors: [...new Set(consoleErrors)].slice(0, 20),
      pageErrors: [...new Set(pageErrors)].slice(0, 20),
      failedRequests: [...new Set(failedRequests)].slice(0, 20),
      findings: bad.map((r) => ({
        lang: r.lang,
        viewport: r.viewport,
        route: r.route,
        overflow: r.overflow,
        wide: r.wide,
        collisions: r.collisions,
        squeezed: r.squeezed,
      })),
      emptyPages: results.filter((r) => r.mainText < 40).map((r) => `${r.lang} ${r.viewport} ${r.route}`),
    };

    fs.writeFileSync(path.join(OUT_DIR, 'qa-matrix.json'), JSON.stringify({ summary, results }, null, 2));

    if (JSON_MODE) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(
        `states=${summary.states} overflow=${summary.overflowStates} wide=${summary.wideStates} ` +
          `collisions=${summary.collisionStates} squeezed=${summary.squeezedStates} ` +
          `console=${summary.consoleErrorCount} page=${summary.pageErrorCount} reqfail=${summary.failedRequestCount}`,
      );
      for (const finding of summary.findings.slice(0, 40)) {
        console.log(
          `- ${finding.lang} ${finding.viewport} ${finding.route} overflow=${finding.overflow} ` +
            `${finding.wide.join('; ')} ${finding.collisions.join('; ')} ${finding.squeezed.join('; ')}`,
        );
      }
      for (const line of summary.consoleErrors) console.log(`  console: ${line}`);
      for (const line of summary.pageErrors) console.log(`  pageerror: ${line}`);
      for (const line of summary.failedRequests) console.log(`  requestfailed: ${line}`);
      console.log(`artifacts: ${OUT_DIR}`);
    }

    if (summary.overflowStates || summary.pageErrorCount || summary.consoleErrorCount || summary.collisionStates) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    if (server?.pid) {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
