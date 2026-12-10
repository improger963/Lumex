/**
 * LUMEX promotion acceptance harness.
 *
 * Local only: serves `dist` through `vite preview`, uses a throwaway Playwright
 * browser context (fresh IndexedDB per context) and the simulated checkout.
 *
 *   node scripts/qa-promotions.mjs [--only=01,02] [--port=4199]
 *
 * Every scenario prints `expected=... observed=...` so a failure is evidence,
 * not just a red line.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

let PORT = Number(process.env.QA_PORT || 4199);
let BASE = `http://127.0.0.1:${PORT}`;
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '')
  .replace('--only=', '')
  .split(',')
  .filter(Boolean);

const BASE_PRICE = 100_000;
const PROMO_PRODUCT = 20; // %  -> 80 000
const PROMO_CATEGORY = 30; // % -> 70 000 (lowest price wins)
const SEQUENTIAL_WRONG = 56_000; // 100 000 * 0.8 * 0.7 — must never appear

const results = [];
/** Sentinel for an IndexedDB read that never settled. */
const IDB_TIMEOUT = Symbol('idb-timeout');
/** Elapsed-time breadcrumbs: a frozen run points at the exact step. */
let stepMark = Date.now();
function step(label) {
  const now = Date.now();
  console.log(`      \u00b7 ${label} (+${((now - stepMark) / 1000).toFixed(1)}s)`);
  stepMark = now;
}
/**
 * Evidence gathering must never be what stops a run: every probe settles, and a
 * dead probe says so instead of freezing the whole suite.
 */
async function safe(label, fn, ms = 10_000) {
  const marker = Symbol(label);
  const value = await Promise.race([fn(), sleep(ms).then(() => marker)]);
  return value === marker ? `${label}:timed-out` : value;
}
let ctx = null;
/** Every assertion checked so far, printed when a scenario fails. */
const trail = [];

class ScenarioError extends Error {
  constructor(label, expected, observed) {
    super(label);
    this.expected = expected;
    this.observed = observed;
  }
}

function assertEq(actual, expected, label) {
  if (actual !== expected) throw new ScenarioError(label, expected, actual);
  const line = `${label}: expected=${expected} observed=${actual}`;
  trail.push(line);
  return line;
}

function assert(cond, label, expected, observed) {
  if (!cond) throw new ScenarioError(label, expected, observed);
  const line = `${label}: ${expected}`;
  trail.push(line);
  return line;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------ helpers */

async function loginAdmin(page, email = 'admin@lumex.am', password = 'admin123') {
  await page.goto(`${BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#admin-email', { timeout: 30_000 });
  await page.fill('#admin-email', email);
  await page.fill('#admin-password', password);
  await page.click('button[type="submit"]');
  await page.waitForURL(
    (url) => url.pathname.startsWith('/admin') && !url.pathname.includes('login'),
    { timeout: 30_000 },
  );
  await page.waitForTimeout(400);
}

/** Detail-page price block (the buy box), not catalog cards. */
async function detailPrice(page) {
  const el = page
    .locator('main div[data-testid="price-block"]:has(.text-price-detail)')
    .first();
  await el.waitFor({ state: 'visible', timeout: 20_000 });
  const original = await el.getAttribute('data-original-price');
  return {
    price: Number(await el.getAttribute('data-price')),
    original: original === null ? undefined : Number(original),
    percent: Number(await el.getAttribute('data-discount-percent')),
  };
}

/** All "-N%" badges currently rendered in the storefront main area. */
async function discountBadges(page) {
  return (await page.locator('main span', { hasText: /^-\d+%$/ }).allTextContents())
    .map((s) => s.trim());
}

/** Badges inside the buy-box price block only (not recommendation cards). */
async function priceBlockBadges(page) {
  const block = page
    .locator('main div[data-testid="price-block"]:has(.text-price-detail)')
    .first();
  return (await block.locator('span').allTextContents())
    .map((s) => s.trim())
    .filter((s) => /^-\d+%$/.test(s));
}

async function storefront(page, slug) {
  await page.goto(`${BASE}/product/${slug}`, { waitUntil: 'domcontentloaded' });
  return detailPrice(page);
}

/**
 * Reads the stored product row straight out of the disposable IndexedDB.
 * The handle is always closed and the read always settles: a hanging
 * `page.evaluate` would freeze the whole run with no evidence at all.
 */
async function readStoredProduct(page, productId) {
  const read = page
    .evaluate(
      (id) =>
        new Promise((resolve) => {
          let handle = null;
          let settled = false;
          const finish = (value) => {
            if (settled) return;
            settled = true;
            try {
              handle?.close();
            } catch {
              /* already closed */
            }
            resolve(value);
          };
          const open = indexedDB.open('lumex_db');
          open.onerror = () => finish(null);
          open.onblocked = () => finish(null);
          open.onsuccess = () => {
            handle = open.result;
            try {
              const tx = handle.transaction('products', 'readonly');
              const get = tx.objectStore('products').get(id);
              get.onsuccess = () => finish(get.result ?? null);
              get.onerror = () => finish(null);
            } catch {
              finish(null);
            }
          };
        }),
      productId,
    )
    .catch(() => null);
  const guard = sleep(15_000).then(() => IDB_TIMEOUT);
  const result = await Promise.race([read, guard]);
  if (result === IDB_TIMEOUT) {
    throw new ScenarioError(
      'IndexedDB product read timed out',
      'a stored row',
      'no answer within 15s',
    );
  }
  return result;
}

/**
 * Polls the stored product until the predicate holds. A lifecycle action awaits
 * its write before it reports success, but the round trip through the simulated
 * API is slower than a fixed sleep, so a scenario must not read too early and
 * call that a product bug.
 */
async function waitForStored(page, productId, predicate, tries = 12) {
  let stored = null;
  for (let i = 0; i < tries; i += 1) {
    stored = await readStoredProduct(page, productId);
    if (predicate(stored)) return stored;
    await sleep(500);
  }
  return stored;
}

/**
 * Last admin writes recorded against a product, straight from the disposable
 * IndexedDB. A lifecycle action that reports success without leaving an audit
 * row never reached the API, which is a different bug from a write that landed
 * and was then reverted, so scenarios print this as evidence.
 */
async function readAuditTrail(page, productId, limit = 5) {
  return page
    .evaluate(
      ({ id, max }) =>
        new Promise((resolve) => {
          let handle = null;
          let settled = false;
          const finish = (value) => {
            if (settled) return;
            settled = true;
            try {
              handle?.close();
            } catch {
              /* already closed */
            }
            resolve(value);
          };
          const open = indexedDB.open('lumex_db');
          open.onerror = () => finish('open-error');
          open.onblocked = () => finish('open-blocked');
          open.onsuccess = () => {
            handle = open.result;
            const stores = [...handle.objectStoreNames];
            if (!stores.includes('auditLogs')) return finish({ stores });
            try {
              const tx = handle.transaction('auditLogs', 'readonly');
              const rows = [];
              const scan = tx.objectStore('auditLogs').openCursor();
              let scanned = 0;
              const deadline = setTimeout(
                () => finish({ capped: true, scanned, matched: rows.length }),
                4_000,
              );
              scan.onsuccess = () => {
                const cursor = scan.result;
                if (cursor && scanned < 20_000) {
                  scanned += 1;
                  const row = cursor.value;
                  if (row?.entityId === id) {
                    rows.push({
                      action: row.action,
                      at: row.createdAt,
                      before: row.before?.price,
                      after: row.after?.price,
                    });
                  }
                  cursor.continue();
                  return;
                }
                clearTimeout(deadline);
                finish(
                  rows
                    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
                    .slice(0, max),
                );
              };
              scan.onerror = () => finish('cursor-error');
            } catch {
              finish('transaction-error');
            }
          };
        }),
      { id: productId, max: limit },
    )
    .catch(() => 'unreadable');
}

/** Sonner toasts currently on screen, tagged with their kind (success/error). */
async function recentToasts(page) {
  const texts = await page
    .locator('[data-sonner-toast]')
    .evaluateAll((nodes) =>
      nodes.map(
        (node) =>
          `${node.getAttribute('data-type') ?? '?'}:${String(node.textContent ?? '')
            .replace(/\s+/g, ' ')
            .trim()}`,
      ),
    );
  return texts.filter((s) => s.length > 2).join(' ; ') || 'none';
}

/**
 * Catches the toast a control raises. Sonner removes it after a few seconds, so
 * a scenario that reads the screen later has to look for it now, otherwise an
 * error toast and "no feedback at all" are indistinguishable.
 */
async function waitForToast(page, ms = 4_000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const text = await safe('toast', () => recentToasts(page), 2_000);
    if (text !== 'none') return text;
    await sleep(200);
  }
  return 'none';
}

/** Compact snapshot of the promotion list state, used as failure evidence. */
async function describePromotionsPage(page) {
  const dialog = await page.locator('[data-slot="dialog-content"]').count();
  const rows = (await page.locator('tbody tr').allInnerTexts()).map((text) =>
    text.replace(/\s+/g, ' ').trim().slice(0, 60),
  );
  const alerts = await page.locator('[role="alert"]').allTextContents();
  const empty = await page.locator('svg.lucide-inbox').count();
  return (
    `url=${page.url().replace(BASE, '')} dialog=${dialog} emptyState=${empty} ` +
    `rowCount=${rows.length} alerts=${alerts.join(';') || 'none'} ` +
    `rows=[${rows.slice(0, 3).join(' || ') || 'none'}${rows.length > 3 ? ' ...' : ''}]`
  );
}

async function promotionsRow(page, campaign) {
  const find = () => page.locator('tbody tr').filter({ hasText: campaign }).first();
  const row = find();
  try {
    // openPromotions already waited for the table to settle, so a row that is
    // not here within a few seconds is on another page rather than still loading.
    await row.waitFor({ state: 'visible', timeout: 5_000 });
    return row;
  } catch {
    /* fall through to the name filter below */
  }
  // The list is paginated, so a campaign created in an earlier scenario can sit
  // on a later page. Use the page's own search control instead of scrolling.
  const url = new URL(page.url());
  url.searchParams.set('q', campaign);
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('table, svg.lucide-inbox', { state: 'visible', timeout: 20_000 });
  const filtered = find();
  try {
    await filtered.waitFor({ state: 'visible', timeout: 20_000 });
    return filtered;
  } catch {
    throw new ScenarioError(
      `promotion row for '${campaign}' is not listed`,
      'a visible row',
      await describePromotionsPage(page),
    );
  }
}

async function clickRowAction(row, icon) {
  const inlineButton = row.locator(`button:has(svg.lucide-${icon})`).first();
  if ((await inlineButton.count()) > 0 && (await inlineButton.isVisible().catch(() => false))) {
    await inlineButton.scrollIntoViewIfNeeded();
    await inlineButton.click();
    return;
  }

  const page = row.page();
  const trigger = row.locator('button:has(svg.lucide-ellipsis, svg.lucide-more-horizontal)').first();
  try {
    await trigger.waitFor({ state: 'visible', timeout: 5_000 });
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    const menuItem = page.locator(`[role="menuitem"]:has(svg.lucide-${icon})`).first();
    await menuItem.waitFor({ state: 'visible', timeout: 5_000 });
    await menuItem.click();
  } catch {
    const icons = await row
      .locator('button svg')
      .evaluateAll((nodes) =>
        nodes.map((node) =>
          String(node.getAttribute('class') ?? '')
            .split(' ')
            .filter((c) => c.startsWith('lucide-'))
            .join('+'),
        ),
      );
    throw new ScenarioError(
      `row action '${icon}' is not offered`,
      `a visible ${icon} button or menuitem`,
      `icons=[${icons.filter(Boolean).join(',')}] text=${(await row.innerText())
        .replace(/\s+/g, ' ')
        .slice(0, 140)}`,
    );
  }
}

/**
 * The live preview table is the only table in the campaign dialog, so a row in it
 * proves the editor has resolved its product pool. Saving before that makes the
 * editor report "select at least one product" for a perfectly valid selection,
 * because validation filters the (still empty) pool rather than the ids.
 */
async function waitForEditorPreview(page, label, sku = '') {
  const selector = sku
    ? `[data-slot="dialog-content"] div.max-h-64 tbody tr:has-text("${sku}")`
    : '[data-slot="dialog-content"] div.max-h-64 tbody tr';
  try {
    await page.waitForSelector(selector, { state: 'visible', timeout: 25_000 });
  } catch {
    throw new ScenarioError(
      sku
        ? `${label}: product '${sku}' never reached the editor preview`
        : `${label}: the editor previewed no product`,
      sku ? `a preview row for ${sku}` : 'a preview row',
      'none within 25s',
    );
  }
}

async function openEditorFor(page, campaign) {
  const row = await promotionsRow(page, campaign);
  await clickRowAction(row, 'pencil');
  await page.waitForSelector('#promotion-value', { state: 'visible', timeout: 15_000 });
  await waitForEditorPreview(page, `editor for '${campaign}'`);
}

async function footerButton(index) {
  const button = ctx.admin.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').nth(index);
  await button.scrollIntoViewIfNeeded();
  return button;
}

/** Waits for the promotion editor to close; reports the in-dialog error if not. */
async function expectEditorClosed(page, label = 'promotion editor') {
  try {
    await page.waitForSelector('[data-slot="dialog-content"] #promotion-value', {
      state: 'hidden',
      timeout: 12_000,
    });
  } catch {
    const alert = await page
      .locator('[data-slot="dialog-content"] [role="alert"]')
      .first()
      .textContent()
      .catch(() => null);
    const body = await page
      .locator('[data-slot="dialog-content"]')
      .first()
      .innerText()
      .catch(() => '');
    throw new ScenarioError(
      `${label}: the save did not complete`,
      'dialog closes',
      `alert=${alert ?? 'none'} | ${body.replace(/\s+/g, ' ').slice(-260)}`,
    );
  }
}

/** Opens /admin/promotions with the given query and waits for the list to settle. */
async function openPromotions(query = '') {
  const page = ctx.admin;
  await page.goto(`${BASE}/admin/promotions${query}`, { waitUntil: 'domcontentloaded' });
  // DataTable renders either a <table> or the inbox empty state once loaded.
  await page.waitForSelector('table, svg.lucide-inbox', { state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(300);
}

/** local-input value ('YYYY-MM-DDTHH:mm') `minutes` from now, page timezone. */
async function localInputValue(page, minutes) {
  return page.evaluate((delta) => {
    const d = new Date(Date.now() + delta * 60_000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours(),
    )}:${pad(d.getMinutes())}`;
  }, minutes);
}

