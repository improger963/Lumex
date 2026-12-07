import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

/**
 * Delivery-time E2E: the single estimate source has to stay consistent across
 * catalog filters, URL state, product page, cart and the admin editor.
 *
 * Runs against a production build (npm run build first) because the smoke
 * checks must cover the shipped bundle, not the dev server.
 */
const PORT = 4180;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SPEED_OPTIONS = ['today', 'tomorrow', 'upto3', 'upto7'];
const PAGE_SIZE = 48;

/** Last page touched, so a failure can dump what the browser was showing. */
let activePage = null;

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Delivery E2E Assertion Failed: ${message}`);
  }
}

function digitsOf(text) {
  const digits = (text || '').replace(/[^0-9]/g, '');
  return digits ? Number(digits) : 0;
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
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Preview server at ${url} did not become ready within ${timeoutMs}ms`);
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

async function assertNoRawKeys(page, label) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  for (const key of ['delivery.', 'catalog.filters.', 'checkout.summary.']) {
    assert(
      !bodyText.includes(key),
      `Raw i18n key "${key}" leaked into ${label}`,
    );
  }
}

const cardsOf = (page) => page.locator('main article:has(a[href^="/product/"])');

async function cardCount(page) {
  return cardsOf(page).count();
}

async function readResultTotal(page) {
  const el = page.locator('main p[aria-live="polite"]').first();
  return digitsOf(await el.innerText());
}

async function waitForResultTotal(page, expected) {
  await page.waitForFunction(
    (target) => {
      const el = document.querySelector('main p[aria-live="polite"]');
      if (!el) return false;
      const text = (el.textContent || '').trim();
      // The live region is emptied while the next page loads; an empty string
      // would read as "0" and match an expected 0 before the grid settles.
      if (!text) return false;
      const digits = text.replace(/[^0-9]/g, '');
      return Number(digits || '0') === target;
    },
    expected,
    { timeout: 25000, polling: 400 },
  );
}

async function readSpeedBadge(page, option) {
  // The desktop aside and the mobile sheet both mount a copy of the group, so the
  // first match can be the hidden one (innerText of hidden nodes is empty).
  // textContent works either way; the count is the last number in the row.
  const row = page.locator(`label:has([data-testid="delivery-filter-${option}"])`).first();
  const text = await row.evaluate((node) => node.textContent || '');
  const numbers = text.match(/\d+/g);
  return numbers ? Number(numbers[numbers.length - 1]) : 0;
}

async function readSpeedBadges(page) {
  const counts = {};
  for (const option of SPEED_OPTIONS) {
    counts[option] = await readSpeedBadge(page, option);
  }
  counts.any = await readSpeedBadge(page, 'any');
  return counts;
}

/** Reads a seeded product straight from the same IndexedDB the app uses. */
async function readSeedProduct(page, slug) {
  return page.evaluate(async (slugArg) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('lumex_db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const all = await new Promise((resolve, reject) => {
        const tx = db.transaction('products', 'readonly');
        const request = tx.objectStore('products').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const match = all.find((item) => item && item.slug === slugArg);
      return match
        ? {
            id: match.id,
            sku: match.sku,
            stock: match.stock,
            availabilityType: match.availabilityType,
            leadTimeDays: match.leadTimeDays ?? null,
          }
        : null;
    } finally {
      db.close();
    }
  }, slug);
}

/** Reads a placed order straight from IndexedDB to verify what was stored. */
async function readStoredOrder(page, orderId) {
  return page.evaluate(async (orderIdArg) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('lumex_db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction('orders', 'readonly');
        const request = tx.objectStore('orders').get(orderIdArg);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!record) return null;
      return {
        id: record.id,
        promisedMinDate: record.promisedMinDate ?? null,
        promisedMaxDate: record.promisedMaxDate ?? null,
        promisedMode: record.promisedMode ?? null,
        promisedMethod: record.promisedMethod ?? null,
      };
    } finally {
      db.close();
    }
  }, orderId);
}

