import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { WebSocket } from 'ws';

const RELAY_PORT = 3011;
const RELAY_URL = `ws://127.0.0.1:${RELAY_PORT}`;
const DEV_DEMO_SECRET = 'lumex-dev-relay-demo-secret-not-for-prod';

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

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Realtime E2E Assertion Failed: ${message}`);
  }
}

async function waitForHttpOk(url, timeoutMs = 25000) {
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
  throw new Error(`Server at ${url} did not respond within ${timeoutMs}ms`);
}

function stopChild(child) {
  if (!child) return;
  try {
    if (child.pid) {
      process.kill(-child.pid, 'SIGTERM');
    }
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

function createSignedDemoToken(claims) {
  const nowSec = Math.floor(Date.now() / 1000);
  const full = {
    userId: claims.userId ?? null,
    role: claims.role ?? 'visitor',
    visitorId: claims.visitorId ?? null,
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', DEV_DEMO_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

async function assertNoRawI18nKeys(page, label) {
  const suspicious = await page.evaluate(() => {
    const text = document.body.innerText || '';
    const matches = text.match(/\b(?:admin\.realtime|checkoutExtra|productExtra|comm\.chat)\.[a-zA-Z0-9_.]+\b/g);
    return matches ? Array.from(new Set(matches)) : [];
  });
  assert(suspicious.length === 0, `Raw i18n keys visible on ${label}: ${suspicious.join(', ')}`);
}

async function testRelayRbacDirect() {
  const guestToken = createSignedDemoToken({ role: 'visitor', visitorId: 'v-rbac' });
  const managerToken = createSignedDemoToken({ role: 'manager', userId: 'mgr-rbac' });
  const adminToken = createSignedDemoToken({ role: 'admin', userId: 'adm-rbac' });

  const openWs = (token) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`${RELAY_URL}?token=${encodeURIComponent(token)}`);
      const frames = [];
      ws.on('message', (data) => {
        try {
          frames.push(JSON.parse(data.toString('utf8')));
        } catch {
          // ignore
        }
      });
      ws.on('open', () => {
        ws.send(JSON.stringify({ op: 'auth', token }));
        setTimeout(() => resolve({ ws, frames }), 120);
      });
      ws.on('error', reject);
    });

  const guest = await openWs(guestToken);
  const manager = await openWs(managerToken);
  const admin = await openWs(adminToken);

  try {
    guest.ws.send(JSON.stringify({ op: 'subscribe', topic: 'admin' }));
    manager.ws.send(JSON.stringify({ op: 'subscribe', topic: 'admin' }));
    admin.ws.send(JSON.stringify({ op: 'subscribe', topic: 'admin' }));
    await new Promise((r) => setTimeout(r, 150));

    assert(
      guest.frames.some((f) => f.op === 'error' && f.code === 'FORBIDDEN_TOPIC'),
      'WS Relay must reject guest subscribing to admin topic',
    );
    assert(
      manager.frames.some((f) => f.op === 'subscribed' && f.topic === 'admin'),
      'WS Relay must allow manager subscribing to admin topic',
    );

    // Admin publishes user.changed AND product.changed
    admin.ws.send(
      JSON.stringify({
        op: 'publish',
        event: {
          id: 'rbac-user-1',
          type: 'user.changed',
          topic: 'admin',
          ts: Date.now(),
          actor: { id: 'adm-rbac', role: 'admin', tabId: 'adm-t' },
          seq: 1,
          entityIds: ['u-1'],
        },
      }),
    );
    admin.ws.send(
      JSON.stringify({
        op: 'publish',
        event: {
          id: 'rbac-prod-1',
          type: 'product.changed',
          topic: 'admin',
          ts: Date.now(),
          actor: { id: 'adm-rbac', role: 'admin', tabId: 'adm-t' },
          seq: 2,
          entityIds: ['prod-1'],
        },
      }),
    );

    await new Promise((r) => setTimeout(r, 180));
    const managerEventTypes = manager.frames
      .filter((f) => f.op === 'event')
      .map((f) => f.event?.type);
    assert(
      !managerEventTypes.includes('user.changed'),
      'WS Relay leaked user.changed event to manager',
    );
    assert(
      managerEventTypes.includes('product.changed'),
      'WS Relay did not deliver product.changed event to manager',
    );
  } finally {
    guest.ws.close();
    manager.ws.close();
    admin.ws.close();
  }
}

async function runSharedTabScenarios({ browser, baseUrl, modeLabel, consoleErrors, pageErrors }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const storefrontPage = await ctx.newPage();
  const adminPage = await ctx.newPage();
  const unexpectedDialogs = [];

  for (const p of [storefrontPage, adminPage]) {
    p.on('dialog', async (d) => {
      unexpectedDialogs.push(d.message());
      await d.dismiss();
    });
    p.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('picsum.photos') && !text.includes('WebSocket')) {
          consoleErrors.push(`[${modeLabel}] ${text}`);
        }
      }
    });
    p.on('pageerror', (err) => {
      pageErrors.push(`[${modeLabel}] ${err.message}`);
    });
  }

  try {
    // Seed storefront first, switch to hy cleanly
    await storefrontPage.goto(`${baseUrl}/catalog?q=LX-105&inStock=true`, { waitUntil: 'networkidle' });
    await storefrontPage.locator('main article a[href^="/product/"]').first().click();
    await storefrontPage.waitForURL(/\/product\//);
    await storefrontPage.locator('h1').waitFor({ state: 'visible' });
    const productUrl = storefrontPage.url();
    const skuText = await storefrontPage.locator('main p.font-mono').first().innerText();
    const targetSku = skuText.replace(/^[^:]+:\s*/, '').trim();
    assert(targetSku.startsWith('LX-'), `Expected LX- SKU on product page, got: ${skuText}`);

    // Log in Admin on second tab
    await adminPage.goto(`${baseUrl}/admin/login`, { waitUntil: 'networkidle' });
    await adminPage.fill('#admin-email', 'admin@lumex.am');
    await adminPage.fill('#admin-password', 'admin123');
    await adminPage.locator('form button[type="submit"]').click();
    await adminPage.waitForURL(/\/admin$/);

    // Verify realtime connection badge is rendered on admin header
    await adminPage.locator('[data-testid="admin-realtime-status"]').waitFor({ state: 'visible' });
    await assertNoRawI18nKeys(adminPage, `${modeLabel} admin dashboard`);

    // (a) Admin adjusts stock to 2 -> Storefront open ProductPage updates stock badge live without reload
    await adminPage.goto(`${baseUrl}/admin/inventory`, { waitUntil: 'networkidle' });
    await adminPage.locator('main input').first().fill(targetSku);
    const invRow = adminPage.locator('tbody tr', { hasText: targetSku }).first();
    await invRow.waitFor({ state: 'visible', timeout: 8000 });
    await invRow.locator('button:has(svg.lucide-arrow-down-up)').click();
    const curStockMatch = (await adminPage.locator('[role="dialog"] p.font-mono').innerText()).match(/(\d+)\s*$/);
    const curStock = curStockMatch ? Number(curStockMatch[1]) : 5;
    const deltaToTwo = 2 - curStock;
    if (deltaToTwo !== 0) {
      await adminPage.fill('#adjust-delta', String(deltaToTwo));
      await adminPage.selectOption('#adjust-reason', 'correction');
      await adminPage.locator('[role="dialog"] button[type="submit"]').click();
      await adminPage.locator('[role="dialog"]').waitFor({ state: 'detached' });
    }

    // Storefront ProductPage stays open (no reload) -> stock count "2" appears in StockBadge / low-stock warning
    await storefrontPage.waitForFunction(
      () => /մնացել է ընդամենը 2/i.test(document.body.innerText),
      undefined,
      { timeout: 10000 },
    );

    // (a2) Storefront adds product to cart and opens Checkout -> Admin changes price -> Checkout displays live banner
    await storefrontPage.locator('main button:has(svg.lucide-shopping-cart)').first().click();
    await storefrontPage.goto(`${baseUrl}/checkout`, { waitUntil: 'networkidle' });
    await storefrontPage.locator('#checkout-name').waitFor({ state: 'visible' });

    await adminPage.goto(`${baseUrl}/admin/products?q=${encodeURIComponent(targetSku)}`, {
      waitUntil: 'networkidle',
    });
    const prodRow = adminPage.locator('tbody tr', { hasText: targetSku }).first();
    await prodRow.waitFor({ state: 'visible', timeout: 8000 });
    await prodRow.locator('button:has(svg.lucide-pencil)').first().click();
    const priceInput = prodRow.locator('input[type="number"]').first();
    await priceInput.waitFor({ state: 'visible' });
    const oldPrice = Number(await priceInput.inputValue());
    await priceInput.fill(String(oldPrice + 250));
    await prodRow.locator('button:has(svg.lucide-check)').first().click();
    await priceInput.waitFor({ state: 'detached' });

    await storefrontPage
      .locator('[data-testid="checkout-price-changed-banner"]')
      .waitFor({ state: 'visible', timeout: 10000 });
    await assertNoRawI18nKeys(storefrontPage, `${modeLabel} checkout price banner`);

    // (a3) Product deactivation -> open ProductPage shows unavailable state; direct URL -> 404
    const productViewerPage = await ctx.newPage();
    await productViewerPage.goto(productUrl, { waitUntil: 'networkidle' });
    await productViewerPage.locator('h1').waitFor({ state: 'visible' });

    // Toggle product inactive in admin
    const switchBtn = prodRow.locator('[role="switch"]').first();
    await switchBtn.click();
    await productViewerPage
      .locator('[data-testid="product-unavailable-live"]')
      .waitFor({ state: 'visible', timeout: 10000 });
    await assertNoRawI18nKeys(productViewerPage, `${modeLabel} product unavailable live`);

    // Direct load of deactivated product -> 404 NotFoundPage
    const directInactivePage = await ctx.newPage();
    await directInactivePage.goto(productUrl, { waitUntil: 'networkidle' });
    await directInactivePage.waitForFunction(() => (document.querySelector('h1')?.textContent || '').length > 0);
    assert(
      (await directInactivePage.locator('[data-testid="product-unavailable-live"]').count()) === 0,
      'Direct navigation to deactivated product must render 404, not live unavailable banner',
    );
    await directInactivePage.close();
    await productViewerPage.close();

    // Re-activate product & wait until optimistic mutation commits to IndexedDB
    await switchBtn.click();
    await adminPage.waitForFunction(
      (sku) => {
        const rows = Array.from(document.querySelectorAll('tbody tr'));
        const row = rows.find((r) => r.textContent?.includes(sku));
        const sw = row?.querySelector('[role="switch"]');
        return sw?.getAttribute('aria-checked') === 'true';
      },
      targetSku,
      { timeout: 8000 },
    );
    await adminPage.waitForTimeout(700);

    // (b) Admin on OrdersListPage; Storefront completes checkout -> non-reflowing "N new — show" banner -> Admin updates status -> TrackOrder updates live
    await adminPage.goto(`${baseUrl}/admin/orders`, { waitUntil: 'networkidle' });
    await adminPage.locator('tbody tr').first().waitFor({ state: 'visible' });
    const firstRowBefore = await adminPage.locator('tbody tr').first().innerText();
    const tableBoxBefore = await adminPage.locator('table').first().boundingBox();

    // Complete checkout in storefrontPage (wait until product & cart validation queries settle active)
    await storefrontPage.goto(`${baseUrl}/checkout`, { waitUntil: 'networkidle' });
    await storefrontPage.waitForFunction(
      () =>
        !document.querySelector('[data-testid="checkout-blocking-issues"]') &&
        document.body.innerText.includes('֏') &&
        Boolean(document.querySelector('#checkout-name')),
      undefined,
      { timeout: 10000 },
    );
    await storefrontPage.fill('#checkout-name', 'Ռեալթայմ Գնորդ');
    await storefrontPage.fill('#checkout-phone', '+37491334455');
    await storefrontPage.fill('#checkout-email', 'rt.buyer@lumex.am');
    await storefrontPage.locator('main form div.flex.justify-end > button[type="button"]').first().click();

    await storefrontPage.locator('#checkout-street').waitFor({ state: 'visible' });
    await storefrontPage.fill('#checkout-street', 'Արամի 20');
    await storefrontPage.fill('#checkout-building', '1');
    await storefrontPage.fill('#checkout-address', 'Երևան, Արամի 20');
    await storefrontPage.locator('main form div.flex.justify-end > button[type="button"]').first().click();

    await storefrontPage.locator('input[type="radio"][value="cash_on_delivery"]').check();
    await storefrontPage.locator('main form div.flex.justify-end > button[type="button"]').first().click();

    const submitOrderBtn = storefrontPage.locator('main form button[type="submit"]').first();
    await submitOrderBtn.waitFor({ state: 'visible' });
    await storefrontPage.waitForFunction(
      () => {
        const btn = document.querySelector('main form button[type="submit"]');
        return Boolean(btn && !btn.hasAttribute('disabled'));
      },
      undefined,
      { timeout: 8000 },
    );
    await submitOrderBtn.click();
    await storefrontPage.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 10000 });
    const createdOrderId = new URL(storefrontPage.url()).pathname.match(/ORD-[A-Z0-9-]+/i)[0];

    // Admin sees non-reflowing banner without automatic table reflow under cursor
    await adminPage.locator('[data-testid="new-orders-banner"]').waitFor({ state: 'visible', timeout: 10000 });
    const firstRowWhileBanner = await adminPage.locator('tbody tr').first().innerText();
    assert(
      firstRowWhileBanner === firstRowBefore,
      'Orders table reflowed automatically before user clicked "show"',
    );
    assert(Boolean(tableBoxBefore), 'Missing table bounding box');

    await adminPage.locator('[data-testid="show-new-orders-btn"]').click();
    await adminPage.locator(`tbody tr:has-text("${createdOrderId}")`).first().waitFor({ state: 'visible', timeout: 8000 });

    // Open TrackOrder in Storefront AND OrderDetail in Admin -> update status -> TrackOrder timeline updates live
    await storefrontPage.goto(
      `${baseUrl}/track-order?orderId=${encodeURIComponent(createdOrderId)}&phone=${encodeURIComponent('+37491334455')}`,
      { waitUntil: 'networkidle' },
    );
    await storefrontPage.locator(`text=${createdOrderId}`).first().waitFor({ state: 'visible' });

    await adminPage.goto(`${baseUrl}/admin/orders/${createdOrderId}`, { waitUntil: 'networkidle' });
    await adminPage.locator('h1').waitFor({ state: 'visible' });
    // Confirm primary quick-action button or select confirmed
    const primaryActionBtn = adminPage.locator('header, main').locator('button').filter({ hasText: /Հաստատված|Подтверждён/i }).first();
    await primaryActionBtn.waitFor({ state: 'visible', timeout: 8000 });
    await primaryActionBtn.click();
    await adminPage.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await adminPage.locator('[role="dialog"] button').last().click();

    await storefrontPage.waitForFunction(
      () => /Հաստատված|Подтверждён/i.test(document.body.innerText),
      undefined,
      { timeout: 10000 },
    );

    // (c) Live Chat in Russian (`ru`): typing, message delivery, read receipt, XSS safe
    await storefrontPage.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await storefrontPage.getByRole('button', { name: 'РУС' }).click();
    await storefrontPage.waitForFunction(() => document.documentElement.lang === 'ru');
    await storefrontPage.locator('[data-testid="floating-chat-trigger"]').click();
    await storefrontPage.locator('[data-testid="live-chat-panel"]').waitFor({ state: 'visible' });
    await storefrontPage.fill('#chat-visitor-name', 'Алекс Тест');
    await storefrontPage.fill('#chat-visitor-contact', '+37491776655');
    await storefrontPage.locator('[data-testid="live-chat-start-btn"]').click();
    await storefrontPage.locator('[data-testid="live-chat-input"]').waitFor({ state: 'visible' });

    await adminPage.goto(`${baseUrl}/admin/chats`, { waitUntil: 'networkidle' });
    const convBtn = adminPage.locator('button[data-testid^="admin-chat-item-"]', { hasText: 'Алекс Тест' }).first();
    await convBtn.waitFor({ state: 'visible', timeout: 8000 });
    await convBtn.click();

    const xssMsg = "<script>alert('rt-xss')</script> Привет LiveChat";
    await storefrontPage.fill('[data-testid="live-chat-input"]', xssMsg);
    await adminPage.locator('[data-testid="admin-chat-typing-indicator"]').waitFor({ state: 'visible', timeout: 6000 });
    await storefrontPage.locator('[data-testid="live-chat-send-btn"]').click();

    await adminPage
      .locator(`[data-testid="admin-chat-messages"] >> text=${xssMsg}`)
      .waitFor({ state: 'visible', timeout: 8000 });

    // Staff types & replies -> Visitor sees typing indicator, message, and read receipt
    await adminPage.fill('[data-testid="admin-chat-reply-input"]', 'Оператор на связи');
    await storefrontPage.locator('[data-testid="chat-typing-indicator"]').waitFor({ state: 'visible', timeout: 6000 });
    await adminPage.locator('[data-testid="admin-chat-reply-send"]').click();

    await storefrontPage
      .locator('[data-testid="chat-messages-list"] >> text=Оператор на связи')
      .waitFor({ state: 'visible', timeout: 8000 });
    await assertNoRawI18nKeys(storefrontPage, `${modeLabel} ru chat`);
    assert(unexpectedDialogs.length === 0, `XSS alert fired during chat: ${unexpectedDialogs.join(', ')}`);

    // (e) Manager RBAC check on URL routes (/admin/users, /admin/settings, /admin/audit, /admin/backup)
    const managerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mgrPage = await managerCtx.newPage();
    try {
      await mgrPage.goto(`${baseUrl}/admin/login`, { waitUntil: 'networkidle' });
      await mgrPage.fill('#admin-email', 'manager@lumex.am');
      await mgrPage.fill('#admin-password', 'manager123');
      await mgrPage.locator('form button[type="submit"]').click();
      await mgrPage.waitForURL(/\/admin$/);

      for (const restricted of ['/admin/users', '/admin/settings', '/admin/audit', '/admin/backup']) {
        await mgrPage.goto(`${baseUrl}${restricted}`, { waitUntil: 'networkidle' });
        await mgrPage.waitForURL(/\/403$/);
      }
    } finally {
      await managerCtx.close();
    }

    // (f) 500-event burst stability in BroadcastChannel / transport
    await adminPage.evaluate(() => {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('lumex-realtime-v1');
        for (let i = 0; i < 500; i += 1) {
          ch.postMessage({
            id: `burst-e2e-${i}`,
            type: 'product.changed',
            topic: 'public',
            ts: Date.now(),
            actor: { id: 'stress', role: 'admin', tabId: 'stress-tab' },
            seq: i + 1,
            entityIds: ['prod-1'],
          });
        }
        ch.close();
      }
    });
    await adminPage.waitForTimeout(400);
    await adminPage.locator('[data-testid="admin-realtime-status"]').waitFor({ state: 'visible' });
  } finally {
    await ctx.close();
  }
}

async function runWsCrossContextPresence({ browser, baseUrl, consoleErrors, pageErrors }) {
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  for (const p of [pageA, pageB]) {
    p.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('picsum.photos')) {
        consoleErrors.push(`[ws-presence] ${msg.text()}`);
      }
    });
    p.on('pageerror', (err) => {
      pageErrors.push(`[ws-presence] ${err.message}`);
    });
  }

  try {
    // Login Admin in ctxA, Manager in ctxB (isolated IndexedDB + shared WebSocket relay!)
    await pageA.goto(`${baseUrl}/admin/login`, { waitUntil: 'networkidle' });
    await pageA.fill('#admin-email', 'admin@lumex.am');
    await pageA.fill('#admin-password', 'admin123');
    await pageA.locator('form button[type="submit"]').click();
    await pageA.waitForURL(/\/admin$/);

    await pageB.goto(`${baseUrl}/admin/login`, { waitUntil: 'networkidle' });
    await pageB.fill('#admin-email', 'manager@lumex.am');
    await pageB.fill('#admin-password', 'manager123');
    await pageB.locator('form button[type="submit"]').click();
    await pageB.waitForURL(/\/admin$/);

    await pageA.goto(`${baseUrl}/admin/products/prod-1/edit`, { waitUntil: 'networkidle' });
    await pageA.waitForFunction(() => Boolean(document.querySelector('#product-sku')?.value));
    await pageB.goto(`${baseUrl}/admin/products/prod-1/edit`, { waitUntil: 'networkidle' });
    await pageB.waitForFunction(() => Boolean(document.querySelector('#product-sku')?.value));

    // Edit form field in pageB to mark Manager as editing -> pageA sees presence viewer + editing soft-lock banner via WS relay!
    const stockInputB = pageB.locator('#product-stock');
    await stockInputB.fill('9');

    await pageA.locator('[data-testid="presence-viewers"]').waitFor({ state: 'visible', timeout: 10000 });
    await pageA.locator('[data-testid="presence-editing-warning"]').waitFor({ state: 'visible', timeout: 10000 });
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
}

function runBuild(envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'build'],
      {
        env: { ...process.env, ...envOverrides },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let stderr = '';
    proc.stderr.on('data', (c) => {
      stderr += c.toString();
    });
    proc.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`vite build failed (${code}): ${stderr}`));
    });
  });
}

async function run() {
  const consoleErrors = [];
  const pageErrors = [];
  const executablePath = resolveExecutablePath();

  const relayProc = spawn(process.execPath, ['server/dev-relay.mjs'], {
    env: { ...process.env, RELAY_PORT: String(RELAY_PORT), RELAY_HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });

  let activePreview = null;
  let browser;
  try {
    await waitForHttpOk(`http://127.0.0.1:${RELAY_PORT}/health`);
    await testRelayRbacDirect();
    console.log('PASS: WS Relay direct RBAC (guest denied admin topic, manager excluded from user.changed)');

    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    // Mode 1: BroadcastChannel (VITE_WS_URL unset)
    await runBuild({ VITE_WS_URL: '' });
    activePreview = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', '4181', '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
    await waitForHttpOk('http://127.0.0.1:4181');
    await runSharedTabScenarios({
      browser,
      baseUrl: 'http://127.0.0.1:4181',
      modeLabel: 'broadcast',
      consoleErrors,
      pageErrors,
    });
    stopChild(activePreview);
    activePreview = null;
    console.log('PASS: BroadcastChannel realtime scenarios (a-f) in hy & ru passed cleanly');

    // Mode 2: WebSocket Dev Relay (VITE_WS_URL=ws://127.0.0.1:3011)
    await runBuild({ VITE_WS_URL: RELAY_URL });
    activePreview = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', '4182', '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
    await waitForHttpOk('http://127.0.0.1:4182');
    await runSharedTabScenarios({
      browser,
      baseUrl: 'http://127.0.0.1:4182',
      modeLabel: 'websocket',
      consoleErrors,
      pageErrors,
    });
    await runWsCrossContextPresence({
      browser,
      baseUrl: 'http://127.0.0.1:4182',
      consoleErrors,
      pageErrors,
    });
    stopChild(activePreview);
    activePreview = null;
    console.log('PASS: WebSocket Relay (VITE_WS_URL) realtime scenarios & cross-context presence passed cleanly');

    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
  } finally {
    if (browser) await browser.close();
    stopChild(activePreview);
    stopChild(relayProc);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