/* -------------------------------------------------------------------- setup */

/** Reveals every collapsed <details> block so its inputs become fillable. */
async function openAllDetails(page) {
  await page.$$eval('details', (nodes) => {
    for (const node of nodes) node.open = true;
  });
}

/** Reads the form fields once, for failure evidence. */
async function waitForProductFormProbe(page) {
  return page
    .evaluate(() => {
      const read = (sel) => {
        const el = document.querySelector(sel);
        return el ? (el.value ?? '') : 'missing';
      };
      return `sku='${read('#product-sku')}' price='${read(
        '#product-original-price',
      )}' category='${read('#product-category')}'`;
    })
    .catch(() => 'unreadable');
}

/**
 * Proves the run is disposable: wipes any browser storage the demo API could
 * have kept from an earlier run so every scenario starts from a fresh seed.
 */
async function resetDisposableState(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        try {
          for (const key of Object.keys(localStorage)) localStorage.removeItem(key);
          sessionStorage.clear();
        } catch {
          /* ignore */
        }
        const kill = (name) =>
          new Promise((done) => {
            const req = indexedDB.deleteDatabase(name);
            req.onsuccess = req.onerror = req.onblocked = () => done();
          });
        const known =
          typeof indexedDB.databases === 'function'
            ? indexedDB.databases().then((list) => list.map((d) => d.name))
            : Promise.resolve([]);
        known
          .then((names) => Promise.all([...new Set([...names, 'lumex_db'])].filter(Boolean).map(kill)))
          .then(() => resolve('wiped'))
          .catch(() => resolve('wipe failed'));
      }),
  );
}

/**
 * Waits until react-hook-form has reset with the stored product (and the
 * category options exist), then expands every collapsed section. Editing the
 * form before this lands silently loses the typed value.
 */
async function waitForProductForm(page, { requireCategory = true } = {}) {
  const fieldValues = () =>
    page.evaluate(() => {
      const read = (sel) => {
        const el = document.querySelector(sel);
        return el ? (el.value ?? '') : 'missing';
      };
      return `sku='${read('#product-sku')}' originalPrice='${read(
        '#product-original-price',
      )}' category='${read('#product-category')}' url=${location.pathname}`;
    });
  try {
    await page.waitForSelector('#product-original-price', { timeout: 25_000 });
    await page.waitForFunction(
      (needCategory) => {
        const sku = document.querySelector('#product-sku');
        const price = document.querySelector('#product-original-price');
        const category = document.querySelector('#product-category');
        if (!sku?.value || !price?.value || Number(price.value) <= 0) return false;
        return needCategory ? Boolean(category?.value) : true;
      },
      requireCategory,
      { timeout: 25_000 },
    );
  } catch {
    return { ok: false, observed: await fieldValues() };
  }
  await openAllDetails(page);
  return { ok: true, observed: await fieldValues() };
}

/**
 * Picks a disposable retail product through the real admin editor and pins its
 * base price to 100 000 AMD with no campaign attached.
 */
async function setupProduct() {
  const admin = ctx.admin;
  await admin.goto(`${BASE}/admin/products`, { waitUntil: 'domcontentloaded' });
  await admin.waitForSelector('tbody tr', { timeout: 30_000 });

  const rowCount = await admin.locator('tbody tr').count();
  for (let i = 0; i < Math.min(rowCount, 24); i += 1) {
    await admin.goto(`${BASE}/admin/products`, { waitUntil: 'domcontentloaded' });
    await admin.waitForSelector('tbody tr', { timeout: 30_000 });
    // The row's own edit link is the only action guaranteed to be inside the
    // viewport; the icon column sits behind the horizontal scroll edge.
    const href = await admin
      .locator('tbody tr')
      .nth(i)
      .locator('a[href*="/edit"]')
      .first()
      .getAttribute('href');
    if (!href) continue;
    await admin.goto(`${BASE}${href}`, { waitUntil: 'domcontentloaded' });
    if (!(await waitForProductForm(admin, { requireCategory: false })).ok) {
      const probe = await waitForProductFormProbe(admin);
      console.log(`[setup] skip ${href}: product form did not hydrate (${probe})`);
      continue;
    }

    const id = decodeURIComponent(href.match(/\/admin\/products\/([^/]+)\/edit/)?.[1] ?? '');
    const slug = await admin.inputValue('#product-slug');
    const sku = await admin.inputValue('#product-sku');
    // The category select is filled by an async query, so its value is a racing
    // signal; the stored row is the authority for the fixture's category.
    const storedRow = await readStoredProduct(ctx.admin, id);
    const categoryId = storedRow?.categoryId ?? '';

    await admin.fill('#product-original-price', String(BASE_PRICE));
    await admin.fill('#product-barcode', 'QA-PROMO-BASE');
    await admin.locator('button[form="product-form"]').click();
    await admin.waitForURL((url) => url.pathname === '/admin/products', { timeout: 25_000 });

    // Drop any campaign already attached to this product.
    await openPromotions(`?product=${encodeURIComponent(id)}`);
    let guard = 0;
    while (guard < 6) {
      guard += 1;
      const rows = admin.locator('tbody tr');
      if ((await rows.count()) === 0) break;
      const firstRow = rows.first();
      const hasInlineTrash = (await firstRow.locator('button:has(svg.lucide-trash-2)').count()) > 0;
      if (hasInlineTrash) {
        await firstRow.locator('button:has(svg.lucide-trash-2)').first().click();
      } else {
        const trigger = firstRow.locator('button:has(svg.lucide-ellipsis, svg.lucide-more-horizontal)').first();
        if ((await trigger.count()) === 0) break;
        await trigger.click();
        const delItem = admin.locator('[role="menuitem"]:has(svg.lucide-trash-2)').first();
        if ((await delItem.count()) === 0) {
          await admin.keyboard.press('Escape');
          break;
        }
        await delItem.click();
      }
      await admin.waitForSelector('[data-slot="dialog-content"] [data-slot="dialog-footer"] button', { timeout: 10_000 });
      await admin.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').last().click();
      await admin.waitForTimeout(1200);
      await openPromotions(`?product=${encodeURIComponent(id)}`);
    }

    let pricing;
    try {
      pricing = await storefront(ctx.store, slug);
    } catch (err) {
      console.log(`[setup] candidate ${sku} (slug=${slug}) unreadable: ${String(err).split('\n')[0]}`);
      continue;
    }
    console.log(
      `[setup] candidate ${sku} (slug=${slug}, category=${categoryId}) -> ` +
        `price=${pricing.price} original=${pricing.original} percent=${pricing.percent}`,
    );
    if (pricing.price === BASE_PRICE && pricing.percent === 0 && categoryId) {
      // Later scenarios add the item to the cart and check it out, so the
      // fixture must be a product the storefront actually lets you buy.
      const buyable = await ctx.store
        .locator('main [data-testid="product-add-to-cart"]:not([disabled])')
        .first()
        .isVisible()
        .catch(() => false);
      if (!buyable) {
        console.log(`[setup] skip ${sku}: base price is right but it is not purchasable`);
        continue;
      }
      return { id, slug, sku, categoryId };
    }
  }
  throw new ScenarioError(
    'could not find a disposable retail product at the base price',
    BASE_PRICE,
    'see storefront readings above',
  );
}

/* ---------------------------------------------------------------- scenarios */

const scenarios = [];
const scenario = (id, title, fn) => scenarios.push({ id, title, fn });

scenario('01', 'draft product promotion keeps the public base price', async (p) => {
  await openPromotions(`?product=${encodeURIComponent(p.id)}&new=1`);
  await p_admin().waitForSelector('#promotion-value', { timeout: 20_000 });
  await p_admin().selectOption('#promotion-type', 'percent');
  await p_admin().fill('#promotion-value', String(PROMO_PRODUCT));
  await p_admin().fill('#promotion-name-hy', 'QA-PROD-20');
  await p_admin().fill('#promotion-name-ru', 'QA-PROD-20');
  // Footer: [cancel, save draft, save active]
  await (await footerButton(1)).click();
  await expectEditorClosed(p_admin(), 'draft save');
  await p_admin().waitForTimeout(800);

  const evidence = [];
  const storedDraft = await readStoredProduct(ctx.store, p.id);
  evidence.push(
    assertEq(storedDraft?.discount?.name?.hy, 'QA-PROD-20', 'campaign stored with its name'),
  );
  await openPromotions('?tab=drafts');
  const row = await promotionsRow(p_admin(), 'QA-PROD-20');
  const rowText = (await row.innerText()).replace(/\u00A0/g, ' ');
  evidence.push(
    assert(
      rowText.includes(`-${PROMO_PRODUCT}%`),
      'draft row shows the drafted value',
      `-${PROMO_PRODUCT}%`,
      rowText.split('\n')[0],
    ),
  );

  const pricing = await storefront(ctx.store, p.slug);
  evidence.push(assertEq(pricing.price, BASE_PRICE, 'draft storefront price'));
  evidence.push(assertEq(pricing.percent, 0, 'draft discount percent'));
  evidence.push(
    assert(
      pricing.original === undefined,
      'no struck-through base price for a draft',
      'undefined',
      String(pricing.original),
    ),
  );
  return evidence.join(' | ');
});

scenario('02', 'activation shows discounted price and badge', async (p) => {
  const evidence = [];
  await openPromotions('?tab=drafts');
  await openEditorFor(p_admin(), 'QA-PROD-20');
  const switchState = await setPromotionActive(p_admin(), true);
  evidence.push(assertEq(switchState, 'false->true', 'active switch flipped on'));
  await (await footerButton(2)).click(); // save with the switch on
  await expectEditorClosed(p_admin(), 'activation save');
  await p_admin().waitForTimeout(1000);
  await openPromotions('?tab=active');
  const row = await promotionsRow(p_admin(), 'QA-PROD-20');
  evidence.push(assert((await row.count()) > 0, 'campaign listed on the active tab', 'visible', 'visible'));

  const pricing = await storefront(ctx.store, p.slug);
  evidence.push(assertEq(pricing.price, 80_000, 'active storefront price'));
  evidence.push(assertEq(pricing.percent, PROMO_PRODUCT, 'active discount percent'));
  evidence.push(assertEq(pricing.original, BASE_PRICE, 'struck base price'));
  const badges = await discountBadges(ctx.store);
  evidence.push(
    assert(
      badges.filter((b) => b === `-${PROMO_PRODUCT}%`).length >= 1,
      'badge rendered on the product',
      `-${PROMO_PRODUCT}%`,
      badges.join(',') || 'none',
    ),
  );
  evidence.push(
    assert(
      (await priceBlockBadges(ctx.store)).includes(`-${PROMO_PRODUCT}%`),
      'badge sits in the buy box next to the price',
      `-${PROMO_PRODUCT}% in the price block`,
      (await priceBlockBadges(ctx.store)).join(',') || 'none',
    ),
  );
  return evidence.join(' | ');
});

