import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.SCREENSHOT_URL || 'http://127.0.0.1:3000';
const MODE = process.argv.includes('--mode=after') ? 'after' : 'before';
const OUT_DIR = path.resolve('docs/restyle', MODE);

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

async function waitStable(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(350);
}

async function captureViewport(browser, viewport, suffix, seedCartAndLogin = true) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!txt.includes('picsum.photos') && !txt.includes('WebSocket')) {
        consoleErrors.push(txt);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // Dismiss cookie banner before navigating so screenshots show clean layout
  await page.addInitScript(() => {
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  });

  // 1. Home
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await waitStable(page);
  await page.screenshot({ path: path.join(OUT_DIR, `home-${suffix}.png`) });

  // 2. Catalog (inStock filter so product navigation is guaranteed)
  await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
  await page.locator('main article a[href^="/product/"]').first().waitFor({ state: 'visible', timeout: 15000 });
  await waitStable(page);
  await page.screenshot({ path: path.join(OUT_DIR, `catalog-${suffix}.png`) });

  // 3. Product detail
  await page.locator('main article a[href^="/product/"]').first().click();
  await page.waitForURL(/\/product\//);
  await page.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  await waitStable(page);
  await page.screenshot({ path: path.join(OUT_DIR, `product-${suffix}.png`) });

  // Add to cart so cart & checkout are populated
  if (seedCartAndLogin) {
    const addBtn = page.locator('main button:has(svg.lucide-shopping-cart)').first();
    await addBtn.click();
    await page.waitForTimeout(450);
  }

  // 4. Cart
  await page.goto(`${BASE_URL}/cart`, { waitUntil: 'networkidle' });
  await waitStable(page);
  await page.screenshot({ path: path.join(OUT_DIR, `cart-${suffix}.png`) });

  // 5. Checkout
  await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'networkidle' });
  await waitStable(page);
  await page.screenshot({ path: path.join(OUT_DIR, `checkout-${suffix}.png`) });

  // 6. Admin Dashboard
  await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
  await page.fill('#admin-email', 'manager@lumex.am');
  await page.fill('#admin-password', 'manager123');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/admin$/);
  await page.locator('.recharts-surface').first().waitFor({ state: 'visible', timeout: 15000 });
  await waitStable(page);
  await page.screenshot({ path: path.join(OUT_DIR, `admin-${suffix}.png`) });

  await context.close();
  return { consoleErrors, pageErrors };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = resolveExecutablePath();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const d = await captureViewport(browser, { width: 1280, height: 800 }, '1280');
    const m = await captureViewport(browser, { width: 375, height: 812 }, '375');
    console.log(`Captured ${MODE} screenshots in ${OUT_DIR}`);
    console.log('Desktop errors:', d.consoleErrors.length, d.pageErrors.length);
    console.log('Mobile errors:', m.consoleErrors.length, m.pageErrors.length);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
