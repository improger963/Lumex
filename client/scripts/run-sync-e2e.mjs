import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

/**
 * LUMEX cross-surface sync harness (npm run test:sync).
 *
 * For every row of docs/SYNC_MATRIX.md it drives the REAL admin UI in tab A and
 * asserts the storefront consumer in tab B reflects the mutation without a
 * manual reload (<= 2.5 s), then survives a hard reload, in hy AND ru.
 *
 * Contexts are per-browser-profile (IndexedDB). A brand-new browser context is
 * a new visitor profile with fresh seed data, so "fresh context sees the admin
 * change" is a documented platform limit, not a passing row here.
 */

const PORT = Number(process.env.SYNC_E2E_PORT ?? 4183);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const LANG_STORAGE_KEY = 'lumex_lang';
const LOCALES = ['hy', 'ru'];
/** The storefront must reflect an admin commit without a reload within this. */
const SYNC_BUDGET_MS = 2500;
/** Schedule flips additionally wait for the boundary + a refetch roundtrip. */
const SCHEDULE_BUDGET_MS = 12000;
const ADMIN_EMAIL = 'admin@lumex.am';
const ADMIN_PASSWORD = 'admin123';
const ORDER_PHONE = '+37491334455';

const UI = {
  hy: {
    saveDraft: 'Պահպանել սևագիր',
    publish: 'Հրապարակել',
    draftBadge: 'Սևագիր',
    schedule: 'Պլանավորել',
    unsavedBar: 'Կան չպահպանված փոփոխություններ',
    settingsSave: 'Պահպանել փոփոխությունները',
    lowStock: (n) => `Քիչ է (${n} հատ)`,
    freeShippingUnlocked: 'Դուք ստացել եք անվճար առաքում Երևանում',
    splitNote: 'Պատվերը կարող է առաքվել մասերով',
    notFound: 'Էջը չի գտնվել',
    newsletterTab: 'Բաժանորդներ',
  },
  ru: {
    saveDraft: 'Сохранить черновик',
    publish: 'Опубликовать',
    draftBadge: 'Черновик',
    schedule: 'Запланировать',
    unsavedBar: 'Есть несохранённые изменения',
    settingsSave: 'Сохранить изменения',
    lowStock: (n) => `Мало (${n} шт.)`,
    freeShippingUnlocked: 'Вам доступна бесплатная доставка по Еревану',
    splitNote: 'Заказ может быть доставлен частями',
    notFound: 'Страница не найдена',
    newsletterTab: 'Подписчики',
  },
};