scenario('03', 'product-editor save keeps campaign id, status, dates and value', async (p) => {
  const evidence = [];
  // Edit the promotion value through the central editor.
  await openPromotions('?tab=active');
  await openEditorFor(p_admin(), 'QA-PROD-20');
  await p_admin().fill('#promotion-value', '25');
  await (await footerButton(2)).click();
  await expectEditorClosed(p_admin(), 'value edit save');
  await p_admin().waitForTimeout(800);

  const before = await readStoredProduct(ctx.store, p.id);
  const beforeDiscount = before?.discount ?? null;
  evidence.push(
    assert(
      beforeDiscount && beforeDiscount.campaignId && beforeDiscount.name?.hy === 'QA-PROD-20',
      'campaign stored with id and name',
      'campaignId + name',
      JSON.stringify({ campaignId: beforeDiscount?.campaignId, name: beforeDiscount?.name?.hy }),
    ),
  );
  evidence.push(assertEq(beforeDiscount.value, 25, 'stored discount value'));
  evidence.push(assertEq(Boolean(beforeDiscount.draft), false, 'stored campaign is not a draft'));

  // Save an unrelated field in the product editor (barcode).
  await p_admin().goto(`${BASE}/admin/products/${encodeURIComponent(p.id)}/edit`, {
    waitUntil: 'domcontentloaded',
  });
  await p_admin().waitForSelector('#product-barcode', { state: 'attached', timeout: 20_000 });
  const hydrated = await waitForProductForm(p_admin(), { requireCategory: false });
  if (!hydrated.ok) {
    throw new ScenarioError(
      'product editor did not hydrate before the unrelated-field edit',
      'loaded form with sku and base price',
      hydrated.observed,
    );
  }
  await p_admin().fill('#product-barcode', 'QA-UNRELATED-1');
  await p_admin().locator('button[form="product-form"]').click();
  await p_admin().waitForURL((url) => url.pathname === '/admin/products', { timeout: 25_000 });
  await p_admin().waitForTimeout(800);

  const after = await readStoredProduct(ctx.store, p.id);
  const afterDiscount = after?.discount ?? null;
  evidence.push(
    assertEq(afterDiscount?.campaignId, beforeDiscount?.campaignId, 'campaignId survives'),
  );
  evidence.push(assertEq(afterDiscount?.name?.hy, 'QA-PROD-20', 'campaign name survives'));
  evidence.push(assertEq(afterDiscount?.value, 25, 'discount value survives'));
  evidence.push(
    assertEq(Boolean(afterDiscount?.draft), Boolean(beforeDiscount?.draft), 'status survives'),
  );
  evidence.push(
    assertEq(afterDiscount?.startsAt, beforeDiscount?.startsAt, 'startsAt survives'),
  );
  evidence.push(assertEq(afterDiscount?.endsAt, beforeDiscount?.endsAt, 'endsAt survives'));
  evidence.push(assertEq(after?.barcode, 'QA-UNRELATED-1', 'unrelated field written'));

  const pricing = await storefront(ctx.store, p.slug);
  evidence.push(assertEq(pricing.price, 75_000, 'storefront price after unrelated save'));
  return evidence.filter(Boolean).join(' | ');
});

/**
 * Records every products-store write the page performs, from inside the page.
 * IndexedDB has no network log, so this is the only way to tell a control that
 * never sent a write from one whose write landed and was later reverted.
 */
const WRITE_TRACE_SCRIPT = () => {
  const host = window;
  host.__qaWrites = [];
  const push = (entry) => {
    if (host.__qaWrites.length < 300) host.__qaWrites.push(entry);
  };
  const startTx = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function patchedTx(names, mode) {
    try {
      if (mode === 'readwrite') push({ at: Date.now(), tx: [].concat(names).join('+') });
    } catch {
      /* never break the app over a probe */
    }
    return startTx.call(this, names, mode);
  };
  for (const method of ['put', 'add']) {
    const original = IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method] = function patched(value, key) {
      try {
        if (this.name === 'products' && value && typeof value === 'object') {
          push({
            at: Date.now(),
            key: String(value.id ?? key ?? ''),
            price: value.price,
            originalPrice: value.originalPrice,
            active: value.discount ? Boolean(value.discount.active) : null,
            draft: value.discount ? Boolean(value.discount.draft) : null,
            value: value.discount?.value,
            campaignId: value.discount?.campaignId,
          });
        } else {
          push({ at: Date.now(), store: this.name, method });
        }
      } catch {
        /* never break the app over a probe */
      }
      return original.call(this, value, key);
    };
  }
};

/** Forget everything the trace recorded (call right before the action). */
async function clearWriteTrace(page) {
  await page.evaluate(() => {
    window.__qaWrites = [];
  });
}

/** Writes recorded by the current document (reset on navigation). */
async function productWrites(page) {
  return safe('writes', () => page.evaluate(() => window.__qaWrites ?? []), 5_000);
}

/**
 * Applies a row lifecycle action and waits until it is visible in storage.
 * A list rendered from a cached product snapshot can carry an old version, and
 * the API then refuses the write through its optimistic lock while the page
 * reports the rejection. Reloading the list is what an administrator would do,
 * so the helper retries once and returns every attempt's feedback toast.
 */
async function runRowAction(campaign, icon, landed, tab = '') {
  const attempts = [];
  let stored = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await openPromotions(tab);
    const row = await promotionsRow(ctx.admin, campaign);
    const label = await row
      .locator('button:has(svg.lucide-' + icon + ')')
      .first()
      .getAttribute('aria-label')
      .catch(() => null);
    await clearWriteTrace(ctx.admin);
    const clickedAt = Date.now();
    await clickRowAction(row, icon);
    const feedback = await waitForToast(ctx.admin, 12_000);
    const writes = await productWrites(ctx.admin);
    attempts.push(
      `attempt ${attempt} [${label ?? icon}] feedback: ${feedback} writes: ${JSON.stringify(
        Array.isArray(writes) ? writes.slice(-12) : writes,
      )}`,
    );
    stored = await waitForStored(ctx.store, ctx.product.id, landed);
    if (landed(stored)) break;
    // The toast is the app's own "the write is committed" signal, so a write that
    // shows up only after the polling window is a different bug from one that
    // never happens. Record both, plus the audit trail.
    const late = await productWrites(ctx.admin);
    attempts.push(
      `attempt ${attempt} late writes (+${((Date.now() - clickedAt) / 1000).toFixed(1)}s): ${JSON.stringify(
        Array.isArray(late) ? late.slice(-12) : late,
      )}`,
    );
    const audit = await safe('audit', () => readAuditTrail(ctx.admin, ctx.product.id), 8_000);
    attempts.push(`attempt ${attempt} audit: ${JSON.stringify(audit)}`);
  }
  return { stored, feedback: attempts.join(' ; ') };
}

scenario('04', 'pause restores the public base price', async () => {
  const evidence = [];
  step('04 start');
  const { stored, feedback } = await runRowAction(
    'QA-PROD-20',
    'pause',
    (row2) => row2?.discount?.active === false,
    '?tab=active',
  );
  step(`04 stored active=${stored?.discount?.active}`);
  const pricing = await storefront(ctx.store, ctx.product.slug);
  step(`04 storefront price=${pricing.price}`);
  if (pricing.price !== BASE_PRICE) {
    const audit = await safe('audit', () => readAuditTrail(ctx.admin, ctx.product.id));
    step('04 audit read');
    const listed = await safe('list', () => describePromotionsPage(ctx.admin));
    step('04 list described');
    throw new ScenarioError(
      'pause did not reach the storefront',
      BASE_PRICE,
      `${feedback} stored=${JSON.stringify({
        active: stored?.discount?.active,
        draft: stored?.discount?.draft,
        value: stored?.discount?.value,
        endsAt: stored?.discount?.endsAt,
        price: stored?.price,
        originalPrice: stored?.originalPrice,
      })} audit=${JSON.stringify(audit)} listed=${listed}`,
    );
  }
  evidence.push(assertEq(pricing.price, BASE_PRICE, 'paused storefront price'));
  evidence.push(assertEq(pricing.percent, 0, 'paused discount percent'));
  evidence.push(`pause feedback: ${feedback}`);
  const badges = await priceBlockBadges(ctx.store);
  evidence.push(
    assert(
      badges.length === 0,
      'no discount badge in the buy box while paused',
      '0 badges',
      `${badges.length}: ${badges.join(',')}`,
    ),
  );
  return evidence.join(' | ');
});

scenario('05', 'resume brings the discount back exactly once', async () => {
  const evidence = [];
  const { stored, feedback } = await runRowAction(
    'QA-PROD-20',
    'play',
    (row2) => row2?.discount?.active === true,
    '?tab=active',
  );

  const pricing = await storefront(ctx.store, ctx.product.slug);
  if (pricing.price !== 75_000) {
    throw new ScenarioError(
      'resume did not reach the storefront',
      75_000,
      `stored=${JSON.stringify({
        active: stored?.discount?.active,
        draft: stored?.discount?.draft,
        value: stored?.discount?.value,
        startsAt: stored?.discount?.startsAt,
        endsAt: stored?.discount?.endsAt,
      })} ${feedback} listed=${await describePromotionsPage(ctx.admin)}`,
    );
  }
  evidence.push(assertEq(pricing.price, 75_000, 'resumed storefront price'));
  evidence.push(assertEq(pricing.percent, 25, 'resumed discount percent'));
  const badges = await priceBlockBadges(ctx.store);
  evidence.push(
    assertEq(
      badges.filter((b) => b === '-25%').length,
      1,
      'exactly one -25% badge in the buy box',
    ),
  );
  return evidence.join(' | ');
});

scenario('06', 'expiry while the page stays open, then on focus return', async () => {
  const evidence = [];
  // Move the campaign's end to the next minute so the clock really crosses it.
  const endLocal = await localInputValue(ctx.store, 1);
  await openPromotions('?tab=active');
  await openEditorFor(p_admin(), 'QA-PROD-20');
  await openAdvanced(p_admin());
  await p_admin().fill('#promotion-end', endLocal);
  await (await footerButton(2)).click();
  await expectEditorClosed(p_admin(), 'expiry save');
  await p_admin().waitForTimeout(600);

  const stored = await readStoredProduct(ctx.store, ctx.product.id);
  const expiryMs = Date.parse(stored?.discount?.endsAt ?? '');
  evidence.push(
    assert(
      Number.isFinite(expiryMs) && expiryMs > Date.now() - 60_000 && expiryMs <= Date.now() + 90_000,
      'campaign window now ends within the next minute',
      '<= now + 90s',
      stored?.discount?.endsAt ?? 'missing',
    ),
  );

  // Keep the storefront page open across the real expiry (no reload, no click).
  await storefront(ctx.store, ctx.product.slug);
  const beforeExpiry = await detailPrice(ctx.store);
  if (beforeExpiry.price !== 75_000) {
    throw new ScenarioError(
      'the campaign has to be live before the clock crosses its end',
      '75000 before expiry',
      `${beforeExpiry.price} (-${beforeExpiry.percent}%)`,
    );
  }
  await ctx.store.waitForTimeout(Math.max(2_000, expiryMs - Date.now() + 5_000));
  const afterExpiry = await detailPrice(ctx.store);
  evidence.push(
    `open tab: price before expiry=${beforeExpiry.price} (-${beforeExpiry.percent}%), after expiry=${afterExpiry.price} (-${afterExpiry.percent}%)`,
  );

  // Return focus to the tab: another page takes the foreground first. Headless
  // chromium keeps every page "visible", so the harness also dispatches the
  // window focus event a real tab switch fires (react-query listens for it).
  const other = await ctx.context.newPage();
  await other.goto(`${BASE}/catalog`, { waitUntil: 'domcontentloaded' });
  await other.bringToFront();
  await ctx.store.bringToFront();
  await ctx.store.evaluate(() => window.dispatchEvent(new Event('focus')));
  await other.close();
  await ctx.store.waitForTimeout(2_500);
  const focused = await detailPrice(ctx.store);
  evidence.push(assertEq(focused.price, BASE_PRICE, 'price once the tab regains focus'));
  evidence.push(assertEq(focused.percent, 0, 'badge cleared after focus'));
  ctx.lastExpiryObservation = afterExpiry;
  if (afterExpiry.price !== BASE_PRICE) {
    throw new ScenarioError(
      'open storefront tab did not self-refresh at expiry (focus-driven refresh did work)',
      BASE_PRICE,
      afterExpiry.price,
    );
  }
  return evidence.join(' | ');
});

