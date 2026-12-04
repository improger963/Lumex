import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');

const BASE_URL = 'http://127.0.0.1:4185';
const MODE = process.argv.includes('--mode=after') ? 'after' : 'before';
const OUT_DIR = path.resolve('docs/ux', MODE);

const EXECUTABLE_PATHS = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
].filter(Boolean);

function resolveExecutablePath() {
  for (const candidate of EXECUTABLE_PATHS) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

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

function assert(condition, message) {
  if (!condition) {
    throw new Error(`UX Verification Failed: ${message}`);
  }
}

async function waitStable(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(550);
}

async function setLanguage(page, lang) {
  await page.evaluate((l) => {
    localStorage.setItem('lumex_lang', l);
    localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, lang);
}

async function runAxeAudit(page, label) {
  await page.addScriptTag({ path: AXE_PATH });
  const results = await page.evaluate(async () => {
    // @ts-ignore axe injected globally
    return window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      },
    });
  });

  const seriousOrCritical = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  if (seriousOrCritical.length > 0) {
    const details = seriousOrCritical
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes, sample: ${v.nodes[0]?.html?.slice(0, 120)})`,
      )
      .join('\n  ');
    throw new Error(`axe-core violations on ${label}:\n  ${details}`);
  }
  return results.violations.length;
}

async function measureCls(page) {
  return page.evaluate(async () => {
    return await new Promise((resolve) => {
      let cls = 0;
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) {
              cls += entry.value;
            }
          }
        });
        observer.observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(cls);
        }, 400);
      } catch {
        resolve(0);
      }
    });
  });
}

async function captureMatrixForLangAndViewport(browser, lang, viewport, suffix) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!txt.includes('picsum.photos') && !txt.includes('WebSocket') && !txt.includes('ws://')) {
        consoleErrors.push(txt);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.addInitScript((l) => {
    window.localStorage.setItem('lumex_lang', l);
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, lang);

  // 1. Home
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await setLanguage(page, lang);
  await page.reload({ waitUntil: 'networkidle' });
  await waitStable(page);
  if (MODE === 'after') {
    const cls = await measureCls(page);
    assert(cls < 0.1, `High CLS (${cls.toFixed(4)}) on Home (${lang} ${suffix})`);
    await runAxeAudit(page, `home-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `home-${lang}-${suffix}.png`) });

  // 2. Catalog
  await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
  await page.locator('main article a[href^="/product/"]').first().waitFor({ state: 'visible', timeout: 15000 });
  await waitStable(page);
  if (MODE === 'after') {
    const cls = await measureCls(page);
    assert(cls < 0.1, `High CLS (${cls.toFixed(4)}) on Catalog (${lang} ${suffix})`);
    await runAxeAudit(page, `catalog-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `catalog-${lang}-${suffix}.png`) });

  // 3. Product detail
  await page.locator('main article a[href^="/product/"]').first().click();
  await page.waitForURL(/\/product\//);
  await page.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `product-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `product-${lang}-${suffix}.png`) });

  // Add item to cart
  const addBtn = page.locator('main button:has(svg.lucide-shopping-cart)').first();
  await addBtn.click();
  await page.waitForTimeout(450);

  // 4. Cart
  await page.goto(`${BASE_URL}/cart`, { waitUntil: 'networkidle' });
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `cart-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `cart-${lang}-${suffix}.png`) });

  // 5. Checkout
  await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'networkidle' });
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `checkout-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `checkout-${lang}-${suffix}.png`) });

  // Place a quick COD order so Track Order renders full timeline details
  await page.fill('#checkout-name', 'Արմեն Պողոսյան');
  await page.fill('#checkout-phone', '+37491234567');
  await page.fill('#checkout-email', 'armen@lumex.am');
  await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
  await page.locator('#checkout-street').waitFor({ state: 'visible' });
  await page.fill('#checkout-street', 'Կոմիտասի պող. 15');
  await page.fill('#checkout-building', '4');
  await page.fill('#checkout-address', 'Երևան, Կոմիտասի պող. 15');
  await page.locator('#checkout-address').blur();
  const step2Next = page.locator('main form div.flex.justify-end > button[type="button"]').first();
  await step2Next.scrollIntoViewIfNeeded();
  await step2Next.click();
  await page.locator('input[type="radio"][value="cash_on_delivery"]').waitFor({ state: 'visible' });
  await page.locator('input[type="radio"][value="cash_on_delivery"]').check();
  await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
  await page.locator('main form button[type="submit"]').first().click();
  await page.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 10000 });
  const ordMatch = new URL(page.url()).pathname.match(/ORD-[A-Z0-9-]+/i);
  const createdOrderId = ordMatch ? ordMatch[0] : '';

  // 6. Track Order (with active order)
  await page.goto(
    `${BASE_URL}/track-order?orderId=${encodeURIComponent(createdOrderId)}&phone=${encodeURIComponent('+37491234567')}`,
    { waitUntil: 'networkidle' },
  );
  if (createdOrderId) {
    await page.locator(`text=${createdOrderId}`).first().waitFor({ state: 'visible', timeout: 8000 });
  }
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `track-order-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `track-order-${lang}-${suffix}.png`) });

  // 7. Customer Account
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-email', 'customer1@lumex.am');
  await page.fill('#login-password', 'customer123');
  await page.locator('main form button[type="submit"]').click();
  await page.waitForURL(/\/account/);
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `account-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `account-${lang}-${suffix}.png`) });

  // 8. Admin Dashboard
  await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
  await page.fill('#admin-email', 'admin@lumex.am');
  await page.fill('#admin-password', 'admin123');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/admin$/);
  await page.locator('.recharts-surface').first().waitFor({ state: 'visible', timeout: 15000 });
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `admin-dashboard-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `admin-dashboard-${lang}-${suffix}.png`) });

  // 9. Admin Products
  await page.goto(`${BASE_URL}/admin/products`, { waitUntil: 'networkidle' });
  await page
    .locator(viewport.width >= 768 ? 'tbody tr' : 'main h1')
    .first()
    .waitFor({ state: 'visible', timeout: 12000 });
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `admin-products-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `admin-products-${lang}-${suffix}.png`) });

  // 10. Admin Orders
  await page.goto(`${BASE_URL}/admin/orders`, { waitUntil: 'networkidle' });
  await page
    .locator(viewport.width >= 768 ? 'tbody tr' : 'main h1')
    .first()
    .waitFor({ state: 'visible', timeout: 12000 });
  await waitStable(page);
  if (MODE === 'after') {
    await runAxeAudit(page, `admin-orders-${lang}-${suffix}`);
  }
  await page.screenshot({ path: path.join(OUT_DIR, `admin-orders-${lang}-${suffix}.png`) });

  // 11. Dev Styleguide (after mode)
  if (MODE === 'after') {
    await page.goto(`${BASE_URL}/dev/styleguide`, { waitUntil: 'networkidle' });
    await page.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
    await waitStable(page);
    await runAxeAudit(page, `styleguide-${lang}-${suffix}`);
    await page.screenshot({ path: path.join(OUT_DIR, `styleguide-${lang}-${suffix}.png`) });
  }

  await context.close();
  return { consoleErrors, pageErrors };
}