/** Waits until the persisted Yerevan transit window carries the given values. */
async function waitForYerevanTransit(page, min, max) {
  await page.waitForFunction(
    ([minArg, maxArg]) =>
      new Promise((resolve) => {
        const open = indexedDB.open('lumex_db');
        open.onerror = () => resolve(false);
        open.onsuccess = () => {
          const db = open.result;
          const request = db.transaction('settings', 'readonly').objectStore('settings').get('default');
          request.onerror = () => {
            db.close();
            resolve(false);
          };
          request.onsuccess = () => {
            db.close();
            const methods = request.result?.delivery?.shippingMethods ?? [];
            resolve(
              methods.some(
                (method) =>
                  method.id === 'yerevan_courier' &&
                  method.transitDays?.min === minArg &&
                  method.transitDays?.max === maxArg,
              ),
            );
          };
        };
      }),
    [min, max],
    { timeout: 20000, polling: 400 },
  );
}

/** Reads the rendered min–max window inside a surface's promise container. */
async function readPromisedDates(page, containerTestId) {
  const container = page.locator(`[data-testid="${containerTestId}"]`).first();
  await container.waitFor({ state: 'visible', timeout: 30000 });
  const dates = container.locator('[data-testid="promised-dates"]').first();
  await dates.waitFor({ state: 'visible', timeout: 20000 });
  const text = (await dates.innerText()).trim();
  assert(text.length > 0, `${containerTestId} must render the promised date range`);
  return text;
}