scenario('07', 'remaining price and badge after expiry with and without a second rule', async () => {
  const evidence = [];
  const soon = await localInputValue(ctx.store, 1);
  const far = await localInputValue(ctx.store, 180);

  // Second eligible rule has to be a category rule: a product carries exactly
  // one product-level campaign, so a new product promo replaces the old one.
  await createProductPromotion(ctx.product, { name: 'QA-P1-25', value: 25, endLocal: soon });
  await createCategoryPromotion(ctx.product, { name: 'QA-CAT-10', value: 10, endLocal: far });

  const duringOverlap = await storefront(ctx.store, ctx.product.slug);
  evidence.push(
    assertEq(duringOverlap.price, 75_000, 'lowest price wins while both rules are live'),
  );

  const stored = await readStoredProduct(ctx.store, ctx.product.id);
  const expiryMs = Date.parse(stored?.discount?.endsAt ?? '');
  await ctx.store.waitForTimeout(Math.max(2_000, expiryMs - Date.now() + 5_000));
  await ctx.store.reload({ waitUntil: 'domcontentloaded' });
  const remaining = await detailPrice(ctx.store);
  evidence.push(assertEq(remaining.price, 90_000, 'remaining price from the second rule'));
  evidence.push(assertEq(remaining.percent, 10, 'remaining badge after expiry'));

  // Remove the second rule: base price returns, no badge.
  await openPromotions('?tab=active');
  const row = await promotionsRow(ctx.admin, 'QA-CAT-10');
  await clickRowAction(row, 'trash-2');
  await ctx.admin.waitForSelector('[data-slot="dialog-content"] [data-slot="dialog-footer"] button', { timeout: 10_000 });
  await ctx.admin.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').last().click();
  await ctx.admin.waitForTimeout(1500);
  const cleared = await storefront(ctx.store, ctx.product.slug);
  evidence.push(assertEq(cleared.price, BASE_PRICE, 'price with no remaining promotion'));
  evidence.push(assertEq(cleared.percent, 0, 'no badge with no remaining promotion'));
  return evidence.filter(Boolean).join(' | ');
});

scenario('08', 'overlap warning names the rule that actually wins', async () => {
  const evidence = [];
  await createProductPromotion(ctx.product, { name: 'QA-PROD-20B', value: PROMO_PRODUCT });
  await createCategoryPromotion(ctx.product, { name: 'QA-CAT-30', value: PROMO_CATEGORY });

  await openPromotions('?tab=active');
  const productRow = await promotionsRow(ctx.admin, 'QA-PROD-20B');
  const conflictIcon = await productRow.locator('svg[class*="alert"]').count();
  if (conflictIcon === 0) {
    const stored = await readStoredProduct(ctx.store, ctx.product.id);
    throw new ScenarioError(
      'no conflict marker on the losing product campaign',
      '>0 conflict badges',
      `row=${(await productRow.innerText()).replace(/\s+/g, ' ').slice(0, 120)} ` +
        `stored=${JSON.stringify({ id: stored?.discount?.campaignId, name: stored?.discount?.name?.hy, value: stored?.discount?.value, active: stored?.discount?.active, endsAt: stored?.discount?.endsAt })} ` +
        `listed=${await describePromotionsPage(ctx.admin)}`,
    );
  }
  evidence.push(assert(conflictIcon > 0, 'conflict badge on the losing product row', '>0', String(conflictIcon)));

  await openEditorFor(ctx.admin, 'QA-PROD-20B');
  const warn = ctx.admin.locator('[data-slot="dialog-content"] li').filter({ hasText: /QA-CAT-30/ });
  await warn.first().waitFor({ state: 'visible', timeout: 15_000 });
  const warnText = (await warn.first().innerText()).replace(/\u00A0/g, ' ');
  evidence.push(
    assert(
      /70[\s]?000/.test(warnText),
      'warning states the winning price of the category rule',
      '70 000',
      warnText.trim(),
    ),
  );
  await ctx.admin.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').first().click();
  await ctx.admin.waitForTimeout(500);
  return evidence.join(' | ');
});