const results = [];
let currentRow = null;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttpOk(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Server at ${url} did not respond within ${timeoutMs}ms`);
}

function stopChild(child) {
  if (!child) return;
  try {
    if (child.pid) process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

async function runBuild() {
  await new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`vite build failed (${code}): ${stderr}`));
    });
  });
}

// ------------------------------------------------------------------ records

async function row(id, label, fn) {
  currentRow = { id, label };
  const started = Date.now();
  try {
    await fn();
    results.push({ ...currentRow, status: 'PASS', ms: Date.now() - started });
    console.log(`  PASS  ${id} · ${label} (${Date.now() - started}ms)`);
  } catch (err) {
    results.push({
      ...currentRow,
      status: 'FAIL',
      ms: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    });
    console.log(`  FAIL  ${id} · ${label}: ${err?.message ?? err}`);
    throw err;
  } finally {
    currentRow = null;
  }
}

/** Runs a row but records its failure instead of aborting the whole locale. */
async function softRow(id, label, fn) {
  try {
    await row(id, label, fn);
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ helpers

async function goto(page, path) {
  await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' });
}

async function bodyText(page) {
  return page.evaluate(() => document.body.innerText.replace(/\u00A0/g, ' '));
}

async function waitForBodyText(page, needle, timeout = SYNC_BUDGET_MS) {
  const compact = needle.replace(/\u00A0/g, ' ');
  await page.waitForFunction(
    (text) => document.body.innerText.replace(/\u00A0/g, ' ').includes(text),
    compact,
    { timeout },
  );
}

async function waitForBodyTextGone(page, needle, timeout = SYNC_BUDGET_MS) {
  const compact = needle.replace(/\u00A0/g, ' ');
  await page.waitForFunction(
    (text) => !document.body.innerText.replace(/\u00A0/g, ' ').includes(text),
    compact,
    { timeout },
  );
}

async function assertPersistsAfterReload(page, check, label) {
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForLoadState('networkidle');
  await check();
  void label;
}

async function loginAdmin(admin) {
  await goto(admin, '/admin/login');
  await admin.fill('#admin-email', ADMIN_EMAIL);
  await admin.fill('#admin-password', ADMIN_PASSWORD);
  await admin.locator('form button[type="submit"]').click();
  await admin.waitForURL(/\/admin$/);
  await admin.locator('[data-testid="admin-realtime-status"]').waitFor({ state: 'visible' });
}

async function waitForToast(page, timeout = 10000) {
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'visible', timeout });
}

// --------------------------------------------------------------- storefront

async function openFirstCatalogProduct(storefront) {
  await goto(storefront, '/catalog?q=LX-105&inStock=true');
  await storefront.locator('main article a[href^="/product/"]').first().click();
  await storefront.waitForURL(/\/product\//);
  await storefront.locator('h1').waitFor({ state: 'visible' });
  const skuText = await storefront.locator('main p.font-mono').first().innerText();
  const sku = skuText.replace(/^[^:]+:\s*/, '').trim();
  assert(sku.startsWith('LX-'), `Expected an LX- SKU, got "${skuText}"`);
  return { url: new URL(storefront.url()).pathname, sku };
}

async function addCurrentProductToCart(storefront) {
  const before = Number(
    (await storefront.locator('[data-testid="cart-count"]').first().textContent().catch(() => '0')) ?? '0',
  );
  const primaryCta = storefront.locator('main [data-testid="product-add-to-cart"]');
  await primaryCta.waitFor({ state: 'visible', timeout: 15000 });
  await primaryCta.first().click();
  await storefront.waitForFunction(
    (prev) => {
      const el = document.querySelector('[data-testid="cart-count"]');
      const next = Number(el?.textContent ?? '0');
      return next > prev;
    },
    Number.isFinite(before) ? before : 0,
    { timeout: 8000 },
  );
}

/** Empties the persisted cart through the real cart UI (trash buttons). */
async function clearCart(storefront) {
  await goto(storefront, '/cart');
  for (let i = 0; i < 12; i += 1) {
    const trash = storefront.locator('main button:has(svg.lucide-trash-2)').first();
    if ((await trash.count()) === 0) return;
    await trash.click();
    await sleep(200);
  }
}

/** Adds one more distinct in-stock product so the cart holds two lines. */
async function addSecondDistinctProduct(storefront, firstPath) {
  await goto(storefront, '/catalog?inStock=true');
  const links = storefront.locator('main article a[href^="/product/"]');
  await links.first().waitFor({ state: 'visible', timeout: 15000 });
  const count = await links.count();
  const diagnostics = [];
  for (let i = 0; i < Math.min(count, 8); i += 1) {
    const href = await links.nth(i).getAttribute('href');
    if (!href || href === firstPath) continue;
    const before = await storefront.evaluate(() => {
      const el = document.querySelector('[data-testid="cart-count"]');
      return Number(el?.textContent ?? '0');
    });
    await goto(storefront, href);
    // The product query resolves after networkidle, so the buy box (and its
    // CTA) mounts a beat later - wait for the real heading text first (the
    // loading skeleton renders an empty h1).
    const rendered = await storefront
      .waitForFunction(
        () => {
          const h1 = document.querySelector('main h1');
          return Boolean(h1 && (h1.textContent ?? '').trim().length > 0);
        },
        undefined,
        { timeout: 15000 },
      )
      .then(() => true)
      .catch(() => false);
    if (!rendered) {
      diagnostics.push(`${href}: product page never rendered`);
      continue;
    }
    const addBtn = storefront.locator('main [data-testid="product-add-to-cart"]:visible').first();
    const hasCta = await addBtn
      .waitFor({ state: 'visible', timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    if (!hasCta) {
      diagnostics.push(`${href}: no add button`);
      continue;
    }
    if (!(await addBtn.isEnabled())) {
      diagnostics.push(`${href}: add button disabled`);
      continue;
    }
    await addBtn.click();
    try {
      await storefront.waitForFunction(
        (prev) => {
          const el = document.querySelector('[data-testid="cart-count"]');
          return Number(el?.textContent ?? '0') > prev;
        },
        before,
        { timeout: 5000 },
      );
      return href;
    } catch {
      diagnostics.push(`${href}: cart count stayed at ${before}`);
    }
  }
  throw new Error(
    `Could not add a second distinct in-stock product to the cart (${count} cards; ${diagnostics.join(', ') || 'no candidates'})`,
  );
}

// -------------------------------------------------------------------- admin

async function setInventoryStock(admin, sku, target) {
  await goto(admin, '/admin/inventory');
  await admin.locator('main input').first().fill(sku);
  const invRow = admin.locator('tbody tr', { hasText: sku }).first();
  await invRow.waitFor({ state: 'visible', timeout: 10000 });
  await invRow.locator('button:has(svg.lucide-arrow-down-up)').click();
  const dialog = admin.locator('[role="dialog"]');
  await dialog.waitFor({ state: 'visible' });
  const currentText = await dialog.locator('p.font-mono').innerText();
  const match = currentText.match(/(-?\d+)\s*$/);
  const current = match ? Number(match[1]) : 0;
  const delta = target - current;
  if (delta !== 0) {
    await admin.fill('#adjust-delta', String(delta));
    await admin.selectOption('#adjust-reason', 'correction');
    await admin.fill('#adjust-note', 'Sync E2E adjustment');
    await dialog.locator('button[type="submit"]').click();
    await dialog.locator('[data-slot="dialog-footer"] button').last().click();
  } else {
    await admin.keyboard.press('Escape');
  }
  await dialog.waitFor({ state: 'detached', timeout: 10000 });
  return current;
}

async function editProductPrice(admin, sku, delta) {
  await goto(admin, `/admin/products?q=${encodeURIComponent(sku)}`);
  const prodRow = admin.locator('tbody tr', { hasText: sku }).first();
  await prodRow.waitFor({ state: 'visible', timeout: 10000 });
  await prodRow.locator('button:has(svg.lucide-pencil)').first().click();
  const priceInput = prodRow.locator('input[type="number"]').first();
  await priceInput.waitFor({ state: 'visible' });
  const current = Number(await priceInput.inputValue());
  await priceInput.fill(String(current + delta));
  await prodRow.locator('button:has(svg.lucide-check)').first().click();
  await priceInput.waitFor({ state: 'detached', timeout: 10000 });
  return current + delta;
}

async function setProductActive(admin, sku, active) {
  await goto(admin, `/admin/products?q=${encodeURIComponent(sku)}`);
  const prodRow = admin.locator('tbody tr', { hasText: sku }).first();
  await prodRow.waitFor({ state: 'visible', timeout: 10000 });
  const toggle = prodRow.locator('[role="switch"]').first();
  const isActive = (await toggle.getAttribute('aria-checked')) === 'true';
  if (isActive !== active) await toggle.click();
  await admin.waitForFunction(
    ([rowSku, want]) => {
      const rows = Array.from(document.querySelectorAll('tbody tr'));
      const target = rows.find((r) => r.textContent?.includes(rowSku));
      const sw = target?.querySelector('[role="switch"]');
      return sw?.getAttribute('aria-checked') === String(want);
    },
    [sku, active],
    { timeout: 10000 },
  );
  await sleep(400);
}

async function saveSettings(admin) {
  await admin.locator('[data-testid="sticky-save-submit"]').first().click();
  await waitForToast(admin);
}

/**
 * Phase 05 §8 — the settings workspace mounts one tab at a time, so a caller has
 * to select the tab that owns the control it is checking.
 */
async function openSettings(admin, tab = 'store') {
  await goto(admin, tab === 'store' ? '/admin/settings' : `/admin/settings?tab=${tab}`);
  await admin
    .locator('section[id^="settings-"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15000 });
}

async function saveContentDraft(admin, locale) {
  // The CMS editor renders this action twice: once in the header toolbar and once
  // in the sticky unsaved-changes bar. Both are equivalent; the bar exists exactly
  // while the draft is dirty, which is the state this helper is called in.
  const stickyBar = admin.getByRole('region', { name: UI[locale].unsavedBar });
  await stickyBar.getByRole('button', { name: UI[locale].saveDraft, exact: true }).click();
  await waitForToast(admin);
}

/**
 * Confirms the dialog via its footer action. The shared DialogContent appends a
 * close (X) button AFTER the children, so "last button" would close without
 * committing — always scope to the dialog footer.
 */
async function confirmDialog(admin) {
  const dialog = admin.locator('[role="dialog"]').first();
  await dialog.waitFor({ state: 'visible' });
  await dialog.locator('[data-slot="dialog-footer"] button').last().click();
  await dialog.waitFor({ state: 'detached', timeout: 15000 });
}

/** Publishes the currently edited content record (drafts are never visible). */
async function publishContent(admin, locale) {
  const publishButton = () =>
    admin.getByRole('button', { name: UI[locale].publish, exact: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await publishButton().click();
    await waitForToast(admin);
    await sleep(600);
    const stillDraft = await admin
      .locator('main span')
      .filter({ hasText: new RegExp(`^\\s*${UI[locale].draftBadge}\\s*$`) })
      .count();
    if (stillDraft === 0) return;
  }
  throw new Error('Content record stayed in draft after publish');
}

// ------------------------------------------------------------------- rows

async function runLocale(browser, locale) {
  const label = locale;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(
    ([key, lang]) => {
      try {
        window.localStorage.setItem(key, lang);
      } catch {
        // storage unavailable
      }
    },
    [LANG_STORAGE_KEY, locale],
  );

  const consoleErrors = [];
  const pageErrors = [];
  const attach = (p) => {
    p.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (text.includes('picsum.photos') || text.includes('WebSocket')) return;
      consoleErrors.push(`[${label}] ${text} @ ${msg.location()?.url ?? '?'}`);
    });
    p.on('pageerror', (err) => pageErrors.push(`[${label}] ${err.message}`));
  };

  const storefront = await context.newPage();
  const admin = await context.newPage();
  attach(storefront);
  attach(admin);

  try {
    const { url: productPath, sku } = await openFirstCatalogProduct(storefront);
    await addCurrentProductToCart(storefront);
    await loginAdmin(admin);

    const ok = {};

    // 1. stock -> open product page badge (live) + persists
    ok.stock = await softRow(`${locale}:stock-product`, 'stock adjust -> product page', async () => {
      await goto(storefront, productPath);
      const base = await setInventoryStock(admin, sku, 2);
      const target = base === 2 ? 3 : 2;
      if (target !== 2) await setInventoryStock(admin, sku, target);
      const needle = UI[locale].lowStock(target);
      await waitForBodyText(storefront, needle);
      await assertPersistsAfterReload(storefront, () => waitForBodyText(storefront, needle, 8000));
    });

    // 2. price -> catalog card price and text stay in sync
    ok.price = await softRow(`${locale}:price-catalog`, 'price edit -> catalog card', async () => {
      await goto(storefront, `/catalog?q=${encodeURIComponent(sku)}`);
      await storefront.locator('main article').first().waitFor({ state: 'visible' });
      const readPrice = async () =>
        storefront.evaluate(() => {
          const article = document.querySelector('main article');
          if (!article) return null;
          const text = article.innerText.replace(/\u00A0/g, ' ');
          const m = text.match(/(\d[\d\s]*)\s*֏/);
          return m ? Number(m[1].replace(/\s/g, '')) : null;
        });
      const before = await readPrice();
      assert(before !== null, 'Catalog card did not expose a price');
      await editProductPrice(admin, sku, 250);
      await storefront.waitForFunction(
        (prev) => {
          const article = document.querySelector('main article');
          if (!article) return false;
          const m = article.innerText.replace(/\u00A0/g, ' ').match(/(\d[\d\s]*)\s*֏/);
          const now = m ? Number(m[1].replace(/\s/g, '')) : null;
          return now !== null && now !== prev;
        },
        before,
        { timeout: SYNC_BUDGET_MS },
      );
      const live = await readPrice();
      await assertPersistsAfterReload(storefront, async () => {
        await storefront.locator('main article').first().waitFor({ state: 'visible' });
        const persisted = await readPrice();
        assert(persisted === live, `Price did not persist: live=${live} reloaded=${persisted}`);
      });
    });

    // 3. price -> open checkout revalidation banner (live)
    ok.checkoutBanner = await softRow(
      `${locale}:price-checkout`,
      'price edit -> checkout banner',
      async () => {
        // Rebuild a price-fresh cart line so any banner can only come from the
        // mutation performed below (earlier rows already moved this price).
        await clearCart(storefront);
        await goto(storefront, productPath);
        await addCurrentProductToCart(storefront);
        await goto(storefront, '/checkout');
        await storefront.locator('#checkout-name').waitFor({ state: 'visible' });
        assert(
          (await storefront.locator('[data-testid="checkout-price-changed-banner"]').count()) === 0,
          'Checkout showed a stale-price banner before any price change',
        );
        await editProductPrice(admin, sku, 250);
        await storefront
          .locator('[data-testid="checkout-price-changed-banner"]')
          .waitFor({ state: 'visible', timeout: SYNC_BUDGET_MS });
      },
    );

    // 4. deactivate -> live unavailable badge, catalog removal, direct URL 404
    ok.deactivate = await softRow(
      `${locale}:product-deactivate`,
      'deactivate -> live + catalog + 404',
      async () => {
        const viewer = await context.newPage();
        attach(viewer);
        try {
          await goto(viewer, productPath);
          await viewer.locator('h1').waitFor({ state: 'visible' });
          await setProductActive(admin, sku, false);
          await viewer
            .locator('[data-testid="product-unavailable-live"]')
            .waitFor({ state: 'visible', timeout: SYNC_BUDGET_MS });

          await goto(storefront, `/catalog?q=${encodeURIComponent(sku)}`);
          await storefront.waitForFunction(
            (query) => {
              const articles = Array.from(document.querySelectorAll('main article'));
              return (
                articles.length === 0 ||
                !articles.some((a) => a.textContent?.includes(query))
              );
            },
            sku,
            { timeout: SYNC_BUDGET_MS },
          );

          await goto(storefront, productPath);
          await waitForBodyText(storefront, UI[locale].notFound, 8000);
        } finally {
          await viewer.close();
          await setProductActive(admin, sku, true);
        }
      },
    );

    // 5. order status -> TrackOrder timeline live
    ok.order = await softRow(`${locale}:order-status`, 'order status -> TrackOrder', async () => {
      await goto(admin, '/admin/orders');
      await admin.locator('tbody tr').first().waitFor({ state: 'visible' });

      await goto(storefront, '/checkout');
      await storefront.waitForFunction(
        () =>
          !document.querySelector('[data-testid="checkout-blocking-issues"]') &&
          Boolean(document.querySelector('#checkout-name')),
        undefined,
        { timeout: 10000 },
      );
      await storefront.fill('#checkout-name', 'Sync Harness Buyer');
      await storefront.fill('#checkout-phone', ORDER_PHONE);
      await storefront.fill('#checkout-email', 'sync.buyer@lumex.am');
      await storefront.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();
      await storefront.locator('#checkout-street').waitFor({ state: 'visible' });
      await storefront.fill('#checkout-street', 'Sync 20');
      await storefront.fill('#checkout-building', '1');
      await storefront.fill('#checkout-address', 'Yerevan, Sync 20');
      await storefront.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();
      await storefront.locator('input[type="radio"][value="cash_on_delivery"]').check();
      await storefront.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();
      const submit = storefront.locator('main form button[type="submit"]').first();
      await submit.waitFor({ state: 'visible' });
      await storefront.waitForFunction(
        () => {
          const btn = document.querySelector('main form button[type="submit"]');
          return Boolean(btn && !btn.hasAttribute('disabled'));
        },
        undefined,
        { timeout: 10000 },
      );
      await submit.click();
      await storefront.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 15000 });
      const orderId = new URL(storefront.url()).pathname.match(/ORD-[A-Z0-9-]+/i)[0];

      await admin.locator('[data-testid="new-orders-banner"]').waitFor({ state: 'visible', timeout: 10000 });
      await admin.locator('[data-testid="show-new-orders-btn"]').click();
      await admin.locator(`tbody tr:has-text("${orderId}")`).first().waitFor({ state: 'visible', timeout: 8000 });

      await goto(
        storefront,
        `/track-order?orderId=${encodeURIComponent(orderId)}&phone=${encodeURIComponent(ORDER_PHONE)}`,
      );
      await storefront.locator(`text=${orderId}`).first().waitFor({ state: 'visible' });
      const progressStyle = () =>
        storefront.evaluate(() => {
          const el = document.querySelector('main div[style*="calc("]');
          return el instanceof HTMLElement ? el.style.width : '';
        });
      const beforeProgress = await progressStyle();
      assert(beforeProgress !== '', 'TrackOrder timeline progress bar not found');
      await sleep(500);

      await goto(admin, `/admin/orders/${orderId}`);
      await admin.locator('h1').waitFor({ state: 'visible' });
      const confirmBtn = admin
        .locator('header, main')
        .locator('button')
        .filter({ hasText: /Հաստատված|Подтверждён/i })
        .first();
      await confirmBtn.waitFor({ state: 'visible', timeout: 10000 });
      await confirmBtn.click();
      await confirmDialog(admin);

      // The progress bar only advances once the storefront refetched the order.
      await storefront.waitForFunction(
        (prev) => {
          const el = document.querySelector('main div[style*="calc("]');
          return el instanceof HTMLElement && el.style.width !== prev;
        },
        beforeProgress,
        { timeout: SYNC_BUDGET_MS },
      );
      const afterProgress = await progressStyle();
      await storefront
        .locator('[data-testid="order-live-updated-badge"]')
        .waitFor({ state: 'visible', timeout: SYNC_BUDGET_MS });
      await assertPersistsAfterReload(storefront, async () => {
        await storefront.locator(`text=${orderId}`).first().waitFor({ state: 'visible' });
        const persisted = await progressStyle();
        assert(
          persisted === afterProgress,
          `TrackOrder status did not persist: live=${afterProgress} reloaded=${persisted}`,
        );
      });
    });

    // 6. free-shipping threshold -> open cart
    ok.freeShipping = await softRow(
      `${locale}:settings-free-shipping`,
      'free-shipping threshold -> cart',
      async () => {
        // Placing the order in the previous row emptied the cart.
        await goto(storefront, productPath);
        await addCurrentProductToCart(storefront);
        await goto(storefront, '/cart');
        await waitForBodyText(storefront, '֏', 8000);
        await openSettings(admin, 'delivery');
        // Phase 05 §9 — the free-delivery threshold is authored per region.
        const thresholdFields = await admin.locator('[name$=".freeAbove"]').all();
        assert(
          thresholdFields.length > 0,
          'Delivery tab exposed no region rows to set a free-shipping threshold on',
        );
        const previousThresholds = [];
        for (const field of thresholdFields) previousThresholds.push(await field.inputValue());
        for (const field of thresholdFields) await field.fill('1');
        await saveSettings(admin);
        await waitForBodyText(storefront, UI[locale].freeShippingUnlocked);
        await assertPersistsAfterReload(storefront, () =>
          waitForBodyText(storefront, UI[locale].freeShippingUnlocked, 8000),
        );
        // Leave the owner's thresholds exactly as they were found.
        await openSettings(admin, 'delivery');
        const restoredFields = await admin.locator('[name$=".freeAbove"]').all();
        for (let i = 0; i < restoredFields.length; i += 1) {
          await restoredFields[i].fill(previousThresholds[i] ?? '');
        }
        await saveSettings(admin);
      },
    );

    // 7. contact phone -> footer (formatPhone groups digits, so compare digits)
    const syncedPhoneDigits = '37499001122';
    ok.contact = await softRow(
      `${locale}:settings-contact`,
      'contact phone -> footer',
      async () => {
        await goto(storefront, '/');
        await openSettings(admin);
        await admin.fill('#store-phone', '+37499001122');
        await saveSettings(admin);
        const footerHasPhone = () =>
          storefront.evaluate(
            (digits) => {
              const el = document.querySelector('footer');
              return Boolean(el && (el.innerText ?? '').replace(/\D/g, '').includes(digits));
            },
            syncedPhoneDigits,
          );
        await storefront.locator('footer').first().waitFor({ state: 'visible' });
        await storefront.waitForFunction(
          (digits) => {
            const el = document.querySelector('footer');
            return Boolean(el && (el.innerText ?? '').replace(/\D/g, '').includes(digits));
          },
          syncedPhoneDigits,
          { timeout: SYNC_BUDGET_MS },
        );
        await assertPersistsAfterReload(storefront, async () => {
          await storefront.waitForFunction(
            (digits) => {
              const el = document.querySelector('footer');
              return Boolean(el && (el.innerText ?? '').replace(/\D/g, '').includes(digits));
            },
            syncedPhoneDigits,
            { timeout: 8000 },
          );
          assert(await footerHasPhone(), 'Footer lost the synced phone after reload');
        });
      },
    );

    // 8. CMS announcement edit -> storefront bar live
    const announcementMarker = `SYNC-ANN-${locale.toUpperCase()}`;
    ok.announcement = await softRow(
      `${locale}:cms-announcement`,
      'announcement edit -> storefront bar',
      async () => {
        await goto(storefront, '/');
        await goto(admin, '/admin/website?tab=home&section=announcement');
        await admin.locator('#ann-enabled').waitFor({ state: 'visible', timeout: 15000 });
        if (!(await admin.locator('#ann-enabled').isChecked())) {
          await admin.check('#ann-enabled');
        }
        await admin.fill(`#ann-text-${locale}`, announcementMarker);
        await saveContentDraft(admin, locale);
        await publishContent(admin, locale);
        await waitForBodyText(storefront, announcementMarker);
        await assertPersistsAfterReload(storefront, () =>
          waitForBodyText(storefront, announcementMarker, 8000),
        );
      },
    );

    // 9. brand/SEO edit -> document.title live, then scheduled expiry + return
    const brandMarker = `MARKA-${locale.toUpperCase()}`;
    ok.brandSchedule = await softRow(
      `${locale}:cms-siteinfo-schedule`,
      'brand edit -> title, schedule expiry + return',
      async () => {
        await goto(storefront, productPath);
        await goto(admin, '/admin/website?tab=branding');
        await admin.locator(`#site-brand-${locale}`).waitFor({ state: 'visible', timeout: 15000 });
        await admin.fill(`#site-brand-${locale}`, brandMarker);
        await saveContentDraft(admin, locale);
        await publishContent(admin, locale);
        await storefront.waitForFunction(
          (marker) => document.title.includes(marker),
          brandMarker,
          { timeout: SYNC_BUDGET_MS },
        );

        const localStamp = (offsetMs) => {
          const d = new Date(Date.now() + offsetMs);
          const pad = (n) => String(n).padStart(2, '0');
          return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        };

        // Expire the live brand 4s from now — the storefront must revert on time.
        await admin.getByRole('button', { name: UI[locale].schedule, exact: true }).click();
        await admin.locator('#cms-publish-at').waitFor({ state: 'visible' });
        await admin.fill('#cms-publish-at', localStamp(-120000));
        await admin.fill('#cms-unpublish-at', localStamp(4000));
        await confirmDialog(admin);
        await waitForToast(admin);

        await storefront.waitForFunction(
          (marker) => !document.title.includes(marker),
          brandMarker,
          { timeout: SCHEDULE_BUDGET_MS },
        );

        // Publish it again 4s from now — it must come back without a reload.
        await admin.getByRole('button', { name: UI[locale].schedule, exact: true }).click();
        await admin.locator('#cms-publish-at').waitFor({ state: 'visible' });
        await admin.fill('#cms-publish-at', localStamp(4000));
        await admin.fill('#cms-unpublish-at', '');
        await confirmDialog(admin);
        await waitForToast(admin);

        await storefront.waitForFunction(
          (marker) => document.title.includes(marker),
          brandMarker,
          { timeout: SCHEDULE_BUDGET_MS },
        );
      },
    );

    // 10. split shipments note -> cart + checkout (only when promises differ)
    ok.split = await softRow(
      `${locale}:split-shipments`,
      'split shipments -> cart + checkout note',
      async () => {
        await addSecondDistinctProduct(storefront, productPath);
        await setInventoryStock(admin, sku, 0);

        await openSettings(admin, 'delivery');
        // Base UI renders <span role="switch"> with the id on a hidden sibling
        // checkbox, so toggle through the associated label and verify the state.
        const splitInput = admin.locator('#delivery-split-shipments');
        await splitInput.waitFor({ state: 'attached', timeout: 15000 });
        if (!(await splitInput.isChecked())) {
          const splitLabel = admin.locator('label[for="delivery-split-shipments"]').first();
          await splitLabel.scrollIntoViewIfNeeded();
          await splitLabel.click();
          const turnedOn = await admin
            .waitForFunction(
              () => {
                const el = document.querySelector('#delivery-split-shipments');
                return el instanceof HTMLInputElement && el.checked;
              },
              undefined,
              { timeout: 2000 },
            )
            .then(() => true)
            .catch(() => false);
          if (!turnedOn) {
            // Fall back to the switch root itself (the input's sibling span).
            await admin.evaluate(() => {
              const input = document.querySelector('#delivery-split-shipments');
              const root = input?.previousElementSibling;
              if (root instanceof HTMLElement) root.click();
            });
            await admin.waitForFunction(
              () => {
                const el = document.querySelector('#delivery-split-shipments');
                return el instanceof HTMLInputElement && el.checked;
              },
              undefined,
              { timeout: 5000 },
            );
          }
        }
        await saveSettings(admin);

        await goto(storefront, '/cart');
        await storefront
          .locator('[data-testid="cart-split-shipments"]')
          .waitFor({ state: 'visible', timeout: 8000 });
        const noteText = await bodyText(storefront);
        assert(
          noteText.includes(UI[locale].splitNote),
          'Cart split-shipment note text is missing',
        );
        await assertPersistsAfterReload(storefront, () =>
          storefront
            .locator('[data-testid="cart-split-shipments"]')
            .waitFor({ state: 'visible', timeout: 8000 }),
        );

        await goto(storefront, '/checkout');
        await storefront
          .locator('[data-testid="checkout-split-shipments"]')
          .waitFor({ state: 'visible', timeout: 10000 });

        // Restore the harness-visible stock for the next locale run.
        await setInventoryStock(admin, sku, 2);
      },
    );

    // 11. newsletter signup (storefront) -> admin Moderation tab (live)
    ok.newsletter = await softRow(
      `${locale}:newsletter-cross-tab`,
      'newsletter signup -> admin moderation',
      async () => {
        const email = `sync-${locale}-${Date.now()}@example.com`;
        // Open the consumer (admin newsletter tab) BEFORE mutating.
        await goto(admin, '/admin/moderation');
        await admin
          .getByRole('button', { name: UI[locale].newsletterTab, exact: true })
          .click();
        await waitForBodyText(admin, locale === 'hy' ? 'բաժանորդ' : 'подписчик', 8000);
        assert(!(await bodyText(admin)).includes(email), 'Email pre-existed');

        const newsletterForm = storefront.locator('footer form').first();
        await goto(storefront, '/');
        await newsletterForm.waitFor({ state: 'visible', timeout: 10000 });
        await newsletterForm.locator('input[type="email"]').fill(email);
        await newsletterForm.locator('button[type="submit"]').click();
        await waitForToast(storefront);

        await waitForBodyText(admin, email);
        await assertPersistsAfterReload(admin, async () => {
          await admin
            .getByRole('button', { name: UI[locale].newsletterTab, exact: true })
            .click();
          await waitForBodyText(admin, email, 8000);
        });
      },
    );

    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);

    const failed = Object.entries(ok).filter(([, value]) => !value);
    assert(
      failed.length === 0,
      `Locale ${locale}: failed rows: ${failed.map(([key]) => key).join(', ')}`,
    );
    console.log(`PASS: ${locale} sync rows (${Object.keys(ok).length} rows, no page/console errors)`);
  } finally {
    await context.close();
  }
}

