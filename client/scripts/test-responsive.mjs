import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const BASE_URL = 'http://127.0.0.1:4182';
const JSON_MODE = process.argv.includes('--json');

async function waitForServer(url, timeoutMs = 25000) {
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

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568, touch: true },
  { name: '375x812', width: 375, height: 812, touch: true },
  { name: '390x844', width: 390, height: 844, touch: true },
  { name: '430x932', width: 430, height: 932, touch: true },
  { name: '667x375', width: 667, height: 375, touch: true },
  { name: '640x400', width: 640, height: 400, touch: false },
  { name: '768x1024', width: 768, height: 1024, touch: true },
  { name: '1024x768', width: 1024, height: 768, touch: false },
  { name: '1280x800', width: 1280, height: 800, touch: false },
  { name: '1440x900', width: 1440, height: 900, touch: false },
  { name: '1536x960', width: 1536, height: 960, touch: false },
  { name: '1920x1080', width: 1920, height: 1080, touch: false },
  { name: '2560x1080', width: 2560, height: 1080, touch: false },
];

const PUBLIC_ROUTES = ['/', '/catalog', '/cart', '/checkout', '/track-order', '/contact', '/login', '/faq', '/legal/privacy', '/legal/delivery'];
const ADMIN_ROUTES = [
  '/admin',
  '/admin/action-center',
  '/admin/orders',
  '/admin/products',
  '/admin/settings',
  '/admin/website',
  '/admin/website?tab=home',
  '/admin/website?tab=media',
];

async function auditCurrentPage(page, route, vp, lang, checkTouchTargets) {
  const result = await page.evaluate((shouldCheckTouch) => {
    const sw = document.documentElement.scrollWidth;
    const iw = window.innerWidth;
    const overflow = sw > iw + 1 ? { sw, iw } : null;

    const badInputs = [];
    const smallTouchTargets = [];

    if (shouldCheckTouch) {
      const inputs = Array.from(document.querySelectorAll('input, select, textarea')).filter((el) => {
        const r = el.getBoundingClientRect();
        const type = (el.getAttribute('type') || '').toLowerCase();
        const style = getComputedStyle(el);
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          r.height > 2 &&
          r.width > 2 &&
          el.getAttribute('aria-hidden') !== 'true' &&
          !['checkbox', 'radio', 'hidden', 'button', 'submit', 'reset'].includes(type)
        );
      });
      for (const el of inputs) {
        const fsPx = parseFloat(getComputedStyle(el).fontSize);
        if (fsPx < 16) {
          badInputs.push(`${el.tagName}#${el.id || el.name || 'anon'}:${fsPx.toFixed(1)}px`);
        }
      }

      const controls = Array.from(
        document.querySelectorAll(
          'button, [role="button"], [role="tab"], select, summary, [data-slot="checkbox"], [data-slot="switch"]',
        ),
      ).filter((el) => {
        if (el.hasAttribute('data-allow-compact')) return false;
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        return r.width > 0 && r.height > 0 && r.top >= -5 && r.top < window.innerHeight + 1200;
      });

      for (const el of controls) {
        const r = el.getBoundingClientRect();
        if (r.height < 43.5 || r.width < 43.5) {
          const text = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 32);
          smallTouchTargets.push(
            `${el.tagName.toLowerCase()}[${text || el.className.toString().slice(0, 24)}]:${Math.round(r.width)}x${Math.round(r.height)}`,
          );
        }
      }
    }

    return { overflow, badInputs, smallTouchTargets };
  }, checkTouchTargets);

  return { route, viewport: vp.name, lang, ...result };
}