scenario('09', 'storefront shows the winning price; coupon case follows its own rule', async () => {
  const evidence = [];
  const pricing = await storefront(ctx.store, ctx.product.slug);
  evidence.push(assertEq(pricing.price, 70_000, 'lowest-price winner on the storefront'));
  evidence.push(
    assert(
      pricing.price !== SEQUENTIAL_WRONG,
      'discounts are never applied sequentially',
      `not ${SEQUENTIAL_WRONG}`,
      String(pricing.price),
    ),
  );
  evidence.push(assertEq(pricing.percent, PROMO_CATEGORY, 'badge follows the winning rule'));

  // Coupon case, on its own documented terms: the coupon is taken off the
  // POST-promotion subtotal, so 5% of 70 000 is 3 500, never 5% of the base.
  await createCoupon('QA-COUPON-5', 5);
  await clearCart(ctx.store);
  await storefront(ctx.store, ctx.product.slug);
  await addToCartFromPdp(ctx.store);
  await ctx.store.goto(`${BASE}/cart`, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForSelector('#cart-coupon', { state: 'attached', timeout: 20_000 });
  await ctx.store.locator('details:has(#cart-coupon)').evaluate((el) => {
    el.open = true;
  });
  await ctx.store.fill('#cart-coupon', 'QA-COUPON-5');
  await ctx.store.locator('form:has(#cart-coupon) button[type="submit"]').click();
  await ctx.store.waitForTimeout(1_500);
  const couponSubtotal = await summaryAmount(ctx.store, LBL.subtotal);
  const couponDiscount = await summaryAmount(ctx.store, LBL.discount);
  const couponTotal = await summaryAmount(ctx.store, LBL.total);
  evidence.push(assertEq(couponSubtotal, 70_000, 'coupon subtotal is the promoted price'));
  evidence.push(assertEq(couponDiscount, 3_500, 'coupon 5% is taken off the promoted subtotal'));
  evidence.push(assertEq(couponTotal, 66_500, 'coupon total'));
  evidence.push(
    assert(
      couponDiscount !== 5_000,
      'the coupon never applies to the 100 000 base',
      'not 5000',
      String(couponDiscount),
    ),
  );
  await clearCart(ctx.store);
  return evidence.join(' | ');
});

scenario('10', 'daily offer follows the campaign: price, deadline, expiry, fallback', async () => {
  const p = ctx.product;
  const evidence = [];
  const other = await pickPublicOtherProduct(p.id);

  // Manual product is a different item, the fallback is the QA product.
  await openContentEditor('daily-offer');
  await ctx.admin.waitForSelector('#offer-mode', { state: 'visible', timeout: 15_000 });
  await ctx.admin.selectOption('#offer-mode', 'manual');
  await ctx.admin.waitForSelector('#offer-product-search', { state: 'visible', timeout: 15_000 });
  await setPickerProduct(ctx.admin, 'offer-product', other.sku);
  await setPickerProduct(ctx.admin, 'offer-fallback-product', p.sku);
  await ctx.admin.locator('#offer-countdown').check();
  await ctx.admin.fill('#offer-end', await localInputValue(ctx.admin, 30));
  await saveAndPublishContent(ctx.admin);

  let card = await readOfferCard(ctx.store);
  evidence.push(
    assert(
      card.present,
      'offer card rendered on the home page',
      'visible',
      card.present ? 'visible' : `absent; ${await homeOfferDiag(ctx.store)}`,
    ),
  );
  evidence.push(
    assertEq(card.href, `/product/${other.slug}`, 'manual product wins over the fallback'),
  );
  evidence.push(
    assert(
      /^\d{2,}:\d{2}:\d{2}$/.test(card.countdown ?? ''),
      'countdown prints a live deadline as HH:MM:SS',
      'HH:MM:SS',
      String(card.countdown),
    ),
  );
  const cdBefore = await ctx.store
    .locator(`${OFFER_CARD} span.font-mono`)
    .first()
    .innerText();
  await ctx.store.waitForTimeout(2_200);
  const cdAfter = await ctx.store.locator(`${OFFER_CARD} span.font-mono`).first().innerText();
  evidence.push(
    assert(
      countdownToSeconds(cdAfter) < countdownToSeconds(cdBefore),
      'countdown ticks down on the open page',
      'decreasing',
      `${cdBefore} -> ${cdAfter}`,
    ),
  );

  // Fallback: drop the manual pick, the linked product takes over.
  await openContentEditor('daily-offer');
  await clearPickerProduct(ctx.admin, 'offer-product');
  await saveAndPublishContent(ctx.admin);
  card = await readOfferCard(ctx.store);
  evidence.push(
    assertEq(card.href, `/product/${p.slug}`, 'fallback product takes over when manual is cleared'),
  );
  evidence.push(assertEq(card.price, 70_000, 'offer price comes from the pricing engine'));
  evidence.push(assertEq(card.original, BASE_PRICE, 'offer card strikes the base price'));
  evidence.push(
    assert(
      card.badges.includes(`-${PROMO_CATEGORY}%`),
      'offer badge is the winning campaign percentage',
      `-${PROMO_CATEGORY}%`,
      card.badges.join(',') || 'none',
    ),
  );

  // Countdown hidden: the price and the badge must stay untouched.
  await openContentEditor('daily-offer');
  await ctx.admin.locator('#offer-countdown').uncheck();
  await saveAndPublishContent(ctx.admin);
  card = await readOfferCard(ctx.store);
  evidence.push(
    assertEq(card.countdown, null, 'no countdown printed when it is switched off'),
  );
  evidence.push(assertEq(card.price, 70_000, 'price unchanged with the countdown hidden'));

  // The offer window expiring is not the campaign expiring.
  await openContentEditor('daily-offer');
  await ctx.admin.fill('#offer-end', await localInputValue(ctx.admin, -5));
  await saveAndPublishContent(ctx.admin);
  await ctx.store.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForTimeout(1_500);
  evidence.push(
    assertEq(
      await ctx.store.locator(OFFER_CARD).count(),
      0,
      'an expired offer window removes the card',
    ),
  );
  const pdpDuringOfferExpiry = await storefront(ctx.store, p.slug);
  evidence.push(
    assertEq(pdpDuringOfferExpiry.price, 70_000, 'the campaign outlives the offer window'),
  );

  // Clearing the schedule brings the card back.
  await openContentEditor('daily-offer');
  await ctx.admin.locator('section:has(#offer-end) button').first().click();
  await saveAndPublishContent(ctx.admin);
  card = await readOfferCard(ctx.store);
  evidence.push(assert(card.present, 'clearing the schedule restores the card', 'visible', 'absent'));
  evidence.push(assertEq(card.price, 70_000, 'price after the schedule is cleared'));
  return evidence.filter(Boolean).join(' | ');
});

scenario('11', 'banner badge is live; the editor warns about hand-authored copy', async () => {
  const p = ctx.product;
  const evidence = [];
  // Only the 30% category rule is left, so the live badge has to read -30%.
  evidence.push(`pre-condition QA-PROD-20B: ${await retirePromotion('QA-PROD-20B')}`);

  await openContentEditor('banners');
  await ctx.admin.getByRole('button', { name: LBL.addRow, exact: true }).first().click();
  await ctx.admin.waitForSelector('#bn-title-0-hy', { state: 'visible', timeout: 15_000 });
  await ctx.admin.fill('#bn-title-0-hy', 'QA BANNER 25%');
  await ctx.admin.fill('#bn-link-0', `/product/${p.slug}`);
  await ctx.admin.waitForTimeout(500);
  const warning = ctx.admin.locator('p[role="status"]').first();
  await warning.waitFor({ state: 'visible', timeout: 10_000 });
  evidence.push(
    assertEq(
      flat(await warning.innerText()),
      flat(LBL.promoCopyHint),
      'editor warns about a hand-written percentage with no linked campaign',
    ),
  );

  await setPickerProduct(ctx.admin, 'bn-promo-0', p.sku);
  await ctx.admin.waitForTimeout(500);
  evidence.push(
    assertEq(
      flat(await ctx.admin.locator('p[role="status"]').first().innerText()),
      flat(LBL.promoCopyConflict),
      'warning switches once the contradictory copy is linked to the campaign',
    ),
  );
  await saveAndPublishContent(ctx.admin);

  await ctx.store.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForTimeout(1_500);
  const banner = ctx.store.locator('main .min-h-64').first();
  evidence.push(
    assert(
      (await banner.count()) > 0,
      'banner strip rendered on the home page',
      'visible',
      (await banner.count()) > 0 ? 'visible' : `absent; ${await dumpContent(ctx.store, 'banners')}`,
    ),
  );
  await banner.waitFor({ state: 'visible', timeout: 25_000 });
  const badge = banner.locator('span.w-fit').first();
  await badge.waitFor({ state: 'visible', timeout: 20_000 });
  evidence.push(
    assertEq(
      flat(await badge.innerText()),
      `-${PROMO_CATEGORY}%`,
      'banner badge is derived from the winning campaign, not from the copy',
    ),
  );
  const bannerText = flat(await banner.innerText());
  evidence.push(
    assert(
      bannerText.includes('25%'),
      'the stale hand-written figure is still in the banner copy',
      '25% present',
      bannerText.slice(0, 60),
    ),
  );

  // Expire the campaign for real and watch the badge follow it without reload.
  // The end value is taken once the editor is already open, so the remaining
  // window cannot be eaten by the (paginated) list navigation.
  await openPromotions('');
  await openEditorFor(ctx.admin, 'QA-CAT-30');
  await openAdvanced(ctx.admin);
  const soon = await localInputValue(ctx.admin, 2);
  const expiryMs = await ctx.store.evaluate((value) => new Date(value).getTime(), soon);
  await ctx.admin.fill('#promotion-end', soon);
  await (await footerButton(2)).click();
  await expectEditorClosed(ctx.admin, 'category rule expiry');
  await ctx.admin.waitForTimeout(800);

  await ctx.store.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await ctx.store.locator('main .min-h-64 span.w-fit').first().waitFor({
    state: 'visible',
    timeout: 25_000,
  });
  await ctx.store.waitForTimeout(Math.max(2_000, expiryMs - Date.now() + 5_000));
  evidence.push(
    assertEq(
      await ctx.store.locator('main .min-h-64').count(),
      1,
      'banner itself survives on the open page',
    ),
  );
  evidence.push(
    assertEq(
      await ctx.store.locator('main .min-h-64 span.w-fit').count(),
      0,
      'discount badge gone after expiry without a reload',
    ),
  );
  const afterExpiry = await storefront(ctx.store, p.slug);
  evidence.push(assertEq(afterExpiry.price, BASE_PRICE, 'product page back to base price'));
  return evidence.filter(Boolean).join(' | ');
});

scenario('12', 'unit price and line total agree on PDP, drawer and cart page', async () => {
  const p = ctx.product;
  const evidence = [];
  await clearCart(ctx.store);
  evidence.push(`pre-condition QA-CAT-30: ${await retirePromotion('QA-CAT-30')}`);
  await createProductPromotion(p, { name: 'QA-CART-20', value: PROMO_PRODUCT });

  await storefront(ctx.store, p.slug);
  const pdp = await detailPrice(ctx.store);
  evidence.push(assertEq(pdp.price, 80_000, 'product page unit price'));

  const toastAction = await addToCartFromPdp(ctx.store);
  const drawer = await openCartDrawer(ctx.store, toastAction);
  const drawerUnit = Number(
    await drawer.locator('span.text-ink-muted[data-amd]').first().getAttribute('data-amd'),
  );
  const drawerLine = Number(
    await drawer.locator('span.text-price span[data-amd]').first().getAttribute('data-amd'),
  );
  evidence.push(assertEq(drawerUnit, 80_000, 'cart drawer unit price'));
  evidence.push(assertEq(drawerLine, 80_000, 'cart drawer line total at quantity one'));
  await ctx.store.keyboard.press('Escape');
  await ctx.store.waitForTimeout(600);

  await ctx.store.goto(`${BASE}/cart`, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForSelector('main span[data-amd].text-h4', { timeout: 20_000 });
  const cartLine = Number(
    await ctx.store.locator('main span[data-amd].text-h4').first().getAttribute('data-amd'),
  );
  const cartSubtotal = await summaryAmount(ctx.store, LBL.subtotal);
  const cartTotal = await summaryAmount(ctx.store, LBL.total);
  evidence.push(assertEq(cartLine, 80_000, 'cart page line total'));
  evidence.push(assertEq(cartSubtotal, 80_000, 'cart page subtotal'));
  evidence.push(assertEq(cartTotal, 80_000, 'cart page total'));
  const cartAmounts = await ctx.store.locator('main span[data-amd]').evaluateAll((nodes) =>
    nodes.map((node) => Number(node.dataset.amd)),
  );
  evidence.push(
    assert(
      !cartAmounts.includes(SEQUENTIAL_WRONG),
      'no sequential 56 000 anywhere on the cart page',
      `not ${SEQUENTIAL_WRONG}`,
      cartAmounts.join(','),
    ),
  );

  // The unit price is deliberately hidden at qty 1; doubling the quantity has
  // to prove it is a genuine per-unit price and not a copied line total.
  await stepQty(ctx.store, ctx.store.locator('main'), 'up');
  const doubled = await ctx.store.locator('main span[data-amd].text-h4').first().evaluate((el) => {
    let node = el.parentElement;
    while (node && !node.querySelector('p.text-small.text-ink-muted span[data-amd]')) {
      node = node.parentElement;
    }
    const unit = node?.querySelector('p.text-small.text-ink-muted span[data-amd]');
    return { unit: unit ? Number(unit.dataset.amd) : Number.NaN };
  });
  const cartLine2 = Number(
    await ctx.store.locator('main span[data-amd].text-h4').first().getAttribute('data-amd'),
  );
  evidence.push(assertEq(doubled.unit, 80_000, 'unit price unchanged when the quantity doubles'));
  evidence.push(assertEq(cartLine2, 160_000, 'line total follows the quantity'));
  await stepQty(ctx.store, ctx.store.locator('main'), 'down');
  return evidence.filter(Boolean).join(' | ');
});

scenario('13', 'campaign change with a populated cart notifies the customer', async () => {
  const p = ctx.product;
  const evidence = [];
  await ctx.store.goto(`${BASE}/cart`, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForSelector('main span[data-amd].text-h4', { timeout: 20_000 });
  const held = Number(
    await ctx.store.locator('main span[data-amd].text-h4').first().getAttribute('data-amd'),
  );
  evidence.push(assertEq(held, 80_000, 'cart still holds the old price before the change'));

  await openPromotions('');
  await openEditorFor(ctx.admin, 'QA-CART-20');
  await ctx.admin.fill('#promotion-value', '25');
  await (await footerButton(2)).click();
  await expectEditorClosed(ctx.admin, 'cart-changing value edit');
  await ctx.admin.waitForTimeout(1_000);

  await ctx.store.goto(`${BASE}/cart`, { waitUntil: 'domcontentloaded' });
  const dismiss = ctx.store.locator(`main button:text-is("${LBL.dismiss}")`).first();
  await dismiss.waitFor({ state: 'visible', timeout: 20_000 });
  const notice = ctx.store
    .locator('main div')
    .filter({ has: ctx.store.locator(`button:text-is("${LBL.dismiss}")`) })
    .last();
  const noticeText = flat(await notice.innerText());
  const parsed = moneyNumbers(noticeText);
  evidence.push(`customer notice: "${noticeText.slice(0, 70)}"`);
  evidence.push(assertEq(parsed[0], 80_000, 'notice shows the previous price'));
  evidence.push(assertEq(parsed[1], 75_000, 'notice shows the new price'));
  evidence.push(
    assert(
      !parsed.includes(SEQUENTIAL_WRONG),
      'the notice never quotes a sequential price',
      `not ${SEQUENTIAL_WRONG}`,
      parsed.join(','),
    ),
  );
  evidence.push(
    assertEq(
      Number(await ctx.store.locator('main span[data-amd].text-h4').first().getAttribute('data-amd')),
      75_000,
      'line total follows the new campaign',
    ),
  );
  evidence.push(
    assertEq(await summaryAmount(ctx.store, LBL.total), 75_000, 'cart total follows the campaign'),
  );
  await dismiss.click();
  await ctx.store.waitForTimeout(900);
  evidence.push(
    assertEq(
      await ctx.store.locator(`main button:text-is("${LBL.dismiss}")`).count(),
      0,
      'the notice is dismissable',
    ),
  );
  evidence.push(
    assertEq(
      Number(await ctx.store.locator('main span[data-amd].text-h4').first().getAttribute('data-amd')),
      75_000,
      'price kept after dismissing the notice',
    ),
  );
  return evidence.filter(Boolean).join(' | ');
});

scenario('14', 'simulated checkout reconciles with confirmation and invoice', async () => {
  const evidence = [];
  await ctx.store.goto(`${BASE}/cart`, { waitUntil: 'domcontentloaded' });
  await ctx.store.locator('main button:has(svg.lucide-arrow-right)').first().click();
  await ctx.store.waitForURL(/\/checkout/, { timeout: 20_000 });

  // Step 1: contact
  await ctx.store.waitForSelector('#checkout-name', { timeout: 20_000 });
  await ctx.store.fill('#checkout-name', 'QA Promotion Buyer');
  await ctx.store.fill('#checkout-phone', '+37491000112');
  await ctx.store.fill('#checkout-email', 'qa.promotions@lumex.am');
  await clickCheckoutNext(ctx.store, 1);

  // Step 2: shipping. Street fields only exist for a courier method, so the
  // scenario picks one instead of trusting which method the store offers first.
  await ctx.store
    .waitForSelector('#checkout-region', { state: 'visible', timeout: 20_000 })
    .catch(async () => {
      throw new ScenarioError(
        'checkout step 2 never opened',
        'the shipping form (#checkout-region)',
        await checkoutDiag(ctx.store),
      );
    });
  const courier = ctx.store.locator('input[type="radio"][value="yerevan_courier"]').first();
  const regionsCourier = ctx.store.locator('input[type="radio"][value="regions_courier"]').first();
  const courierUsable = (await courier.count()) > 0 && !(await courier.isDisabled());
  const regionsUsable = (await regionsCourier.count()) > 0 && !(await regionsCourier.isDisabled());
  if (!courierUsable && !regionsUsable) {
    throw new ScenarioError(
      'no courier delivery method is offered',
      'an enabled courier radio',
      await checkoutDiag(ctx.store),
    );
  }
  await (courierUsable ? courier : regionsCourier).check();
  await ctx.store.fill('#checkout-city', 'Yerevan');
  await ctx.store
    .waitForSelector('#checkout-street', { state: 'visible', timeout: 15_000 })
    .catch(async () => {
      throw new ScenarioError(
        'the courier address fields never rendered',
        '#checkout-street',
        await checkoutDiag(ctx.store),
      );
    });
  await ctx.store.fill('#checkout-street', 'Komitas avagi 15');
  await ctx.store.fill('#checkout-building', '4');
  await ctx.store.fill('#checkout-address', 'Yerevan, Komitas 15, apt 4');
  await clickCheckoutNext(ctx.store, 2);

  // Step 3: payment (cash on delivery, the simulated path)
  const cod = ctx.store.locator('input[type="radio"][value="cash_on_delivery"]').first();
  await cod
    .waitFor({ state: 'visible', timeout: 20_000 })
    .catch(async () => {
      throw new ScenarioError(
        'checkout step 3 never opened',
        'the payment radios',
        await checkoutDiag(ctx.store),
      );
    });
  await cod.check();
  await clickCheckoutNext(ctx.store, 3);

  await ctx.store.waitForSelector('main form button[type="submit"]', { state: 'visible', timeout: 20_000 });
  const checkoutLine = Number(
    await ctx.store.locator('main span[data-amd].ml-auto').first().getAttribute('data-amd'),
  );
  const checkoutSubtotal = await summaryAmount(ctx.store, LBL.subtotal);
  const checkoutShipping = await shippingAmount(ctx.store);
  const checkoutTotal = await summaryAmount(ctx.store, LBL.total);
  evidence.push(
    `checkout: line=${checkoutLine} subtotal=${checkoutSubtotal} shipping=${checkoutShipping} total=${checkoutTotal}`,
  );
  evidence.push(
    assert(
      Number.isFinite(checkoutShipping),
      'checkout prints a shipping figure',
      'a number or free',
      String(checkoutShipping),
    ),
  );

  await ctx.store.locator('main form button[type="submit"]').first().click();
  await ctx.store.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 30_000 });
  ctx.qaOrder = { url: ctx.store.url() };

  const items = ctx.store.locator('main div.divide-y.divide-border-subtle');
  const confUnit = Number(await items.locator('div p span[data-amd]').first().getAttribute('data-amd'));
  const confLine = Number(await items.locator('div > span[data-amd]').first().getAttribute('data-amd'));
  const confSubtotal = await summaryAmount(ctx.store, LBL.subtotal);
  const confShipping = await shippingAmount(ctx.store);
  const confTotal = await summaryAmount(ctx.store, LBL.total);
  evidence.push(assertEq(confUnit, 75_000, 'confirmation unit price'));
  evidence.push(assertEq(confLine, confUnit, 'confirmation line = unit x quantity one'));
  evidence.push(assertEq(confSubtotal, confLine, 'confirmation subtotal equals the line total'));
  evidence.push(
    assertEq(confTotal, confSubtotal + confShipping, 'confirmation total = subtotal + shipping'),
  );
  evidence.push(assertEq(checkoutTotal, confTotal, 'the charged total matches the confirmation'));

  const invoiceHref = await ctx.store.locator('main a[href^="/invoice/"]').first().getAttribute('href');
  evidence.push(assert(Boolean(invoiceHref), 'invoice link offered', 'a link', String(invoiceHref)));
  ctx.qaOrder.invoiceUrl = `${BASE}${invoiceHref}`;
  await ctx.store.goto(`${BASE}${invoiceHref}`, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForSelector('main tbody tr', { timeout: 25_000 });
  const invQty = Number(await ctx.store.locator('main tbody tr td:nth-child(2)').first().innerText());
  const invUnit = Number(
    await ctx.store.locator('main tbody tr td:nth-child(3) span[data-amd]').first().getAttribute('data-amd'),
  );
  const invLine = Number(
    await ctx.store.locator('main tbody tr td:nth-child(4) span[data-amd]').first().getAttribute('data-amd'),
  );
  const invSubtotal = await summaryAmount(ctx.store, LBL.subtotal, 'main');
  const invShipping = await shippingAmount(ctx.store, 'main');
  const invTotal = await summaryAmount(ctx.store, LBL.total, 'main');
  evidence.push(assertEq(invQty, 1, 'invoice quantity'));
  evidence.push(assertEq(invUnit, confUnit, 'invoice unit price matches the confirmation'));
  evidence.push(assertEq(invLine, invUnit * invQty, 'invoice line = unit x quantity'));
  evidence.push(assertEq(invSubtotal, confSubtotal, 'invoice subtotal matches'));
  evidence.push(assertEq(invShipping, confShipping, 'invoice shipping matches'));
  evidence.push(assertEq(invTotal, confTotal, 'invoice grand total matches'));
  return evidence.filter(Boolean).join(' | ');
});

scenario('15', 'a later campaign change never rewrites the completed order', async () => {
  const p = ctx.product;
  const evidence = [];
  if (!ctx.qaOrder?.url) {
    throw new ScenarioError(
      'scenario 14 never produced an order to protect',
      'a completed order',
      'ctx.qaOrder is unset, so the snapshot check has nothing to read',
    );
  }
  await openPromotions('');
  await openEditorFor(ctx.admin, 'QA-CART-20');
  await ctx.admin.fill('#promotion-value', '10');
  await (await footerButton(2)).click();
  await expectEditorClosed(ctx.admin, 'post-order value edit');
  await ctx.admin.waitForTimeout(1_000);

  const pricing = await storefront(ctx.store, p.slug);
  evidence.push(assertEq(pricing.price, 90_000, 'storefront follows the changed campaign'));
  const stored = await readStoredProduct(ctx.store, p.id);
  evidence.push(assertEq(stored?.discount?.value, 10, 'the campaign really moved to 10%'));

  await ctx.store.goto(ctx.qaOrder.url, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForSelector('main div.divide-y.divide-border-subtle', { timeout: 25_000 });
  const confUnit = Number(
    await ctx.store
      .locator('main div.divide-y.divide-border-subtle div p span[data-amd]')
      .first()
      .getAttribute('data-amd'),
  );
  const confTotal = await summaryAmount(ctx.store, LBL.total);
  evidence.push(assertEq(confUnit, 75_000, 'confirmation keeps the ordered price snapshot'));
  evidence.push(assert(confTotal !== 90_000, 'confirmation total was not repriced', 'not 90000', String(confTotal)));

  await ctx.store.goto(ctx.qaOrder.invoiceUrl, { waitUntil: 'domcontentloaded' });
  await ctx.store.waitForSelector('main tbody tr', { timeout: 25_000 });
  const invUnit = Number(
    await ctx.store.locator('main tbody tr td:nth-child(3) span[data-amd]').first().getAttribute('data-amd'),
  );
  const invTotal = await summaryAmount(ctx.store, LBL.total, 'main');
  evidence.push(assertEq(invUnit, 75_000, 'invoice keeps the ordered price snapshot'));
  evidence.push(assertEq(invTotal, confTotal, 'invoice total unchanged too'));
  return evidence.filter(Boolean).join(' | ');
});

scenario('16', 'saved state survives a reload and the legacy URLs redirect', async () => {
  const p = ctx.product;
  const evidence = [];
  await ctx.admin.reload({ waitUntil: 'domcontentloaded' });
  await openPromotions('');
  const rowText = flat(await (await promotionsRow(ctx.admin, 'QA-CART-20')).innerText());
  evidence.push(
    assert(rowText.includes('-10%'), 'campaign reloaded with its saved value', '-10%', rowText.slice(0, 90)),
  );

  const banners = await readContentRecord(ctx.admin, 'banners');
  evidence.push(
    assertEq(banners?.data?.items?.[0]?.promotionProductId, p.id, 'banner campaign link persisted'),
  );
  const offer = await readContentRecord(ctx.admin, 'daily-offer');
  evidence.push(assertEq(offer?.status, 'published', 'daily offer record still published'));
  evidence.push(assertEq(offer?.data?.fallbackProductId, p.id, 'daily offer fallback persisted'));
  const stored = await readStoredProduct(ctx.store, p.id);
  evidence.push(assertEq(stored?.discount?.value, 10, 'campaign survives in storage'));

  await ctx.store.reload({ waitUntil: 'domcontentloaded' });
  const pricing = await storefront(ctx.store, p.slug);
  evidence.push(assertEq(pricing.price, 90_000, 'storefront state after a reload'));

  await ctx.admin.goto(`${BASE}/admin/discounts`, { waitUntil: 'domcontentloaded' });
  await ctx.admin.waitForFunction(() => location.pathname === '/admin/promotions', null, {
    timeout: 20_000,
  });
  const discountsUrl = new URL(ctx.admin.url());
  evidence.push(
    assertEq(discountsUrl.searchParams.get('tab'), 'active', '/admin/discounts redirects to the active view'),
  );
  await ctx.admin.goto(`${BASE}/admin/promo-rules`, { waitUntil: 'domcontentloaded' });
  await ctx.admin.waitForFunction(() => location.pathname === '/admin/promotions', null, {
    timeout: 20_000,
  });
  const rulesUrl = new URL(ctx.admin.url());
  evidence.push(
    assertEq(rulesUrl.searchParams.get('kind'), 'category', '/admin/promo-rules redirects to the category rules view'),
  );
  return evidence.filter(Boolean).join(' | ');
});

scenario('17', 'a change in one tab reaches the other tab without a refresh', async () => {
  const p = ctx.product;
  const evidence = [];
  const peer = await ctx.context.newPage();
  await peer.goto(`${BASE}/product/${p.slug}`, { waitUntil: 'domcontentloaded' });
  const before = await detailPrice(peer);
  evidence.push(assertEq(before.price, 90_000, 'the second tab starts at the current price'));
  await peer.evaluate(() => {
    window.__qaTabLoads = (window.__qaTabLoads ?? 0) + 1;
  });

  await openPromotions('');
  await openEditorFor(ctx.admin, 'QA-CART-20');
  await ctx.admin.fill('#promotion-value', '15');
  await (await footerButton(2)).click();
  await expectEditorClosed(ctx.admin, 'cross-tab value edit');

  // detailPrice returns the whole buy-box reading; only the amount is compared.
  let seen = before.price;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const live = await detailPrice(peer).catch(() => null);
    seen = live?.price ?? seen;
    if (seen === 85_000) break;
    await peer.waitForTimeout(1_000);
  }
  evidence.push(
    assertEq(
      seen,
      85_000,
      'second tab shows the new price with no user action',
    ),
  );
  evidence.push(
    assertEq(
      await peer.evaluate(() => window.__qaTabLoads ?? 0),
      1,
      'the second tab was never reloaded or navigated',
    ),
  );
  await peer.close();
  return evidence.filter(Boolean).join(' | ');
});

scenario('18', 'manager: campaign actions allowed, cost and margin absent', async () => {
  const p = ctx.product;
  const evidence = [];
  const hintHead = LBL.marginHint.split(' ').slice(0, 3).join(' ');

  // Admin baseline, so the manager checks below cannot pass vacuously.
  await ctx.admin.goto(`${BASE}/admin/products`, { waitUntil: 'domcontentloaded' });
  await ctx.admin.waitForSelector('thead th', { timeout: 25_000 });
  const adminHeaders = (await ctx.admin.locator('thead th').allInnerTexts()).map(flat);
  evidence.push(
    assert(adminHeaders.includes(LBL.costColumn), 'admin sees the cost column', LBL.costColumn, adminHeaders.join('|')),
  );
  evidence.push(
    assert(adminHeaders.includes(LBL.marginColumn), 'admin sees the margin column', LBL.marginColumn, adminHeaders.join('|')),
  );
  await ctx.admin.goto(`${BASE}/admin/products/${encodeURIComponent(p.id)}/edit`, {
    waitUntil: 'domcontentloaded',
  });
  const adminForm = await waitForProductForm(ctx.admin, { requireCategory: false });
  if (!adminForm.ok) {
    throw new ScenarioError('product editor did not hydrate for the admin baseline', 'loaded form', adminForm.observed);
  }
  evidence.push(assertEq(await ctx.admin.locator('#product-cost').count(), 1, 'admin sees the cost field'));
  evidence.push(assertEq(await ctx.admin.locator('#product-markup').count(), 1, 'admin sees the markup field'));
  evidence.push(
    assertEq(await ctx.admin.locator('[data-testid="computed-profit"]').count(), 1, 'admin sees computed profit'),
  );
  await openPromotions('');
  await openEditorFor(ctx.admin, 'QA-CART-20');
  await openAllDetails(ctx.admin);
  const adminDialog = flat(await ctx.admin.locator('[data-slot="dialog-content"]').first().innerText());
  evidence.push(assert(adminDialog.includes(hintHead), 'admin campaign preview carries the margin hint', hintHead, 'absent'));
  await ctx.admin.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').first().click();
  await ctx.admin.waitForTimeout(600);
  await ctx.admin.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await ctx.admin.waitForSelector('main', { timeout: 25_000 });
  await ctx.admin.waitForTimeout(2_500);
  const adminDashboard = flat(await ctx.admin.locator('main').innerText());
  evidence.push(
    assert(adminDashboard.includes(LBL.catalogMarginHint), 'admin dashboard shows the margin KPI', LBL.catalogMarginHint, 'absent'),
  );

  // Same browser, same disposable data, manager identity.
  await ctx.admin.evaluate(() => localStorage.removeItem('lumex_auth'));
  await loginAdmin(ctx.admin, 'manager@lumex.am', 'manager123');

  await ctx.admin.goto(`${BASE}/admin/products`, { waitUntil: 'domcontentloaded' });
  await ctx.admin.waitForSelector('thead th', { timeout: 25_000 });
  const managerHeaders = (await ctx.admin.locator('thead th').allInnerTexts()).map(flat);
  evidence.push(
    assert(!managerHeaders.includes(LBL.costColumn), 'no cost column for a manager', 'absent', managerHeaders.join('|')),
  );
  evidence.push(
    assert(!managerHeaders.includes(LBL.marginColumn), 'no margin column for a manager', 'absent', managerHeaders.join('|')),
  );
  await ctx.admin.goto(`${BASE}/admin/products/${encodeURIComponent(p.id)}/edit`, {
    waitUntil: 'domcontentloaded',
  });
  const managerForm = await waitForProductForm(ctx.admin, { requireCategory: false });
  if (!managerForm.ok) {
    throw new ScenarioError('product editor did not hydrate for the manager', 'loaded form', managerForm.observed);
  }
  evidence.push(assertEq(await ctx.admin.locator('#product-cost').count(), 0, 'cost field is not rendered'));
  evidence.push(assertEq(await ctx.admin.locator('#product-markup').count(), 0, 'markup field is not rendered'));
  evidence.push(
    assertEq(await ctx.admin.locator('[data-testid="computed-profit"]').count(), 0, 'computed profit is not rendered'),
  );
  await openPromotions('');
  await openEditorFor(ctx.admin, 'QA-CART-20');
  await openAllDetails(ctx.admin);
  const managerDialog = flat(await ctx.admin.locator('[data-slot="dialog-content"]').first().innerText());
  evidence.push(
    assert(!managerDialog.includes(hintHead), 'margin hint absent from the manager campaign editor', 'absent', managerDialog.includes(hintHead) ? 'present' : 'absent'),
  );
  await ctx.admin.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').first().click();
  await ctx.admin.waitForTimeout(600);
  await ctx.admin.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await ctx.admin.waitForSelector('main', { timeout: 25_000 });
  await ctx.admin.waitForTimeout(2_500);
  const managerDashboard = flat(await ctx.admin.locator('main').innerText());
  evidence.push(
    assert(!managerDashboard.includes(LBL.catalogMarginHint), 'manager dashboard has no margin KPI', 'absent', managerDashboard.includes(LBL.catalogMarginHint) ? 'present' : 'absent'),
  );

  // Permitted promotion actions, exercised through the real controls.
  const paused = await runRowAction('QA-CART-20', 'pause', (row2) => row2?.discount?.active === false);
  const pausePrice = (await storefront(ctx.store, p.slug)).price;
  if (pausePrice !== BASE_PRICE) {
    throw new ScenarioError(
      'manager pause did not reach the storefront',
      BASE_PRICE,
      `${paused.feedback} stored=${JSON.stringify({ active: paused.stored?.discount?.active })}`,
    );
  }
  evidence.push(assertEq(pausePrice, BASE_PRICE, 'manager pause reaches the storefront'));
  evidence.push(paused.feedback);
  const resumed = await runRowAction('QA-CART-20', 'play', (row2) => row2?.discount?.active === true);
  const resumePrice = (await storefront(ctx.store, p.slug)).price;
  if (resumePrice !== 85_000) {
    throw new ScenarioError(
      'manager resume did not reach the storefront',
      85_000,
      `${resumed.feedback} stored=${JSON.stringify({ active: resumed.stored?.discount?.active })}`,
    );
  }
  evidence.push(assertEq(resumePrice, 85_000, 'manager resume reaches the storefront'));
  evidence.push(resumed.feedback);

  // The mask is projection-level: the stored row keeps its cost, while
  // api.adminGetProduct / adminGetProducts -> toAdminProduct drops cost, markup
  // and margin for a manager (asserted key-by-key by the hiddenMoneyKeys checks
  // in src/services/__tests__/mockApi.test.ts, which run against this same code).
  const raw = await readStoredProduct(ctx.store, p.id);
  evidence.push(
    assert(
      raw && 'cost' in raw && typeof raw.cost === 'number' && raw.cost > 0,
      'the stored row keeps cost, so the manager view is a projection, not a deletion',
      'cost present',
      JSON.stringify({
        keys: Object.keys(raw ?? {}).filter((key) => /cost|markup|margin/i.test(key)),
      }),
    ),
  );
  return evidence.filter(Boolean).join(' | ');
});

const p_admin = () => ctx.admin;

/** Expands the editor's "advanced scheduling" block (dates + active switch). */
async function openAdvanced(page) {
  const details = page
    .locator('details')
    .filter({ has: page.locator('#promotion-active') })
    .first();
  if (!(await details.evaluate((el) => el.open))) {
    await details.locator('summary').click();
  }
  await page.waitForSelector('label[for="promotion-active"]', {
    state: 'visible',
    timeout: 10_000,
  });
}

/**
 * Base UI keeps the `id` on the hidden checkbox proxy and renders the clickable
 * control as a sibling [role="switch"], so the harness toggles it the way a
 * manager would: through the associated <label>, then reads the real state.
 */
async function readActiveSwitch(page) {
  return page.evaluate(() => Boolean(document.querySelector('#promotion-active')?.checked));
}

async function setPromotionActive(page, want) {
  await openAdvanced(page);
  const before = await readActiveSwitch(page);
  if (before !== want) {
    try {
      await page.locator('label[for="promotion-active"]').click({ timeout: 8_000 });
    } catch (err) {
      const box = await page.locator('label[for="promotion-active"]').boundingBox();
      const hit = await page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return el ? `${el.tagName}#${el.id}.${String(el.className).slice(0, 60)}` : 'none';
      }, [box ? box.x + box.width / 2 : 0, box ? box.y + box.height / 2 : 0]);
      throw new ScenarioError(
        'active switch is not clickable',
        `switch -> ${want}`,
        `box=${JSON.stringify(box)} hit=${hit} ${String(err).split('\n')[0]}`,
      );
    }
    await page.waitForTimeout(250);
  }
  const after = await readActiveSwitch(page);
  if (after !== want) {
    throw new ScenarioError('active switch did not take the value', want, after);
  }
  return `${before}->${after}`;
}

