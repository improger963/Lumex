import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const BASE_URL = 'http://127.0.0.1:4179';
const EXECUTABLE_PATHS = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
].filter(Boolean);

function resolveExecutablePath() {
  for (const candidate of EXECUTABLE_PATHS) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

async function waitForServer(url, timeoutMs = 20000) {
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
    throw new Error(`E2E Assertion Failed: ${message}`);
  }
}

async function assertNoHorizontalOverflow(page, label) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert(
    dims.scrollWidth <= dims.innerWidth + 1,
    `Horizontal overflow on ${label}: scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`,
  );
}

async function run() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npm run build before npm run test:e2e.');
  }

  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', '4179', '--strictPort', '--host', '127.0.0.1'],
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

    const consoleErrors = [];
    const pageErrors = [];

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('picsum.photos')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // 1. Storefront landing, language switch, and smart search
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.locator('header').waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /');

    await page.getByRole('button', { name: 'РУС' }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'ru');
    await page.getByRole('button', { name: 'ՀԱՅ' }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'hy');

    const searchInput = page.locator('header input').first();
    await searchInput.click();
    await searchInput.fill('Bosch');
    await page.locator('header a[href^="/product/"]').first().waitFor({ state: 'visible', timeout: 8000 });
    await searchInput.press('Enter');
    await page.waitForURL(/\/catalog\?q=Bosch/i);
    await assertNoHorizontalOverflow(page, 'desktop /catalog?q=Bosch');

    // 2. Catalog -> Product -> Cart -> COD Checkout -> Order Confirmation -> Invoice -> Track Order
    await page.goto(`${BASE_URL}/catalog`, { waitUntil: 'networkidle' });
    await page.locator('a[href^="/product/"]').first().waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /catalog');

    // Toggle wishlist and compare on the first two product cards
    const cards = page.locator('main article:has(a[href^="/product/"])');
    const cardCount = await cards.count();
    assert(cardCount >= 2, 'Expected at least 2 product cards on catalog');

    const firstCard = cards.first();
    await firstCard.locator('button[aria-pressed]').nth(0).click();
    await page.locator('header a[href="/wishlist"] span').waitFor({ state: 'visible', timeout: 8000 });
    await firstCard.locator('button[aria-pressed]').nth(1).click();
    const secondCard = cards.nth(1);
    await secondCard.locator('button[aria-pressed]').nth(1).click();
    await page.locator('header a[href="/compare"] span').waitFor({ state: 'visible', timeout: 8000 });

    await page.goto(`${BASE_URL}/wishlist`, { waitUntil: 'networkidle' });
    await page.locator('a[href^="/product/"]').first().waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /wishlist');

    await page.goto(`${BASE_URL}/compare`, { waitUntil: 'networkidle' });
    await page.locator('table').first().waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /compare');

    // Open a guaranteed in-stock product via catalog inStock filter
    await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
    await page.locator('main article a[href^="/product/"]').first().click();
    await page.waitForURL(/\/product\//);
    await page.locator('h1').waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /product/:slug');

    // Add to cart
    const addToCartBtn = page.locator('main button:has(svg.lucide-shopping-cart)').first();
    await addToCartBtn.click();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="cart-count"]');
      return el && Number(el.textContent?.trim() || '0') >= 1;
    });

    await page.goto(`${BASE_URL}/cart`, { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'desktop /cart');
    await page.locator('main button:has(svg.lucide-arrow-right)').first().click();
    await page.waitForURL(/\/checkout/);
    await assertNoHorizontalOverflow(page, 'desktop /checkout');

    // Step 1: Customer
    await page.fill('#checkout-name', 'Արմեն Թեստ');
    await page.fill('#checkout-phone', '+37491234567');
    await page.fill('#checkout-email', 'armen.e2e@lumex.am');
    await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();

    // Step 2: Shipping
    await page.locator('#checkout-street').waitFor({ state: 'visible' });
    await page.fill('#checkout-street', 'Կոմիտասի պող. 15');
    await page.fill('#checkout-building', '4');
    await page.fill('#checkout-address', 'Երևան, Կոմիտասի պող. 15, բն. 4');
    await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();

    // Step 3: Payment (COD)
    const codRadio = page.locator('input[type="radio"][value="cash_on_delivery"]');
    await codRadio.waitFor({ state: 'visible' });
    await codRadio.check();
    await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();

    const submitOrderBtn = page.locator('main form button[type="submit"]').first();
    await submitOrderBtn.waitFor({ state: 'visible' });
    await submitOrderBtn.click();

    await page.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 10000 });
    const confirmationUrl = new URL(page.url());
    const orderIdMatch = confirmationUrl.pathname.match(/ORD-[A-Z0-9-]+/i);
    assert(Boolean(orderIdMatch), `Expected ORD-* ID in URL, got ${confirmationUrl.pathname}`);
    const createdOrderId = orderIdMatch[0];
    await page.locator(`text=${createdOrderId}`).first().waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /order-confirmation');

    // Invoice page
    await page.locator(`a[href*="/invoice/${createdOrderId}"]`).first().click();
    await page.waitForURL(new RegExp(`/invoice/${createdOrderId}`));
    await page.locator(`text=${createdOrderId}`).first().waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /invoice');

    // Track order page
    await page.goto(`${BASE_URL}/track-order`, { waitUntil: 'networkidle' });
    await page.fill('#track-id', createdOrderId);
    await page.fill('#track-phone', '+37491234567');
    await page.locator('main form button[type="submit"]').first().click();
    await page.locator(`text=${createdOrderId}`).first().waitFor({ state: 'visible' });
    await assertNoHorizontalOverflow(page, 'desktop /track-order');

    // 3. Manager login, RBAC check (/admin/audit -> /403), inline edit, and orders CSV export
    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
    await page.fill('#admin-email', 'manager@lumex.am');
    await page.fill('#admin-password', 'manager123');
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/\/admin$/);
    await assertNoHorizontalOverflow(page, 'desktop /admin');

    // Manager accessing admin-only /admin/audit should redirect to /403
    await page.goto(`${BASE_URL}/admin/audit`, { waitUntil: 'networkidle' });
    await page.waitForURL(/\/403$/);
    await page.locator('h1').waitFor({ state: 'visible' });

    // Admin products inline price edit
    await page.goto(`${BASE_URL}/admin/products`, { waitUntil: 'networkidle' });
    const inlineEditBtn = page.locator('tbody tr').first().locator('button:has(svg.lucide-pencil)').first();
    await inlineEditBtn.waitFor({ state: 'visible' });
    await inlineEditBtn.click();
    const inlineInput = page.locator('tbody tr').first().locator('input[type="number"]').first();
    await inlineInput.waitFor({ state: 'visible' });
    const prevPrice = Number(await inlineInput.inputValue());
    const nextPrice = prevPrice + 100;
    await inlineInput.fill(String(nextPrice));
    await page.locator('tbody tr').first().locator('button:has(svg.lucide-check)').first().click();
    await inlineInput.waitFor({ state: 'detached' });

    // Admin orders CSV export & order status update
    await page.goto(`${BASE_URL}/admin/orders`, { waitUntil: 'networkidle' });
    await page.locator('tbody tr').first().waitFor({ state: 'visible' });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('button:has(svg.lucide-download)').first().click(),
    ]);
    assert(
      download.suggestedFilename().startsWith('lumex-orders-') &&
        download.suggestedFilename().endsWith('.csv'),
      `Unexpected CSV filename: ${download.suggestedFilename()}`,
    );

    // 4. Mobile viewport (375x812) horizontal overflow checks
    const mobileContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });
    const mobilePage = await mobileContext.newPage();
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('picsum.photos')) {
        consoleErrors.push(`[mobile] ${msg.text()}`);
      }
    });
    mobilePage.on('pageerror', (err) => {
      pageErrors.push(`[mobile] ${err.message}`);
    });

    for (const route of ['/', '/catalog', '/faq', '/wishlist', '/compare', '/cart', '/admin/login']) {
      await mobilePage.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
      await assertNoHorizontalOverflow(mobilePage, `mobile ${route}`);
    }

    assert(pageErrors.length === 0, `Uncaught pageerrors: ${pageErrors.join(' | ')}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);

    console.log('PASS: 8 E2E assertions verified cleanly (0 pageerrors, 0 console errors, 0 overflow)');
  } catch (err) {
    if (serverLogs) {
      console.error('Preview server output:\n', serverLogs);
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