async function runAfterInteractiveAndResponsiveChecks(browser) {
  // Mobile touch target & 16px input check + zero overflow at 320..2560
  const widths = [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
    { width: 640, height: 400 }, // ~200% zoom equivalent width
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1080 },
  ];

  for (const vp of widths) {
    const context = await browser.newContext({ viewport: vp });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.localStorage.setItem('lumex_cookie_consent', 'accepted');
    });
    for (const route of ['/', '/catalog', '/cart', '/checkout', '/track-order', '/dev/styleguide']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      }));
      assert(
        overflow.sw <= overflow.iw + 1,
        `Overflow on ${route} at ${vp.width}x${vp.height}: ${overflow.sw} > ${overflow.iw}`,
      );
    }
    await context.close();
  }

  // Mobile 375x812 touch target + 16px input font-size check
  const mobileCtx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  const mPage = await mobileCtx.newPage();
  await mPage.addInitScript(() => {
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  });
  await mPage.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
  await mPage.locator('main article a[href^="/product/"]').first().click();
  await mPage.waitForURL(/\/product\//);
  const mobileChecks = await mPage.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input, select, textarea')).filter(
      (el) => {
        const r = el.getBoundingClientRect();
        const type = (el.getAttribute('type') || '').toLowerCase();
        return (
          r.height > 2 &&
          r.width > 2 &&
          el.getAttribute('aria-hidden') !== 'true' &&
          !['checkbox', 'radio', 'hidden', 'button', 'submit', 'reset'].includes(type)
        );
      },
    );
    const badInputs = inputs
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.tagName}#${el.id}:${getComputedStyle(el).fontSize}`);

    const qtyBtns = Array.from(
      document.querySelectorAll('[data-testid="quantity-stepper"] button'),
    ).map((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    return { badInputs, qtyBtns };
  });
  assert(
    mobileChecks.badInputs.length === 0,
    `Mobile inputs < 16px font-size: ${mobileChecks.badInputs.join(', ')}`,
  );
  for (const btn of mobileChecks.qtyBtns) {
    assert(btn.h >= 40 && btn.w >= 40, `QuantityStepper touch target too small: ${btn.w}x${btn.h}`);
  }
  await mobileCtx.close();

  // Keyboard navigation + reduced motion check on Desktop
  const kbCtx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  const kbPage = await kbCtx.newPage();
  await kbPage.addInitScript(() => {
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  });
  await kbPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

  // Verify reduced motion flag recognized cleanly
  const isReduced = await kbPage.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  assert(isReduced, 'Expected prefers-reduced-motion: reduce to match');

  // Keyboard search ArrowDown + Enter selects highlighted product suggestion
  const searchInput = kbPage.locator('header input').first();
  await searchInput.click();
  await searchInput.fill('Bosch');
  await kbPage.locator('header a[href^="/product/"]').first().waitFor({ state: 'visible', timeout: 8000 });
  await searchInput.press('ArrowDown');
  const activeOptionCount = await kbPage.locator('header [aria-selected="true"]').count();
  assert(activeOptionCount === 1, 'Expected ArrowDown in header search to highlight first suggestion');
  await searchInput.press('Enter');
  await kbPage.waitForURL(/\/product\//, { timeout: 8000 });

  // Admin keyboard shortcuts dialog (? key)
  await kbPage.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
  await kbPage.fill('#admin-email', 'admin@lumex.am');
  await kbPage.fill('#admin-password', 'admin123');
  await kbPage.locator('form button[type="submit"]').click();
  await kbPage.waitForURL(/\/admin$/);
  await kbPage.locator('body').click();
  await kbPage.keyboard.press('Shift+/');
  await kbPage.locator('[data-testid="admin-shortcuts-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
  await kbPage.keyboard.press('Escape');
  await kbPage.locator('[data-testid="admin-shortcuts-dialog"]').waitFor({ state: 'detached', timeout: 5000 });

  await kbCtx.close();
}

async function main() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npm run build first.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', '4185', '--strictPort', '--host', '127.0.0.1'],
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

    const allConsoleErrors = [];
    const allPageErrors = [];

    for (const lang of ['hy', 'ru']) {
      for (const vp of [
        { name: '1280', width: 1280, height: 800 },
        { name: '375', width: 375, height: 812 },
      ]) {
        const res = await captureMatrixForLangAndViewport(
          browser,
          lang,
          { width: vp.width, height: vp.height },
          vp.name,
        );
        allConsoleErrors.push(...res.consoleErrors);
        allPageErrors.push(...res.pageErrors);
      }
    }

    if (MODE === 'after') {
      await runAfterInteractiveAndResponsiveChecks(browser);
    }

    assert(allConsoleErrors.length === 0, `Console errors: ${allConsoleErrors.join(' | ')}`);
    assert(allPageErrors.length === 0, `Page errors: ${allPageErrors.join(' | ')}`);

    console.log(
      `PASS: verify-ux (${MODE}) completed cleanly. Screenshots in ${OUT_DIR}.`,
    );
  } catch (err) {
    if (serverLogs) {
      console.error('Preview server logs:\n', serverLogs);
    }
    throw err;
  } finally {
    if (browser) await browser.close();
    try {
      if (server.pid) process.kill(-server.pid, 'SIGTERM');
    } catch {
      server.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