/** Creates a product-level campaign through the promotion centre UI. */
async function createProductPromotion(product, { name, value, endLocal, type = 'percent' }) {
  const page = ctx.admin;
  await openPromotions(`?product=${encodeURIComponent(product.id)}&new=1`);
  await page.waitForSelector('#promotion-value', { state: 'visible', timeout: 20_000 });
  await page.fill('#promotion-name-hy', name);
  await page.fill('#promotion-name-ru', name);
  await page.selectOption('#promotion-type', type);
  await page.fill('#promotion-value', String(value));
  if (endLocal) {
    await openAdvanced(page);
    await page.fill('#promotion-end', endLocal);
  }
  // The editor validates against the admin product pool, which is still loading
  // when the dialog opens straight after a lifecycle action invalidated it.
  // Waiting for the preview row is the only way to know the selection resolved.
  await waitForEditorPreview(page, `campaign ${name}`, product.sku);
  await page.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').nth(2).click();
  await expectEditorClosed(page, `campaign ${name}`);
  await page.waitForTimeout(900);
}

/** Creates a category-level rule for the product's own category. */
async function createCategoryPromotion(product, { name, value, endLocal, type = 'percent' }) {
  const page = ctx.admin;
  await openPromotions('?kind=category&new=1');
  await page.waitForSelector('#promotion-value', { state: 'visible', timeout: 20_000 });
  await page.fill('#promotion-name-hy', name);
  await page.fill('#promotion-name-ru', name);
  // Scope buttons: [product, category, brand]
  await page.locator('[data-slot="dialog-content"] button[aria-pressed]').nth(1).click();
  await page.waitForSelector('#promotion-target', { state: 'visible', timeout: 10_000 });
  await page.selectOption('#promotion-target', product.categoryId);
  await page.selectOption('#promotion-type', type);
  await page.fill('#promotion-value', String(value));
  if (endLocal) {
    await openAdvanced(page);
    await page.fill('#promotion-end', endLocal);
  }
  await waitForEditorPreview(page, `rule ${name}`);
  await page.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').nth(2).click();
  await expectEditorClosed(page, `rule ${name}`);
  await page.waitForTimeout(900);
}