async function run() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npm run build first.');
  }

  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', '4182', '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );

  let serverLogs = '';
  server.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  const executablePath = resolveExecutablePath();
  let browser;

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    const overflows = [];
    const inputViolations = [];
    const touchViolations = [];
    const consoleErrors = [];
    const consoleWarnings = [];
    const pageErrors = [];
    let checksRun = 0;

    for (const lang of ['hy', 'ru']) {
      for (const vp of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          hasTouch: vp.touch,
          isMobile: vp.touch && vp.width < 768,
        });
        const page = await context.newPage();

        await page.addInitScript((l) => {
          window.localStorage.setItem('lumex_lang', l);
          window.localStorage.setItem('lumex_cookie_consent', 'accepted');
        }, lang);

        page.on('console', (msg) => {
          const text = msg.text();
          if (text.includes('picsum.photos') || text.includes('WebSocket') || text.includes('ws://')) {
            return;
          }
          // Remote Google Fonts (and any other public-internet asset) fail in an
          // offline/sandboxed run. Those are environment failures, not app
          // regressions, so they are excluded by request origin.
          const origin = msg.location()?.url ?? '';
          if (/^https?:\/\/(?!127\.0\.0\.1|localhost)/.test(origin)) {
            return;
          }
          if (msg.type() === 'error') {
            consoleErrors.push(`[${vp.name} ${lang}] ${text}`);
          } else if (msg.type() === 'warning' && !text.includes('React Router')) {
            consoleWarnings.push(`[${vp.name} ${lang}] ${text}`);
          }
        });
        page.on('pageerror', (err) => {
          pageErrors.push(`[${vp.name} ${lang}] ${err.message}`);
        });

        const checkTouch = vp.name === '375x812';

        await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
        const productLink = page.locator('main article a[href^="/product/"]').first();
        await productLink.waitFor({ state: 'visible', timeout: 20000 });
        const productRoute = await productLink.getAttribute('href');
        if (!productRoute) throw new Error('Responsive audit could not resolve a catalog product URL.');

        const routes = [...PUBLIC_ROUTES, productRoute];
        for (const route of routes) {
          await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
          const res = await auditCurrentPage(page, route, vp, lang, checkTouch);
          checksRun++;
          if (res.overflow) overflows.push(`${vp.name} ${lang} ${route}: ${res.overflow.sw}>${res.overflow.iw}`);
          if (res.badInputs.length) inputViolations.push(`${vp.name} ${lang} ${route}: ${res.badInputs.join(', ')}`);
          if (res.smallTouchTargets.length) {
            touchViolations.push(`${vp.name} ${lang} ${route}: ${res.smallTouchTargets.slice(0, 8).join(', ')}`);
          }
        }

        if (['375x812', '768x1024', '1024x768', '1280x800', '1920x1080', '2560x1080'].includes(vp.name)) {
          await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
          await page.fill('#admin-email', 'admin@lumex.am');
          await page.fill('#admin-password', 'admin123');
          await page.locator('form button[type="submit"]').click();
          await page.waitForURL(/\/admin$/);

          for (const route of ADMIN_ROUTES) {
            await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
            const res = await auditCurrentPage(page, route, vp, lang, checkTouch);
            checksRun++;
            if (res.overflow) overflows.push(`${vp.name} ${lang} ${route}: ${res.overflow.sw}>${res.overflow.iw}`);
            if (res.badInputs.length) inputViolations.push(`${vp.name} ${lang} ${route}: ${res.badInputs.join(', ')}`);
            if (res.smallTouchTargets.length) {
              touchViolations.push(`${vp.name} ${lang} ${route}: ${res.smallTouchTargets.slice(0, 8).join(', ')}`);
            }
          }
        }

        await context.close();
      }
    }

    const summary = {
      checksRun,
      overflowCount: overflows.length,
      inputViolationCount: inputViolations.length,
      touchViolationCount: touchViolations.length,
      consoleErrorCount: consoleErrors.length,
      consoleWarningCount: consoleWarnings.length,
      pageErrorCount: pageErrors.length,
      overflows,
      inputViolations,
      touchViolations,
      consoleErrors,
      consoleWarnings,
      pageErrors,
    };

    if (JSON_MODE) {
      console.log(JSON.stringify(summary, null, 2));
    }

    const failures = [];
    if (overflows.length) failures.push(`Overflows (${overflows.length}): ${overflows.slice(0, 5).join(' | ')}`);
    if (inputViolations.length) failures.push(`Input font < 16px (${inputViolations.length}): ${inputViolations.slice(0, 5).join(' | ')}`);
    if (touchViolations.length) failures.push(`Touch targets < 44x44 (${touchViolations.length}): ${touchViolations.slice(0, 5).join(' | ')}`);
    if (consoleErrors.length) failures.push(`Console errors (${consoleErrors.length}): ${consoleErrors.slice(0, 5).join(' | ')}`);
    if (pageErrors.length) failures.push(`Page errors (${pageErrors.length}): ${pageErrors.slice(0, 5).join(' | ')}`);

    if (failures.length > 0) {
      if (!JSON_MODE) {
        console.error('FAIL test-responsive:\n - ' + failures.join('\n - '));
      }
      process.exit(1);
    }

    if (!JSON_MODE) {
      console.log(
        `PASS: test-responsive verified ${checksRun} route/viewport/locale states (0 overflows, 0 console/page errors, 0 <16px inputs, 0 <44px touch targets).`,
      );
    }
  } catch (err) {
    if (serverLogs) {
      console.error('Server logs:\n', serverLogs);
    }
    throw err;
  } finally {
    if (browser) {
      await browser.close();
    }
    try {
      if (server.pid) {
        process.kill(-server.pid, 'SIGTERM');
      }
    } catch {
      server.kill('SIGTERM');
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
