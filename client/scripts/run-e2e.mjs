import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const BASE_URL = 'http://127.0.0.1:4179';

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

function rectsOverlap(a, b) {
  if (!a || !b || a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return false;
  }
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

async function assertNoFloatingDockOverlap(page, label) {
  // Every box is read in ONE evaluate, i.e. from a single layout instant. Reading
  // them in separate round trips produced failures that never existed on screen:
  // on a product page the sticky purchase bar mounts only after the route query
  // resolves, which is after `networkidle` because the data comes from IndexedDB.
  // That mount raises --lumex-action-clearance (57px -> 122px) and moves the banner
  // and the dock in the same style recalculation, so a dock rect read before the
  // move and a banner rect read after it disagree. ws8-dock-race.mjs sampled this
  // geometry once per painted frame over 8 cold product loads: 0 overlapping frames,
  // while the multi-round-trip montage reproduced the false overlap 1 in 16 reads.
  const snapshot = await page.evaluate(() => {
    const rect = (element) => {
      if (!element) return null;
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return null;
      const box = element.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return null;
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    const rootStyle = window.getComputedStyle(document.documentElement);
    return {
      dock: rect(document.querySelector('[data-testid="floating-contact-dock"]')),
      cookie: rect(document.querySelector('[data-fixed-layer="cookie"]')),
      nav: rect(document.querySelector('nav.safe-bottom')),
      sticky: Array.from(document.querySelectorAll('main div.fixed.inset-x-0'))
        .map(rect)
        .filter(Boolean),
      backToTop: rect(document.querySelector('button[aria-hidden="false"].fixed')),
      vars: {
        action: rootStyle.getPropertyValue('--lumex-action-clearance').trim(),
        floating: rootStyle.getPropertyValue('--lumex-floating-bottom').trim(),
        vh: window.innerHeight,
      },
    };
  });
  const { dock, cookie, nav, sticky, backToTop, vars } = snapshot;
  if (!dock) return;

  // Check cookie banner if visible
  if (cookie) {
    assert(
      !rectsOverlap(dock, cookie),
      `Floating dock overlaps cookie banner on ${label}: dock=${JSON.stringify(dock)} vs cookie=${JSON.stringify(cookie)} vars=${JSON.stringify(vars)}`,
    );
  }

  // Check MobileBottomNav if visible
  if (nav) {
    assert(
      !rectsOverlap(dock, nav),
      `Floating dock overlaps mobile bottom nav on ${label}: dock=${JSON.stringify(dock)} vs nav=${JSON.stringify(nav)}`,
    );
  }

  // Check Product/Cart sticky bottom CTA bar if visible
  for (const barBox of sticky) {
    assert(
      !rectsOverlap(dock, barBox),
      `Floating dock overlaps sticky bar on ${label}: dock=${JSON.stringify(dock)} vs sticky=${JSON.stringify(barBox)}`,
    );
  }

  // Check BackToTop button when visible (aria-hidden=false)
  if (backToTop) {
    assert(
      !rectsOverlap(dock, backToTop),
      `Floating dock overlaps BackToTop button on ${label}: dock=${JSON.stringify(dock)} vs top=${JSON.stringify(backToTop)}`,
    );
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
    const unexpectedDialogs = [];

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on('dialog', async (dialog) => {
      unexpectedDialogs.push(dialog.message());
      await dialog.dismiss();
    });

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
    await assertNoFloatingDockOverlap(page, 'desktop /');

    // The footer carries its own language switch, so the header (banner) scope is
    // required for an unambiguous target. The switch renders real links (hreflang /
    // crawlable alternates), so the role is `link`, not `button`.
    const headerLangSwitch = page.getByRole('banner').getByRole('group', { name: /Լեզու|Язык/ });
    await headerLangSwitch.getByRole('link', { name: 'РУС' }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'ru');
    await headerLangSwitch.getByRole('link', { name: 'ՀԱՅ' }).click();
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
    // The header badge renders twice (sr-only label + visual count) — target the visual one.
    await page
      .locator('header a[href="/wishlist"] span[aria-hidden="true"]')
      .waitFor({ state: 'visible', timeout: 8000 });
    await firstCard.locator('button[aria-pressed]').nth(1).click();
    const secondCard = cards.nth(1);
    await secondCard.locator('button[aria-pressed]').nth(1).click();
    await page
      .locator('header a[href="/compare"] span[aria-hidden="true"]')
      .waitFor({ state: 'visible', timeout: 8000 });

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

    const productPageUrl = page.url();
    const productSlugPath = new URL(productPageUrl).pathname;

    // 2b. Verify Context-Aware Messenger Links on ProductPage & Floating Menu
    const prodTg = page.locator('main [data-testid="messenger-link-telegram"]').first();
    await prodTg.waitFor({ state: 'visible' });
    const prodTgHref = (await prodTg.getAttribute('href')) || '';
    assert(
      prodTgHref.startsWith('https://t.me/') && prodTgHref.includes(encodeURIComponent(productSlugPath)),
      `Expected product context in Telegram link, got: ${prodTgHref}`,
    );

    const prodWaHref =
      (await page.locator('main [data-testid="messenger-link-whatsapp"]').first().getAttribute('href')) || '';
    assert(
      prodWaHref.startsWith('https://wa.me/'),
      `Expected WhatsApp link, got: ${prodWaHref}`,
    );

    const prodViber = page.locator('main [data-testid="messenger-link-viber"]').first();
    const prodViberHref = (await prodViber.getAttribute('href')) || '';
    assert(
      prodViberHref.startsWith('viber://chat?number='),
      `Expected Viber link, got: ${prodViberHref}`,
    );
    // Desktop Viber click copies number & shows toast cleanly without navigating away
    await prodViber.click();
    assert(page.url().includes('/product/'), 'Desktop Viber click must stay on product page');

    await page.locator('[data-testid="floating-contact-trigger"]').click();
    await page.locator('[data-testid="floating-contact-menu"]').waitFor({ state: 'visible' });
    const floatingTgHref =
      (await page.locator('[data-testid="floating-messenger-telegram"]').getAttribute('href')) || '';
    assert(
      floatingTgHref.includes(encodeURIComponent(productSlugPath)),
      `Floating Telegram link missing product context: ${floatingTgHref}`,
    );
    await page.locator('[data-testid="floating-contact-trigger"]').click();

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
    await page.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();

    // Step 2: Shipping
    await page.locator('#checkout-street').waitFor({ state: 'visible' });
    await page.fill('#checkout-street', 'Կոմիտասի պող. 15');
    await page.fill('#checkout-building', '4');
    await page.fill('#checkout-address', 'Երևան, Կոմիտասի պող. 15, բն. 4');
    await page.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();

    // Step 3: Payment (COD)
    const codRadio = page.locator('input[type="radio"][value="cash_on_delivery"]');
    await codRadio.waitFor({ state: 'visible' });
    await codRadio.check();
    await page.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();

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

    // Check order context on OrderConfirmation messenger link
    const confTg = page.locator('main [data-testid="messenger-link-telegram"]').first();
    await confTg.waitFor({ state: 'visible' });
    const confTgHref = (await confTg.getAttribute('href')) || '';
    assert(
      confTgHref.includes(createdOrderId),
      `Expected orderId ${createdOrderId} in OrderConfirmation Telegram link: ${confTgHref}`,
    );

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

    const trackTg = page.locator('main [data-testid="messenger-link-telegram"]').first();
    await trackTg.waitFor({ state: 'visible' });
    const trackTgHref = (await trackTg.getAttribute('href')) || '';
    assert(
      trackTgHref.includes(createdOrderId),
      `Expected orderId ${createdOrderId} in TrackOrder Telegram link: ${trackTgHref}`,
    );

    // 3. Live Chat Widget: Onboarding, XSS-safe rendering, IndexedDB persistence on reload
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="floating-chat-trigger"]').click();
    await page.locator('[data-testid="live-chat-panel"]').waitFor({ state: 'visible' });
    await page.fill('#chat-visitor-name', 'Տիգրան Թեստ');
    await page.fill('#chat-visitor-contact', '+37491887766');
    await page.locator('[data-testid="live-chat-start-btn"]').click();

    await page.locator('[data-testid="live-chat-input"]').waitFor({ state: 'visible' });
    const xssPayload = "<script>alert('xss')</script> Բարև LUMEX";
    await page.fill('[data-testid="live-chat-input"]', xssPayload);
    await page.locator('[data-testid="live-chat-send-btn"]').click();

    await page
      .locator(`[data-testid="chat-messages-list"] [data-message-status="persisted"] >> text=${xssPayload}`)
      .waitFor({ state: 'visible', timeout: 8000 });
    assert(unexpectedDialogs.length === 0, `XSS alert fired: ${unexpectedDialogs.join(', ')}`);

    await page.locator('[data-testid="live-chat-close"]').click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-testid="floating-chat-trigger"]').click();
    await page
      .locator(`[data-testid="chat-messages-list"] >> text=${xssPayload}`)
      .waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="live-chat-close"]').click();

    // 4. Manager login, RBAC (/admin/audit -> /403, /admin/outbox templates read-only), CSV exports, & /admin/chats reply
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

    // Control-plane URLs are role-gated in the router, not just hidden in the sidebar
    for (const guardedPath of ['/admin/finance', '/admin/settings', '/admin/backup', '/admin/users']) {
      await page.goto(`${BASE_URL}${guardedPath}`, { waitUntil: 'networkidle' });
      await page.waitForURL(/\/403$/);
    }

    // Manager on /admin/outbox: CSV export works & Templates tab is read-only
    await page.goto(`${BASE_URL}/admin/outbox`, { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'desktop /admin/outbox');
    await page.locator('tbody tr').first().waitFor({ state: 'visible' });
    const [outboxDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-testid="outbox-export-csv-btn"]').click(),
    ]);
    assert(
      outboxDownload.suggestedFilename().startsWith('lumex-outbox-') &&
        outboxDownload.suggestedFilename().endsWith('.csv'),
      `Unexpected outbox CSV filename: ${outboxDownload.suggestedFilename()}`,
    );

    await page.locator('[data-testid="outbox-tab-templates"]').click();
    await page.locator('[data-testid="templates-manager-readonly-notice"]').waitFor({ state: 'visible' });
    assert(
      (await page.locator('[data-testid="save-template-btn"]').count()) === 0,
      'Manager must not see save-template-btn',
    );

    // Manager replies in /admin/chats
    await page.goto(`${BASE_URL}/admin/chats`, { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'desktop /admin/chats');
    const chatThread = page
      .locator('button[data-testid^="admin-chat-item-"]', { hasText: 'Տիգրան Թեստ' })
      .first();
    await chatThread.waitFor({ state: 'visible', timeout: 8000 });
    await chatThread.click();
    await page.fill('[data-testid="admin-chat-reply-input"]', 'Մենեջերը պատասխանեց Ձեզ');
    await page.locator('[data-testid="admin-chat-reply-send"]').click();
    await page
      .locator('[data-testid="admin-chat-messages"] [data-message-status="persisted"] >> text=Մենեջերը պատասխանեց Ձեզ')
      .waitFor({ state: 'visible', timeout: 8000 });

    // Visitor sees unread badge and admin reply on storefront
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="floating-chat-unread-badge"]').waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="floating-chat-trigger"]').click();
    await page
      .locator('[data-testid="chat-messages-list"] >> text=Մենեջերը պատասխանեց Ձեզ')
      .waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="live-chat-close"]').click();

    // Admin products inline price edit & orders CSV export (logged in as manager)
    await page.goto(`${BASE_URL}/admin/products`, { waitUntil: 'networkidle' });
    const inlineEditBtn = page.locator('tbody tr').first().locator('button:has(svg.lucide-pencil)').first();
    await inlineEditBtn.waitFor({ state: 'visible' });
    const editorLabel = await inlineEditBtn.getAttribute('aria-label');
    assert(Boolean(editorLabel), 'Inline edit control needs an accessible label');
    await inlineEditBtn.click();
    const inlineInput = page.getByRole('spinbutton', { name: editorLabel, exact: true });
    await inlineInput.waitFor({ state: 'visible' });
    const prevPrice = Number(await inlineInput.inputValue());
    const nextPrice = prevPrice + 100;
    await inlineInput.fill(String(nextPrice));
    await inlineInput.locator('xpath=..').locator('button:has(svg.lucide-check)').click();
    await inlineInput.waitFor({ state: 'detached' });

    await page.goto(`${BASE_URL}/admin/orders`, { waitUntil: 'networkidle' });
    await page.locator('tbody tr').first().waitFor({ state: 'visible' });
    const [ordersDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('button:has(svg.lucide-download)').first().click(),
    ]);
    assert(
      ordersDownload.suggestedFilename().startsWith('lumex-orders-') &&
        ordersDownload.suggestedFilename().endsWith('.csv'),
      `Unexpected CSV filename: ${ordersDownload.suggestedFilename()}`,
    );

    // 5. Admin login -> Template edit + Channel toggle + Back-in-stock Auto-Fulfill -> NotificationBell
    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
    const logoutBtn = page.locator('aside button[title], aside button[aria-label]').last();
    await logoutBtn.click();
    await page.waitForURL(/\/admin\/login/);
    await page.fill('#admin-email', 'admin@lumex.am');
    await page.fill('#admin-password', 'admin123');
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/\/admin$/);

    // Finance dashboard: real AMD figures, no overflow, survives a hard reload
    await page.goto(`${BASE_URL}/admin/finance`, { waitUntil: 'networkidle' });
    await page.locator('h1').first().waitFor({ state: 'visible' });
    // KPI cards stream in from the orders aggregate — wait for the first AMD value
    // instead of sampling the skeleton state.
    await page.waitForFunction(
      () => Boolean(document.querySelector('main')?.innerText.includes('֏')),
      null,
      { timeout: 15000 },
    );
    assert(
      (await page.locator('main').innerText()).includes('֏'),
      'Finance dashboard did not render AMD figures',
    );
    await assertNoHorizontalOverflow(page, 'desktop /admin/finance');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('h1').first().waitFor({ state: 'visible' });

    await page.goto(`${BASE_URL}/admin/outbox`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="outbox-tab-templates"]').click();
    await page.locator('[data-testid="save-template-btn"]').waitFor({ state: 'visible' });
    await page.locator('[data-testid="save-template-btn"]').click();

    // Admin disables Telegram -> Floating menu hides Telegram
    // Phase 05 §8 — communication is a tab of the settings workspace.
    await page.goto(`${BASE_URL}/admin/settings?tab=communication`, { waitUntil: 'networkidle' });
    const tgSwitch = page.locator('[data-testid="settings-telegram-enabled"]');
    await tgSwitch.waitFor({ state: 'visible' });
    await tgSwitch.click();
    await page.locator('[data-testid="sticky-save-submit"]').click();
    // The commit is asynchronous: wait for the saved toast instead of a fixed
    // delay, otherwise the storefront can read the pre-save settings.
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'visible', timeout: 15000 });

    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="floating-contact-trigger"]').click();
    await page.locator('[data-testid="floating-contact-menu"]').waitFor({ state: 'visible' });
    const telegramHidden = await page
      .waitForFunction(
        () => document.querySelectorAll('[data-testid="floating-messenger-telegram"]').length === 0,
        undefined,
        { timeout: 15000, polling: 300 },
      )
      .then(() => true)
      .catch(() => false);
    assert(
      telegramHidden,
      'Disabled Telegram channel should be hidden in FloatingContactWidget',
    );
    await page.locator('[data-testid="floating-contact-trigger"]').click();

    // Restore Telegram enabled
    await page.goto(`${BASE_URL}/admin/settings?tab=communication`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="settings-telegram-enabled"]').click();
    await page.locator('[data-testid="sticky-save-submit"]').click();
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'visible', timeout: 15000 });

    // Pick a non-variant in-stock product, set stock to 0, subscribe, restock, verify bell
    await page.goto(`${BASE_URL}/catalog?q=LX-105&inStock=true`, { waitUntil: 'networkidle' });
    await page.locator('main article a[href^="/product/"]').first().click();
    await page.waitForURL(/\/product\//);
    await page.locator('h1').waitFor({ state: 'visible' });
    const bisProductUrl = page.url();
    const skuLine = await page.locator('main p.font-mono').first().innerText();
    const bisSku = skuLine.replace(/^[^:]+:\s*/, '').trim();
    assert(bisSku.length >= 3, `Expected SKU string on product page, got: ${skuLine}`);

    await page.goto(`${BASE_URL}/admin/inventory`, { waitUntil: 'networkidle' });
    const invSearch = page.locator('main input').first();
    await invSearch.fill(bisSku);
    const invRow = page.locator('tbody tr', { hasText: bisSku }).first();
    await invRow.waitFor({ state: 'visible', timeout: 8000 });
    await invRow.locator('button:has(svg.lucide-arrow-down-up)').click();

    const stockText = await page.locator('[role="dialog"] p.font-mono').innerText();
    const curStockMatch = stockText.match(/(\d+)\s*$/);
    const curStock = curStockMatch ? Number(curStockMatch[1]) : 0;
    if (curStock > 0) {
      await page.fill('#adjust-delta', String(-curStock));
      await page.selectOption('#adjust-reason', 'correction');
      await page.fill('#adjust-note', 'E2E stock zero check');
      await page.locator('[role="dialog"] button[type="submit"]').click();
      await page.locator('[role="dialog"] [data-slot="dialog-footer"] button').last().click();
      await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    }

    await page.goto(bisProductUrl, { waitUntil: 'networkidle' });
    const bisEmailInput = page.locator('main form input[type="email"]').first();
    await bisEmailInput.waitFor({ state: 'visible', timeout: 8000 });
    await bisEmailInput.fill('e2e.bis@lumex.am');
    await page.locator('main form button[type="submit"]').first().click();
    await page.locator('[data-testid="web-push-optin-card"]').waitFor({ state: 'visible', timeout: 8000 });

    // Restock +5 as admin
    await page.goto(`${BASE_URL}/admin/inventory`, { waitUntil: 'networkidle' });
    await page.locator('main input').first().fill(bisSku);
    const invRowRestock = page.locator('tbody tr', { hasText: bisSku }).first();
    await invRowRestock.waitFor({ state: 'visible', timeout: 8000 });
    await invRowRestock.locator('button:has(svg.lucide-arrow-down-up)').click();
    await page.fill('#adjust-delta', '5');
    await page.selectOption('#adjust-reason', 'restock');
    await page.fill('#adjust-note', 'E2E restock check');
    await page.locator('[role="dialog"] button[type="submit"]').click();
    await page.locator('[role="dialog"] [data-slot="dialog-footer"] button').last().click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });

    // Storefront Bell Notification updates & clears on Mark All Read
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="notification-bell-badge"]').waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="notification-bell-trigger"]').click();
    await page.locator('[data-testid="notification-mark-all-read"]').waitFor({ state: 'visible' });
    await page.locator('[data-testid="notification-mark-all-read"]').click();
    await page.locator('[data-testid="notification-bell-badge"]').waitFor({ state: 'detached' });

    // 6. Log out admin, Customer Login & /account/notifications
    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
    await page.locator('aside button[title], aside button[aria-label]').last().click();
    await page.waitForURL(/\/admin\/login/);

    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('#login-email', 'customer1@lumex.am');
    await page.fill('#login-password', 'customer123');
    await page.locator('main form button[type="submit"]').click();
    await page.waitForURL(/\/account/);

    await page.goto(`${BASE_URL}/account/notifications`, { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'desktop /account/notifications');
    await page.locator('[data-testid="pref-orders-sms"]').waitFor({ state: 'visible' });
    await page.locator('[data-testid="pref-orders-sms"]').click();
    await page.locator('[data-testid="save-notification-prefs-btn"]').click();
    await page.locator('[data-testid="account-message-history"]').waitFor({ state: 'visible' });

    // 7. Multi-viewport Responsive & Zero-Overlap Checks (320x568, 375x812, 768x1024)
    const viewports = [
      { width: 320, height: 568, label: '320x568' },
      { width: 375, height: 812, label: '375x812' },
      { width: 768, height: 1024, label: '768x1024' },
    ];

    for (const vp of viewports) {
      const vpContext = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const vpPage = await vpContext.newPage();
      vpPage.on('console', (msg) => {
        if (msg.type() === 'error' && !msg.text().includes('picsum.photos')) {
          consoleErrors.push(`[${vp.label}] ${msg.text()}`);
        }
      });
      vpPage.on('pageerror', (err) => {
        pageErrors.push(`[${vp.label}] ${err.message}`);
      });

      const routes = ['/', '/catalog', '/faq', '/contact', '/wishlist', '/compare', '/cart', productSlugPath];
      for (const route of routes) {
        await vpPage.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
        await assertNoHorizontalOverflow(vpPage, `${vp.label} ${route}`);
        await assertNoFloatingDockOverlap(vpPage, `${vp.label} ${route} (top)`);

        // Scroll down to trigger BackToTopButton and re-check overlap
        await vpPage.evaluate(() => window.scrollTo(0, 900));
        await vpPage.waitForTimeout(150);
        await assertNoFloatingDockOverlap(vpPage, `${vp.label} ${route} (scrolled)`);
      }

      if (vp.width === 375) {
        await vpPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
        await vpPage.locator('[data-testid="floating-chat-trigger"]').click();
        const chatPanel = vpPage.locator('[data-testid="live-chat-panel"]');
        await chatPanel.waitFor({ state: 'visible' });
        const chatBox = await chatPanel.boundingBox();
        assert(
          chatBox && chatBox.width >= 370 && chatBox.height >= 700,
          `Expected full-screen mobile chat sheet on 375x812, got ${JSON.stringify(chatBox)}`,
        );
        await assertNoHorizontalOverflow(vpPage, '375x812 chat open');
        await vpPage.locator('[data-testid="live-chat-close"]').click();
      }

      await vpContext.close();
    }

    assert(pageErrors.length === 0, `Uncaught pageerrors: ${pageErrors.join(' | ')}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);

    console.log(
      'PASS: All Storefront, Order, Admin RBAC, Communication Pack, XSS, Persistence, and Multi-Viewport (320/375/768/1280) E2E checks passed cleanly.',
    );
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