/* ------------------------------------------ scenarios 10-18 shared helpers */

/**
 * On-screen labels are read out of src/lib/i18n.ts instead of being typed out
 * here: the harness then follows a copy change, proves the storefront really
 * renders Armenian, and fails loudly if a key disappears.
 */
const I18N_MARKER = 'export const resources =';
const I18N_SRC = readFileSync(new URL('../src/lib/i18n.ts', import.meta.url), 'utf8');
const I18N_BODY =
  I18N_SRC.slice(
    I18N_SRC.indexOf(I18N_MARKER) + I18N_MARKER.length,
    I18N_SRC.indexOf('} as const;'),
  ) + '}';
const RESOURCES = new Function('legalHy', 'legalRu', `return (${I18N_BODY});`)({}, {});

function tLabel(locale, path) {
  const value = path
    .split('.')
    .reduce((node, key) => (node ? node[key] : undefined), RESOURCES[locale].translation);
  if (typeof value !== 'string') {
    throw new ScenarioError(
      `i18n key '${path}' is missing from '${locale}'`,
      'a string',
      typeof value,
    );
  }
  return value;
}

const LBL = {
  saveDraft: tLabel('hy', 'admin.cms.saveDraft'),
  publish: tLabel('hy', 'admin.cms.publish'),
  unpublish: tLabel('hy', 'admin.cms.unpublish'),
  addRow: tLabel('hy', 'admin.cms.addRow'),
  pickerClear: tLabel('hy', 'admin.cms.productPicker.clear'),
  increaseQty: tLabel('hy', 'product.increaseQty'),
  decreaseQty: tLabel('hy', 'product.decreaseQty'),
  subtotal: [tLabel('hy', 'cart.subtotal'), tLabel('hy', 'checkout.summary.subtotal')],
  discount: tLabel('hy', 'checkout.summary.discount'),
  shipping: tLabel('hy', 'checkout.summary.shipping'),
  free: tLabel('hy', 'checkout.summary.free'),
  total: tLabel('hy', 'checkout.summary.total'),
  costColumn: tLabel('hy', 'admin.products.columns.cost'),
  marginColumn: tLabel('hy', 'admin.products.columns.margin'),
  avgMargin: tLabel('hy', 'admin.dashboard.avgMargin'),
  marginHint: tLabel('hy', 'admin.promotions.editor.marginHint'),
  catalogMarginHint: tLabel('hy', 'adminV7.marginHint'),
  promoCopyConflict: tLabel('hy', 'admin.cms.banner.promoCopyConflict'),
  promoCopyHint: tLabel('hy', 'admin.cms.banner.promoCopyHint'),
  dismiss: tLabel('hy', 'cartExtra.dismissNotice'),
  next: tLabel('hy', 'common.next'),
};

/** Collapse whitespace the same way the rendered paragraph does. */
const flat = (text) => String(text).replace(/\s+/g, ' ').trim();

/** Every multi-digit amount inside a visible text run ('80 000 ֏ → 75 000 ֏'). */
function moneyNumbers(text) {
  return (String(text).replace(/[\s\u00A0]/g, '').match(/\d{3,}/g) ?? []).map(Number);
}

function countdownToSeconds(text) {
  const parts = String(text ?? '')
    .split(':')
    .map((part) => Number(part));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return Number.NaN;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

/** Reads the amount out of a labelled summary row (`label` + `Money`). */
async function summaryAmount(page, labels, scope = 'main') {
  const candidates = Array.isArray(labels) ? labels : [labels];
  for (const label of candidates) {
    const row = page.locator(`${scope} div:has(> span:text-is("${label}"))`).last();
    if ((await row.count()) === 0) continue;
    const money = row.locator('span[data-amd]').first();
    if ((await money.count()) === 0) continue;
    await money.waitFor({ state: 'attached', timeout: 8_000 });
    return Number(await money.getAttribute('data-amd'));
  }
  return null;
}

/** The shipping row prints the word 'free' instead of a Money span. */
async function shippingAmount(page, scope = 'main') {
  const row = page
    .locator(`${scope} div:has(> span:text-is("${LBL.shipping}"))`)
    .last();
  await row.waitFor({ state: 'visible', timeout: 10_000 });
  const money = row.locator('span[data-amd]').first();
  if ((await money.count()) > 0) return Number(await money.getAttribute('data-amd'));
  return flat(await row.innerText()).includes(LBL.free) ? 0 : Number.NaN;
}

/**
 * What the checkout wizard currently offers: which fields exist, what the form
 * complains about and which delivery/payment radios are enabled. Printed as the
 * observed value when a step does not open, so a wizard failure is evidence.
 */
async function checkoutDiag(page) {
  const ids = [
    'checkout-name',
    'checkout-phone',
    'checkout-email',
    'checkout-region',
    'checkout-city',
    'checkout-street',
    'checkout-address',
    'checkout-note',
  ];
  const present = [];
  for (const id of ids) {
    if ((await page.locator(`#${id}`).count()) > 0) present.push(id);
  }
  const alerts = flat(
    ((await page.locator('[role="alert"]').allInnerTexts().catch(() => [])) || []).join(' ; '),
  );
  const radios = await page
    .locator('main input[type="radio"]')
    .evaluateAll((nodes) =>
      nodes.map(
        (node) =>
          `${node.value}${node.checked ? '/on' : ''}${node.disabled ? '/off' : ''}`,
      ),
    )
    .catch(() => []);
  const buttons = await page
    .locator('main form button[type="button"]')
    .allInnerTexts()
    .catch(() => []);
  return (
    `url=${page.url().replace(BASE, '')} fields=[${present.join(',')}] ` +
    `alerts=${alerts || 'none'} radios=${radios.join(',') || 'none'} ` +
    `buttons=${buttons.map((b) => flat(b)).filter(Boolean).join('|') || 'none'}`
  );
}

/** Advances one checkout step through its own labelled control. */
async function clickCheckoutNext(page, stepNo) {
  const next = page.locator(`main form button[type="button"]:text-is("${LBL.next}")`).first();
  try {
    await next.waitFor({ state: 'visible', timeout: 20_000 });
  } catch {
    throw new ScenarioError(
      `checkout step ${stepNo} offers no 'next' control`,
      `a visible '${LBL.next}' button`,
      await checkoutDiag(page),
    );
  }
  await next.click();
  await page.waitForTimeout(700);
}

async function readAllFromStore(page, storeName) {
  return page.evaluate(
    (store) =>
      new Promise((resolve) => {
        const open = indexedDB.open('lumex_db');
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          try {
            if (!db.objectStoreNames.contains(store)) {
              resolve([]);
              return;
            }
            const req = db.transaction(store, 'readonly').objectStore(store).getAll();
            req.onsuccess = () => resolve(req.result ?? []);
            req.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        };
      }),
    storeName,
  );
}

async function readContentRecord(page, key) {
  return page.evaluate(
    (recordKey) =>
      new Promise((resolve) => {
        const open = indexedDB.open('lumex_db');
        open.onerror = () => resolve(null);
        open.onsuccess = () => {
          const db = open.result;
          try {
            const req = db
              .transaction('content', 'readonly')
              .objectStore('content')
              .index('by-key')
              .get(recordKey);
            req.onsuccess = () => resolve(req.result ?? null);
            req.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        };
      }),
    key,
  );
}

/* ------------------------------------------------------------------- cart */

async function clearCart(page) {
  await page.goto(`${BASE}/cart`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('lumex_cart')) localStorage.removeItem(key);
    }
    sessionStorage.removeItem('lumex_checkout');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () =>
      Number(document.querySelector('[data-testid="cart-count"]')?.textContent?.trim() ?? '0') ===
      0,
    null,
    { timeout: 15_000 },
  );
  await page.waitForTimeout(400);
}

/** Adds qty 1 through the real buy-box button and keeps the toast action. */
async function addToCartFromPdp(page) {
  const button = page.locator('main [data-testid="product-add-to-cart"]').first();
  await button.waitFor({ state: 'visible', timeout: 20_000 });
  await button.click();
  const toastAction = page.locator('[data-sonner-toast] button').first();
  await toastAction.waitFor({ state: 'visible', timeout: 8_000 });
  await page.waitForFunction(
    () =>
      Number(document.querySelector('[data-testid="cart-count"]')?.textContent?.trim() ?? '0') >=
      1,
    null,
    { timeout: 15_000 },
  );
  return toastAction;
}