async function openFirstProductCard(page) {
  const cards = cardsOf(page);
  await page.waitForFunction(
    () => document.querySelectorAll('main article a[href^="/product/"]').length > 0,
    undefined,
    { timeout: 90000, polling: 400 },
  );
  const count = await cards.count();
  assert(count > 0, 'Expected at least one product card');
  const href = await cards.first().locator('a[href^="/product/"]').first().getAttribute('href');
  await cards.first().locator('a[href^="/product/"]').first().click();
  await page.waitForURL(/\/product\//);
  await page.locator('h1').first().waitFor({ state: 'visible', timeout: 20000 });
  return href;
}

/** Opens the collapsed delivery <details> on a product page and returns its block. */
async function openProductDeliveryBlock(page) {
  const details = page.locator('main details:has([data-testid="product-delivery-block"])').first();
  await details.waitFor({ state: 'visible', timeout: 30000 });
  if (!(await details.evaluate((node) => node.open))) {
    await details.locator('summary').first().click();
  }
  const block = page.locator('[data-testid="product-delivery-block"]').first();
  await block.waitFor({ state: 'visible', timeout: 15000 });
  return block;
}

async function waitForSummaryChange(page, previous, timeout = 40000) {
  await page.waitForFunction(
    (before) => {
      const el = document.querySelector('[data-testid="product-delivery-summary"]');
      return Boolean(el) && (el.textContent || '').trim() !== before;
    },
    previous,
    { timeout, polling: 400 },
  );
  return (await page.locator('[data-testid="product-delivery-summary"]').innerText()).trim();
}

/** Drives the admin bulk-delivery dialog for a single product row. */
async function adminBulkDelivery(admin, sku, { availability, leadMin, leadMax }) {
  await admin.goto(`${BASE_URL}/admin/products`, { waitUntil: 'domcontentloaded' });
  const search = admin.locator('[data-testid="admin-products-search"]:visible').first();
  await search.waitFor({ state: 'visible', timeout: 30000 });
  await search.fill(sku);
  const row = admin.locator('tbody tr').filter({ hasText: sku }).first();
  await row.waitFor({ state: 'visible', timeout: 20000 });
  const checkbox = row.locator('[data-slot="checkbox"]:visible').first();
  await checkbox.waitFor({ state: 'visible', timeout: 20000 });
  await checkbox.click();
  await admin.waitForFunction(
    (skuArg) => {
      const cells = Array.from(document.querySelectorAll('tbody tr'));
      const rowNode = cells.find((node) => (node.textContent || '').includes(skuArg));
      const box = rowNode?.querySelector('[data-slot="checkbox"]');
      return Boolean(box) && box.getAttribute('aria-checked') === 'true';
    },
    sku,
    { timeout: 20000, polling: 400 },
  );
  await admin.locator('[data-testid="admin-bulk-delivery"]:visible').first().click();
  if (availability) {
    await admin.selectOption('#bulk-availability-select', availability);
  }
  await admin.locator('[data-testid="admin-bulk-lead-min"]:visible').first().fill(String(leadMin));
  await admin.locator('[data-testid="admin-bulk-lead-max"]:visible').first().fill(String(leadMax));
  await admin.locator('[data-testid="admin-bulk-delivery-apply"]:visible').first().click();
  await admin.locator('[data-testid="admin-bulk-delivery-apply"]').first().waitFor({
    state: 'hidden',
    timeout: 30000,
  });
}

async function run() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npm run build before the delivery E2E.');
  }

  // Rebuild with the cross-tab transport forced to BroadcastChannel (`VITE_WS_URL`
  // empty). Two reasons: this suite asserts that a settings change in one tab
  // reaches another tab without a reload, and a previous `run-realtime-e2e` run
  // leaves `dist/` built for the WebSocket relay, which would silently disable
  // BroadcastChannel here.
  await new Promise((resolve, reject) => {
    const build = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, VITE_WS_URL: '' },
    });
    let stderr = '';
    build.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    build.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`vite build failed (${code}): ${stderr}`));
    });
  });

  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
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
    const track = (target, label) => {
      target.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (text.includes('picsum.photos')) return;
        consoleErrors.push(`[${label}] ${text}`);
      });
      target.on('pageerror', (err) => {
        pageErrors.push(`[${label}] ${err.message}`);
      });
    };

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    activePage = page;
    track(page, 'storefront');

    // ---------------------------------------------------------------
    // 1. Catalog delivery filter: nested buckets, counts == results,
    //    URL round-trip and back/forward safety (hy).
    // ---------------------------------------------------------------
    await page.goto(`${BASE_URL}/catalog?pageSize=${PAGE_SIZE}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.querySelectorAll('main article a[href^="/product/"]').length > 0,
      undefined,
      { timeout: 90000, polling: 400 },
    );

    const totalCards = await cardCount(page);
    const chipCount = await page.locator('main article [data-testid="delivery-chip"]').count();
    assert(
      chipCount === totalCards,
      `Every product card must render a delivery chip (cards=${totalCards}, chips=${chipCount})`,
    );
    const chipTexts = await page
      .locator('main article [data-testid="delivery-chip"]')
      .evaluateAll((nodes) => nodes.slice(0, 5).map((node) => (node.textContent || '').trim()));
    for (const text of chipTexts) {
      assert(text.length > 0, 'Delivery chip must never render an empty label');
      assert(!text.includes('delivery.'), `Raw delivery key inside chip: ${text}`);
    }

    const baseline = await readSpeedBadges(page);
    assert(
      baseline.any > 0,
      `Delivery group rendered no products at all: ${JSON.stringify(baseline)}`,
    );
    assert(
      baseline.today <= baseline.tomorrow &&
        baseline.tomorrow <= baseline.upto3 &&
        baseline.upto3 <= baseline.upto7 &&
        baseline.upto7 <= baseline.any,
      `Delivery buckets must be nested, got ${JSON.stringify(baseline)}`,
    );

    for (const option of SPEED_OPTIONS) {
      await page.locator(`[data-testid="delivery-filter-${option}"]`).click();
      await page.waitForURL(new RegExp(`[?&]delivery=${option}(&|$)`));
      await waitForResultTotal(page, baseline[option]);

      const count = await cardCount(page);
      const expected = Math.min(baseline[option], PAGE_SIZE);
      assert(
        count === expected,
        `"${option}" filter shows ${count} cards, expected ${expected} (badge=${baseline[option]})`,
      );
      if (count > 0) {
        const labels = await page
          .locator('main article [data-testid="delivery-chip"]')
          .evaluateAll((nodes) => nodes.map((node) => (node.textContent || '').trim()));
        assert(
          labels.length === count && labels.every((label) => label.length > 0),
          `"${option}" results must all carry a chip label`,
        );
      }
      await assertNoRawKeys(page, `catalog delivery=${option}`);
    }

    // Back/forward safety: the browser history keeps the delivery state.
    await page.locator('[data-testid="delivery-filter-tomorrow"]').click();
    await page.waitForURL(/[?&]delivery=tomorrow(&|$)/);
    await waitForResultTotal(page, baseline.tomorrow);
    await page.locator('[data-testid="delivery-filter-today"]').click();
    await page.waitForURL(/[?&]delivery=today(&|$)/);
    await page.goBack();
    await page.waitForURL(/[?&]delivery=tomorrow(&|$)/);
    await waitForResultTotal(page, baseline.tomorrow);
    // Pick a bucket that actually has stock on the shelf today, so the replay
    // and product-page phases always have a concrete product to look at.
    const populatedOption = ['upto7', 'upto3', 'tomorrow', 'today'].find(
      (option) => baseline[option] > 0,
    );
    assert(Boolean(populatedOption), `No product is deliverable at all: ${JSON.stringify(baseline)}`);
    await page.locator(`[data-testid="delivery-filter-${populatedOption}"]`).click();
    await page.waitForURL(new RegExp(`[?&]delivery=${populatedOption}(&|$)`));
    await waitForResultTotal(page, baseline[populatedOption]);

    const chip = page.locator('[data-testid="delivery-chip-speed"]');
    await chip.first().waitFor({ state: 'visible' });

    // A new tab with the same URL must reproduce the exact same result set.
    const filteredUrl = page.url();
    const filteredTotal = await readResultTotal(page);
    const filteredFirstHref = await cardsOf(page).first().locator('a[href^="/product/"]').first().getAttribute('href');

    const secondTab = await context.newPage();
    track(secondTab, 'second-tab');
    await secondTab.goto(filteredUrl, { waitUntil: 'domcontentloaded' });
    await secondTab.waitForFunction(
      () => Boolean(document.querySelector('main p[aria-live="polite"]')),
      undefined,
      { timeout: 90000, polling: 400 },
    );
    await waitForResultTotal(secondTab, filteredTotal);
    const secondHref = await cardsOf(secondTab)
      .first()
      .locator('a[href^="/product/"]')
      .first()
      .getAttribute('href');
    assert(
      secondHref === filteredFirstHref,
      `URL replay produced a different first product (${secondHref} vs ${filteredFirstHref})`,
    );
    await secondTab.close();

    // Russian must expose the same counts and no raw keys. The footer carries its
    // own language switch, so the header (banner) scope is required.
    const headerLangSwitch = page.getByRole('banner').getByRole('group', { name: /Լեզու|Язык/ });
    await headerLangSwitch.getByRole('button', { name: 'РУС' }).click();
    await page.waitForFunction(() => document.documentElement.lang === 'ru');
    await waitForResultTotal(page, filteredTotal);
    const ruBadges = await readSpeedBadges(page);
    for (const key of [...SPEED_OPTIONS, 'any']) {
      assert(
        ruBadges[key] === baseline[key],
        `Russian catalog badge drifted for "${key}" (${ruBadges[key]} vs ${baseline[key]})`,
      );
    }
    await assertNoRawKeys(page, 'catalog (ru)');

    // ---------------------------------------------------------------
    // 2. Product page: delivery block, region memory, method switch.
    // ---------------------------------------------------------------
    await page.goto(filteredUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.querySelectorAll('main article a[href^="/product/"]').length > 0,
      undefined,
      { timeout: 90000, polling: 400 },
    );
    const productHref = await openFirstProductCard(page);
    assert(Boolean(productHref), 'Expected a product URL from the filtered catalog');

    // The delivery block lives inside a collapsed <details> (buy-box summary), so
    // it has to be opened before any control inside it can be used.
    const deliveryDetails = page
      .locator('main details:has([data-testid="product-delivery-block"])')
      .first();
    await openProductDeliveryBlock(page);
    const summary = page.locator('[data-testid="product-delivery-summary"]').first();
    const initialSummary = (await summary.innerText()).trim();
    assert(initialSummary.length > 0, 'Product delivery summary must not be empty');
    assert(!initialSummary.includes('delivery.'), `Raw key in delivery summary: ${initialSummary}`);
    await assertNoHorizontalOverflow(page, 'desktop /product');

    const regionSelect = page.locator('[data-testid="product-delivery-region"]:visible').first();
    let chosenRegion = null;
    if ((await regionSelect.count()) > 0) {
      const options = await regionSelect.locator('option').evaluateAll((nodes) =>
        nodes.map((node) => ({
          value: node.getAttribute('value') || '',
          label: (node.textContent || '').trim(),
        })),
      );
      assert(options.length > 0, 'Region selector must offer at least one region');
      const alternative = options[1] ?? options[0];
      await regionSelect.selectOption(alternative.value);
      await page.waitForFunction(
        (value) => window.localStorage.getItem('lumex_delivery_region') === value,
        alternative.value,
        { timeout: 10000, polling: 400 },
      );
      chosenRegion = alternative.value;
      assert((await summary.innerText()).trim().length > 0, 'Summary must survive a region change');
    }

    const pickupRow = page.locator('[data-testid="product-delivery-method-pickup"]:visible').first();
    if ((await pickupRow.count()) > 0 && (await pickupRow.isEnabled())) {
      await pickupRow.click();
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="product-delivery-method-pickup"]')
            ?.getAttribute('aria-checked') === 'true',
        undefined,
        { timeout: 10000, polling: 400 },
      );
    }
    const courierRow = page.locator('[data-testid="product-delivery-method-yerevan_courier"]:visible').first();
    if ((await courierRow.count()) > 0 && (await courierRow.isEnabled())) {
      await courierRow.click();
    }

    if (chosenRegion) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await deliveryDetails.waitFor({ state: 'visible', timeout: 60000 });
      await openProductDeliveryBlock(page);
      const restored = await page.locator('[data-testid="product-delivery-region"]:visible').first().inputValue();
      assert(
        restored === chosenRegion,
        `Region must be remembered across reloads (${restored} vs ${chosenRegion})`,
      );
    }

    // ---------------------------------------------------------------
    // 3. Cart line reuses the same estimate source.
    // ---------------------------------------------------------------
    await page.locator('main [data-testid="product-add-to-cart"]:visible').first().click();
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="cart-count"]');
        return Boolean(el) && Number((el.textContent || '0').trim()) >= 1;
      },
      undefined,
      { timeout: 15000, polling: 300 },
    );
    await page.goto(`${BASE_URL}/cart`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid^="cart-line-delivery-"]').first().waitFor({
      state: 'visible',
      timeout: 20000,
    });
    const cartLine = (await page.locator('[data-testid^="cart-line-delivery-"]').first().innerText()).trim();
    assert(cartLine.length > 0, 'Cart line delivery estimate must not be empty');
    await assertNoRawKeys(page, '/cart');

    // ---------------------------------------------------------------
    // 4. Admin edits shipping rules → the open storefront updates live.
    // ---------------------------------------------------------------
    const watch = await context.newPage();
    activePage = watch;
    track(watch, 'watch-tab');
    await watch.goto(`${BASE_URL}/catalog?inStock=true&pageSize=${PAGE_SIZE}`, {
      waitUntil: 'domcontentloaded',
    });
    await watch.waitForFunction(
      () => document.querySelectorAll('main article a[href^="/product/"]').length > 0,
      undefined,
      { timeout: 90000, polling: 400 },
    );
    await openFirstProductCard(watch);
    await openProductDeliveryBlock(watch);
    // Pin the watched product to the Yerevan default so the shipping-rule edit
    // below (Yerevan transit window) is guaranteed to move this promise.
    const watchRegion = watch.locator('[data-testid="product-delivery-region"]:visible').first();
    if ((await watchRegion.count()) > 0) {
      await watchRegion.selectOption('yerevan');
      await watch.waitForFunction(
        () => window.localStorage.getItem('lumex_delivery_region') === 'yerevan',
        undefined,
        { timeout: 10000, polling: 400 },
      );
    }
    const watchedSummaryBefore = (await watch.locator('[data-testid="product-delivery-summary"]').innerText()).trim();
    assert(
      (await watchRegion.inputValue().catch(() => 'yerevan')) === 'yerevan',
      'The watched product must resolve in the Yerevan courier zone',
    );

    const admin = await context.newPage();
    activePage = admin;
    track(admin, 'admin-tab');
    await admin.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded' });
    await admin.fill('#admin-email', 'admin@lumex.am');
    await admin.fill('#admin-password', 'admin123');
    await admin.locator('form button[type="submit"]').click();
    await admin.waitForURL(/\/admin$/, { timeout: 30000 });

    await admin.goto(`${BASE_URL}/admin/settings`, { waitUntil: 'domcontentloaded' });
    await admin.locator('#delivery-yerevan-min').waitFor({ state: 'visible', timeout: 30000 });
    await admin.fill('#delivery-yerevan-min', '3');
    await admin.fill('#delivery-yerevan-max', '3');
    await admin.locator('form button[type="submit"]').first().click();

    await watch.waitForFunction(
      (previous) => {
        const el = document.querySelector('[data-testid="product-delivery-summary"]');
        return Boolean(el) && (el.textContent || '').trim() !== previous;
      },
      watchedSummaryBefore,
      { timeout: 40000, polling: 400 },
    );
    const watchedSummaryAfter = (await watch.locator('[data-testid="product-delivery-summary"]').innerText()).trim();
    assert(
      watchedSummaryAfter !== watchedSummaryBefore,
      `Shipping-rule change must move the delivery promise (${watchedSummaryBefore} → ${watchedSummaryAfter})`,
    );

    // The cart (same calculation) reflects the new rules without a reload of the app state.
    await watch.locator('main [data-testid="product-add-to-cart"]:visible').first().click();
    await watch.goto(`${BASE_URL}/cart`, { waitUntil: 'domcontentloaded' });
    await watch.locator('[data-testid^="cart-line-delivery-"]').first().waitFor({
      state: 'visible',
      timeout: 20000,
    });
    const cartAfterRules = (await watch.locator('[data-testid^="cart-line-delivery-"]').first().innerText()).trim();
    assert(cartAfterRules.length > 0, 'Cart estimate must stay rendered after shipping rules change');

    // ---------------------------------------------------------------
    // 5. Admin availability + lead-time edits → promise moves live and the
    //    catalog chip agrees with the product page.
    // ---------------------------------------------------------------
    const preorderTab = await context.newPage();
    activePage = preorderTab;
    track(preorderTab, 'preorder-tab');
    await preorderTab.goto(`${BASE_URL}/catalog?pageSize=${PAGE_SIZE}`, { waitUntil: 'domcontentloaded' });
    await preorderTab.waitForFunction(
      () => document.querySelectorAll('main article a[href^="/product/"]').length > 0,
      undefined,
      { timeout: 90000, polling: 400 },
    );
    await openFirstProductCard(preorderTab);
    await openProductDeliveryBlock(preorderTab);
    const seedSlug = new URL(preorderTab.url()).pathname.replace(/^\/product\//, '').replace(/\/$/, '');
    const seedProduct = await readSeedProduct(preorderTab, seedSlug);
    assert(Boolean(seedProduct?.sku), 'Seed product must be readable from IndexedDB');
    const inStockSummary = (
      await preorderTab.locator('[data-testid="product-delivery-summary"]').innerText()
    ).trim();

    // Put the product on backorder with a 5–7 day lead time.
    await adminBulkDelivery(admin, seedProduct.sku, {
      availability: 'on_order',
      leadMin: 5,
      leadMax: 7,
    });
    const onOrderSummary = await waitForSummaryChange(preorderTab, inStockSummary);
    assert(
      onOrderSummary !== inStockSummary,
      `Switching to on-order must move the promise (${inStockSummary})`,
    );

    // Shrink the supplier lead time — the same page must react again.
    await adminBulkDelivery(admin, seedProduct.sku, { leadMin: 0, leadMax: 0 });
    const expeditedSummary = await waitForSummaryChange(preorderTab, onOrderSummary);
    assert(
      expeditedSummary !== onOrderSummary,
      `Lead-time edit must move the promise (${onOrderSummary})`,
    );

    // The grid chip is computed by the same function as the product page.
    await preorderTab.goto(
      `${BASE_URL}/catalog?q=${encodeURIComponent(seedProduct.sku)}&pageSize=${PAGE_SIZE}`,
      { waitUntil: 'domcontentloaded' },
    );
    await preorderTab.waitForFunction(
      () => document.querySelectorAll('main article [data-testid="delivery-chip"]').length > 0,
      undefined,
      { timeout: 90000, polling: 400 },
    );
    assert(
      (await cardCount(preorderTab)) === 1,
      `SKU search must resolve to a single card, got ${await cardCount(preorderTab)}`,
    );
    const catalogChip = (
      await preorderTab.locator('main article [data-testid="delivery-chip"]').first().innerText()
    ).trim();
    assert(
      catalogChip === expeditedSummary,
      `Catalog chip must match the product page (${catalogChip} vs ${expeditedSummary})`,
    );
    await assertNoRawKeys(preorderTab, 'catalog after admin edits');
    await assertNoHorizontalOverflow(preorderTab, 'desktop /catalog after admin edits');
    await preorderTab.close();

    // ---------------------------------------------------------------
    // 6. Mobile: bottom sheet filter carries the delivery group.
    // ---------------------------------------------------------------
    const mobileContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    const mobile = await mobileContext.newPage();
    activePage = mobile;
    track(mobile, '375x812');
    await mobile.goto(`${BASE_URL}/catalog?delivery=tomorrow`, { waitUntil: 'domcontentloaded' });
    await mobile.waitForFunction(
      () => Boolean(document.querySelector('main p[aria-live="polite"]')),
      undefined,
      { timeout: 90000, polling: 400 },
    );
    await assertNoHorizontalOverflow(mobile, '375x812 /catalog?delivery=tomorrow');
    await mobile.locator('button:has(svg.lucide-sliders-horizontal)').first().click();
    // The desktop sidebar stays mounted behind the sheet, so scope to the last match.
    const sheetRadio = mobile.locator('[data-testid="delivery-filter-tomorrow"]').last();
    await sheetRadio.waitFor({ state: 'visible', timeout: 20000 });
    assert(
      (await sheetRadio.getAttribute('aria-checked')) === 'true',
      'Mobile filter sheet must reflect the URL delivery filter',
    );
    const radioBox = await sheetRadio.boundingBox();
    assert(Boolean(radioBox), 'Delivery radio must be measurable in the mobile sheet');
    await assertNoHorizontalOverflow(mobile, '375x812 filters sheet');
    await mobile.keyboard.press('Escape');
    await mobileContext.close();

    // ---------------------------------------------------------------
    // 7. A placed order freezes the promised window: the same min/max dates
    //    show up in the cart, checkout summary, confirmation, tracking,
    //    invoice and admin detail, and later settings edits cannot move them.
    // ---------------------------------------------------------------
    await page.goto(`${BASE_URL}/cart`, { waitUntil: 'domcontentloaded' });
    await readPromisedDates(page, 'cart-delivery-estimate');
    await assertNoHorizontalOverflow(page, 'desktop /cart (promised dates)');

    await page.locator('main button:has(svg.lucide-arrow-right)').first().click();
    await page.waitForURL(/\/checkout/);
    await readPromisedDates(page, 'checkout-delivery-estimate');

    await page.fill('#checkout-name', 'Դելիվերի Թեստ');
    await page.fill('#checkout-phone', '+37491234567');
    await page.fill('#checkout-email', 'delivery.e2e@lumex.am');
    await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();

    await page.locator('#checkout-region').waitFor({ state: 'visible', timeout: 20000 });
    await page.selectOption('#checkout-region', 'yerevan');
    const courierRadio = page.locator('input[type="radio"][value="yerevan_courier"]');
    if ((await courierRadio.count()) > 0) {
      await courierRadio.check();
    }
    await page.fill('#checkout-street', 'Կոմիտասի պող. 15');
    await page.fill('#checkout-building', '4');
    await page.fill('#checkout-address', 'Երևան, Կոմիտասի պող. 15, բն. 4');

    // The window the summary shows at submit time is what must be frozen.
    await page.waitForFunction(
      () =>
        Boolean(
          document.querySelector(
            '[data-testid="checkout-delivery-estimate"] [data-testid="promised-dates"]',
          ),
        ),
      undefined,
      { timeout: 20000, polling: 400 },
    );
    const checkoutDates = await readPromisedDates(page, 'checkout-delivery-estimate');

    await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
    const codRadio = page.locator('input[type="radio"][value="cash_on_delivery"]');
    await codRadio.waitFor({ state: 'visible', timeout: 20000 });
    await codRadio.check();
    await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
    await page.locator('main form button[type="submit"]').first().click();
    await page.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 30000 });

    const placedOrderId = (new URL(page.url()).pathname.match(/ORD-[A-Z0-9-]+/i) || [])[0];
    assert(Boolean(placedOrderId), `Expected an ORD-* id in the confirmation URL, got ${page.url()}`);
    const confirmationUrl = `${BASE_URL}/order-confirmation/${placedOrderId}?phone=${encodeURIComponent('+37491234567')}`;
    const confirmationDates = await readPromisedDates(page, 'order-promised-delivery');
    assert(
      confirmationDates === checkoutDates,
      `Confirmation must freeze the checkout window (${confirmationDates} vs ${checkoutDates})`,
    );

    const storedOrder = await readStoredOrder(page, placedOrderId);
    assert(Boolean(storedOrder), `Order ${placedOrderId} must be persisted`);
    for (const key of ['promisedMinDate', 'promisedMaxDate']) {
      assert(
        /^\d{4}-\d{2}-\d{2}$/.test(storedOrder[key] || ''),
        `Order must store ${key} as YYYY-MM-DD, got ${storedOrder[key]}`,
      );
    }
    assert(Boolean(storedOrder.promisedMethod), 'Order must store the promised shipping method');
    const renderedNumbers = confirmationDates.match(/\d+/g) || [];
    for (const key of ['promisedMinDate', 'promisedMaxDate']) {
      const day = String(Number(storedOrder[key].slice(8, 10)));
      assert(
        renderedNumbers.includes(day),
        `Rendered window "${confirmationDates}" must contain the ${key} day (${day})`,
      );
    }

    // Tracking and invoice read the same frozen window.
    await page.goto(
      `${BASE_URL}/track-order?orderId=${placedOrderId}&phone=${encodeURIComponent('+37491234567')}`,
      { waitUntil: 'domcontentloaded' },
    );
    const trackDates = await readPromisedDates(page, 'track-order-promised-delivery');
    assert(
      trackDates === confirmationDates,
      `TrackOrder must show the frozen window (${trackDates} vs ${confirmationDates})`,
    );

    await page.goto(
      `${BASE_URL}/invoice/${placedOrderId}?phone=${encodeURIComponent('+37491234567')}`,
      { waitUntil: 'domcontentloaded' },
    );
    const invoiceDates = await readPromisedDates(page, 'invoice-promised-delivery');
    assert(
      invoiceDates === confirmationDates,
      `Invoice must show the frozen window (${invoiceDates} vs ${confirmationDates})`,
    );

    await admin.goto(`${BASE_URL}/admin/orders/${placedOrderId}`, { waitUntil: 'domcontentloaded' });
    const adminDates = await readPromisedDates(admin, 'admin-order-promise');
    assert(
      adminDates === confirmationDates,
      `Admin detail must show the frozen window (${adminDates} vs ${confirmationDates})`,
    );

    // Later shipping-rule edits must not rewrite the stored promise.
    await admin.goto(`${BASE_URL}/admin/settings`, { waitUntil: 'domcontentloaded' });
    await admin.locator('#delivery-yerevan-min').waitFor({ state: 'visible', timeout: 30000 });
    await admin.fill('#delivery-yerevan-min', '7');
    await admin.fill('#delivery-yerevan-max', '8');
    await admin.locator('form button[type="submit"]').first().click();
    await waitForYerevanTransit(admin, 7, 8);

    const storedAfterEdit = await readStoredOrder(page, placedOrderId);
    assert(
      storedAfterEdit?.promisedMinDate === storedOrder.promisedMinDate &&
        storedAfterEdit?.promisedMaxDate === storedOrder.promisedMaxDate,
      `Shipping-rule edit must not rewrite the stored promise (${storedAfterEdit?.promisedMinDate}..${storedAfterEdit?.promisedMaxDate})`,
    );

    await page.goto(confirmationUrl, { waitUntil: 'domcontentloaded' });
    const confirmationAfterEdit = await readPromisedDates(page, 'order-promised-delivery');
    assert(
      confirmationAfterEdit === confirmationDates,
      `Confirmation must stay frozen after a settings change (${confirmationAfterEdit} vs ${confirmationDates})`,
    );

    await page.goto(
      `${BASE_URL}/track-order?orderId=${placedOrderId}&phone=${encodeURIComponent('+37491234567')}`,
      { waitUntil: 'domcontentloaded' },
    );
    const trackAfterEdit = await readPromisedDates(page, 'track-order-promised-delivery');
    assert(
      trackAfterEdit === confirmationDates,
      `TrackOrder must stay frozen after a settings change (${trackAfterEdit} vs ${confirmationDates})`,
    );

    await admin.goto(`${BASE_URL}/admin/orders/${placedOrderId}`, { waitUntil: 'domcontentloaded' });
    const adminAfterEdit = await readPromisedDates(admin, 'admin-order-promise');
    assert(
      adminAfterEdit === confirmationDates,
      `Admin detail must stay frozen after a settings change (${adminAfterEdit} vs ${confirmationDates})`,
    );

    assert(pageErrors.length === 0, `Uncaught page errors: ${pageErrors.join(' | ')}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);

    console.log(
      'PASS: Delivery filters/counts, URL replay, product page, cart, live admin edits, 375px sheet and the frozen order promise (cart → checkout → confirmation → tracking → invoice → admin) all passed cleanly.',
    );
  } catch (err) {
    if (serverLogs) {
      console.error('Preview server output:\n', serverLogs);
    }
    if (activePage) {
      try {
        console.error('Failing URL:', activePage.url());
        const snapshot = await activePage.evaluate(() => ({
          lang: document.documentElement.lang,
          visibility: document.visibilityState,
          body: (document.body.innerText || '').slice(0, 800),
        }));
        console.error('Page snapshot:', JSON.stringify(snapshot, null, 2));
        fs.mkdirSync('test-results', { recursive: true });
        await activePage.screenshot({ path: 'test-results/delivery-failure.png', fullPage: false });
      } catch {
        // Diagnostics must never mask the original failure.
      }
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