async function run() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npm run build before npm run test:sync.');
  }
  const executablePath = resolveExecutablePath();
  let preview = null;
  let browser;

  try {
    // Fresh build in BroadcastChannel mode so the default transport is proven.
    await runBuild();

    preview = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
    let previewLogs = '';
    preview.stdout.on('data', (chunk) => {
      previewLogs += chunk.toString();
    });
    preview.stderr.on('data', (chunk) => {
      previewLogs += chunk.toString();
    });
    await waitForHttpOk(BASE_URL).catch((err) => {
      throw new Error(`${err.message}\n${previewLogs}`);
    });

    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    for (const locale of LOCALES) {
      console.log(`\n== ${locale.toUpperCase()} ==`);
      await runLocale(browser, locale);
    }

    const passed = results.filter((r) => r.status === 'PASS').length;
    const failed = results.filter((r) => r.status !== 'PASS');
    console.log(`\nSYNC E2E summary: ${passed}/${results.length} rows PASS`);
    if (failed.length > 0) {
      for (const rowResult of failed) {
        console.log(` - ${rowResult.id}: ${rowResult.error}`);
      }
      throw new Error(`${failed.length} sync row(s) failed`);
    }
    console.log('PASS: sync matrix harness (hy + ru, two tabs, no reload, reload persistence)');
  } finally {
    if (browser) await browser.close();
    stopChild(preview);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