/** The drawer has exactly one trigger: the 'open' action of the add toast. */
async function openCartDrawer(page, toastAction) {
  await toastAction.click();
  const drawer = page.locator('[data-slot="sheet-content"]').first();
  await drawer.waitFor({ state: 'visible', timeout: 15_000 });
  return drawer;
}

async function stepQty(page, scope, direction) {
  const label = direction === 'up' ? LBL.increaseQty : LBL.decreaseQty;
  const button = scope.locator(`[role="group"] button[aria-label="${label}"]`).first();
  await button.waitFor({ state: 'visible', timeout: 10_000 });
  await button.click();
  await page.waitForTimeout(700);
}

/* ------------------------------------------------------------ CMS content */

/** Opens a singleton content editor and waits for the shell (record loaded). */
let contentKeyInEdit = null;

async function openContentEditor(kind) {
  const page = ctx.admin;
  contentKeyInEdit = kind;
  await page.goto(`${BASE}/admin/content/${kind}`, { waitUntil: 'domcontentloaded' });
  await page
    .getByRole('button', { name: LBL.saveDraft, exact: true })
    .first()
    .waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForTimeout(500);
}

/** Compact dump of a content record, used as failure evidence. */
async function dumpContent(page, key) {
  const rec = await readContentRecord(page, key);
  if (!rec) return `no ${key} record`;
  const { items, productId, ...rest } = rec.data ?? {};
  return JSON.stringify({
    status: rec.status,
    version: rec.version,
    itemCount: Array.isArray(items) ? items.length : undefined,
    data: { ...rest, ...(productId === undefined ? {} : { productId }) },
  }).slice(0, 400);
}

async function clickEnabledByLabel(page, label) {
  const button = page.getByRole('button', { name: label, exact: true }).first();
  await button.waitFor({ state: 'visible', timeout: 25_000 });
  const wanted = String(label).replace(/\s+/g, ' ').trim();
  await page.waitForFunction(
    (text) => {
      const norm = (value) => String(value).replace(/\s+/g, ' ').trim();
      const hit = [...document.querySelectorAll('button')].find(
        (el) => norm(el.textContent ?? '') === text,
      );
      return Boolean(hit) && !hit.disabled;
    },
    wanted,
    { timeout: 25_000 },
  );
  await button.scrollIntoViewIfNeeded();
  await button.click();
}

/**
 * CMS content only reaches the storefront after Save *and* Publish: saving a
 * record drops it back to draft, so a harness that only saves reads stale data.
 * The stored record is re-read afterwards so a silently skipped click cannot
 * make a later storefront assertion fail without an explanation.
 */
async function saveAndPublishContent(page) {
  const actions = [];
  const dirty = (await page.locator('span[role="status"]').count()) > 0;
  if (dirty) {
    await clickEnabledByLabel(page, LBL.saveDraft);
    await page
      .waitForFunction(() => document.querySelectorAll('span[role="status"]').length === 0, null, {
        timeout: 25_000,
      })
      .catch(() => {});
    actions.push('save');
  }
  const publish = page.getByRole('button', { name: LBL.publish, exact: true }).first();
  if ((await publish.count()) > 0) {
    await clickEnabledByLabel(page, LBL.publish);
    actions.push('publish');
  }
  await page
    .getByRole('button', { name: LBL.unpublish, exact: true })
    .first()
    .waitFor({ state: 'visible', timeout: 25_000 });
  await page.waitForTimeout(900);
  if (contentKeyInEdit) {
    const rec = await readContentRecord(page, contentKeyInEdit);
    assertEq(
      rec?.status,
      'published',
      `${contentKeyInEdit} published via ${actions.length ? actions.join('+') : 'no-op'}`,
    );
  }
  return { actions, key: contentKeyInEdit };
}

/* ------------------------------------------------------ product pickers */

function pickerScope(page, fieldId) {
  return page
    .locator(`div.min-w-0.space-y-2:has(> label[for="${fieldId}-search"])`)
    .first();
}

async function clearPickerProduct(page, fieldId) {
  const scope = pickerScope(page, fieldId);
  const clear = scope.getByRole('button', { name: LBL.pickerClear, exact: true }).first();
  await clear.waitFor({ state: 'visible', timeout: 15_000 });
  await clear.click();
  await page.waitForTimeout(800);
}

/** Picks a product in a ProductPickerField by typing its SKU into the search. */
async function setPickerProduct(page, fieldId, sku) {
  const scope = pickerScope(page, fieldId);
  await scope.waitFor({ state: 'visible', timeout: 20_000 });
  if ((await scope.locator(`#${fieldId}-search`).count()) === 0) {
    await clearPickerProduct(page, fieldId);
  }
  await scope.locator(`#${fieldId}-search`).fill(sku);
  const row = scope.locator('li button').filter({ hasText: sku }).first();
  await row.waitFor({ state: 'visible', timeout: 20_000 });
  await row.click();
  await page.waitForTimeout(1_000);
  const shown = await scope
    .locator('p.font-mono, span.font-mono')
    .first()
    .innerText()
    .catch(() => '');
  if (!shown.includes(sku)) {
    throw new ScenarioError(
      `picker '${fieldId}' did not take the product`,
      sku,
      shown || 'nothing selected',
    );
  }
}

/* ---------------------------------------------------- promotions / coupons */

async function retirePromotion(name) {
  const page = ctx.admin;
  await openPromotions('');
  // End the campaign through the real editor: an active rule exposes no delete
  // action, and expiring it is exactly what an administrator would do.
  await openEditorFor(page, name);
  await openAdvanced(page);
  await page.fill('#promotion-end', await localInputValue(page, -5));
  await (await footerButton(2)).click();
  await expectEditorClosed(page, `retire ${name}`);
  await page.waitForTimeout(900);
  const pricing = await storefront(ctx.store, ctx.product.slug);
  const outcome = `ended, storefront price now ${pricing.price}`;
  console.log(`[retire] ${name} -> ${outcome}`);
  return outcome;
}

async function createCoupon(code, value) {
  const page = ctx.admin;
  await page.goto(`${BASE}/admin/coupons?new=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#coupon-code', { state: 'visible', timeout: 20_000 });
  await page.fill('#coupon-code', code);
  await page.fill('#coupon-value', String(value));
  await page.locator('[data-slot="dialog-content"] [data-slot="dialog-footer"] button').last().click();
  await page.waitForSelector('#coupon-code', { state: 'hidden', timeout: 15_000 });
  await page.waitForTimeout(900);
}

/** Any other active product, used to prove the manual/fallback offer chain. */
async function pickPublicOtherProduct(excludeId) {
  const rows = await readAllFromStore(ctx.store, 'products');
  const pool = rows.filter(
    (row) => row.id !== excludeId && row.active && row.slug && row.sku,
  );
  if (pool.length === 0) {
    throw new ScenarioError('no second product for the fallback check', '>=1', '0');
  }
  return pool[0];
}

/* ------------------------------------------------------------- offer card */

const OFFER_CARD = 'main div.lg\\:col-span-3 article';

/** Explains a missing offer card: grid width, article count and the record. */
async function homeOfferDiag(page) {
  const dom = await page
    .evaluate(() => ({
      grids: [...document.querySelectorAll('main section > div')]
        .slice(0, 3)
        .map((el) => el.className.slice(0, 90)),
      spans: [...document.querySelectorAll('main section > div > div')]
        .slice(0, 3)
        .map((el) => el.className.slice(0, 60)),
      articles: document.querySelectorAll('main article').length,
    }))
    .catch(() => null);
  return `dom=${JSON.stringify(dom)} record=${await dumpContent(page, 'daily-offer')}`;
}

async function readOfferCard(page, { timeout = 20_000 } = {}) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  const card = page.locator(OFFER_CARD).first();
  try {
    // A cold IndexedDB seed makes the offer product query outlast any fixed
    // sleep, so wait for the card instead of guessing.
    await card.waitFor({ state: 'visible', timeout });
  } catch {
    return { present: false, href: null, price: 0, original: 0, badges: [], countdown: null };
  }
  const block = card.locator('div[data-testid="price-block"]').first();
  await block.waitFor({ state: 'visible', timeout: 25_000 });
  const original = await block.getAttribute('data-original-price');
  const countdown = card.locator('span.font-mono').first();
  return {
    present: true,
    href: await card.locator('a[href^="/product/"]').first().getAttribute('href'),
    price: Number(await block.getAttribute('data-price')),
    original: original === null ? undefined : Number(original),
    badges: (await card.locator('span').allTextContents())
      .map((text) => flat(text))
      .filter((text) => /^-\d+%$/.test(text)),
    countdown: (await countdown.count()) > 0 ? flat(await countdown.innerText()) : null,
  };
}

/* ------------------------------------------------------------------ runner */

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

async function pickPort() {
  for (let candidate = PORT; candidate < PORT + 20; candidate += 1) {
    if (await isPortFree(candidate)) {
      PORT = candidate;
      BASE = `http://127.0.0.1:${PORT}`;
      return candidate;
    }
  }
  return PORT;
}

function startServer() {
  const child = spawn(
    process.execPath,
    [
      'node_modules/vite/bin/vite.js',
      'preview',
      '--port',
      String(PORT),
      '--strictPort',
      '--host',
      '127.0.0.1',
      // QA harnesses may run side by side with a developer's own preview.
      '--bypass-lock',
    ],
    { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  const logs = [];
  child.stdout.on('data', (d) => logs.push(String(d)));
  child.stderr.on('data', (d) => logs.push(String(d)));
  return { child, logs };
}

function stopServer(child) {
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    /* best effort */
  }
}

async function waitForServer(timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/`);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  return false;
}

async function main() {
  await pickPort();
  const { child, logs } = startServer();
  if (!(await waitForServer())) {
    console.log('SERVER FAILED TO START\n' + logs.join(''));
    stopServer(child);
    process.exit(2);
  }

  const browser = await chromium.launch({
    executablePath: resolveExecutablePath(),
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'hy-AM',
    timezoneId: 'Asia/Yerevan',
  });
  const consoleErrors = [];
  await context.addInitScript(WRITE_TRACE_SCRIPT);
  context.on('page', (page) => {
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`console: ${msg.text()}`);
    });
  });

  const admin = await context.newPage();
  const store = await context.newPage();
  ctx = { browser, context, admin, store, product: null };

  let exitCode = 0;
  try {
    console.log(
      `[setup] disposable state: admin=${await resetDisposableState(
        admin,
      )} store=${await resetDisposableState(store)}`,
    );
    await loginAdmin(admin);
    ctx.product = await setupProduct();
    console.log(
      `SETUP product id=${ctx.product.id} sku=${ctx.product.sku} slug=${ctx.product.slug} category=${ctx.product.categoryId}`,
    );

    for (const sc of scenarios) {
      if (ONLY.length && !ONLY.includes(sc.id)) continue;
      trail.length = 0;
      stepMark = Date.now();
      const logMark = consoleErrors.length;
      try {
        const evidence = await sc.fn(ctx.product);
        results.push({ id: sc.id, title: sc.title, status: 'PASS', evidence });
        console.log(`PASS ${sc.id} ${sc.title}\n     ${evidence}`);
      } catch (err) {
        exitCode = 1;
        const detail =
          err instanceof ScenarioError
            ? `${err.message} | expected=${err.expected} observed=${err.observed}`
            : String(err?.stack ?? err?.message ?? err)
                .split('\n')
                .slice(0, process.env.QA_TRACE ? 6 : 2)
                .map((line) => line.trim())
                .join(' <- ');
        results.push({ id: sc.id, title: sc.title, status: 'FAIL', evidence: detail });
        console.log(`FAIL ${sc.id} ${sc.title}\n     ${detail}`);
        if (trail.length) console.log('     checked: ' + trail.join(' | '));
        const pageLogs = consoleErrors.slice(logMark);
        if (pageLogs.length) console.log('     browser log: ' + pageLogs.slice(-4).join(' | '));
        try {
          await ctx.admin.screenshot({ path: `.qa-promo-${sc.id}.png` });
        } catch {
          /* ignore */
        }
      }
    }
  } catch (err) {
    exitCode = 2;
    console.log('HARNESS ERROR: ' + (err?.stack ?? err));
    try {
      await ctx.admin.screenshot({ path: '.qa-promo-error.png', fullPage: false });
      console.log('screenshot -> .qa-promo-error.png');
    } catch {
      /* ignore */
    }
  } finally {
    const relevant = consoleErrors.slice(-12);
    if (relevant.length) console.log('\nBROWSER LOG TAIL:\n' + relevant.join('\n'));
    console.log(
      '\nSUMMARY ' +
        results.map((r) => `${r.id}:${r.status}`).join(' ') +
        ` (${results.filter((r) => r.status === 'PASS').length}/${results.length})`,
    );
    await browser.close();
    stopServer(child);
  }
  process.exit(exitCode);
}

main();
