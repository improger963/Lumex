/**
 * Workstream 07 — deferred-item probes (sections 04 A–F of the brief).
 *
 * Every check runs against the production preview with disposable browser
 * contexts only; nothing touches the user's own IndexedDB profile.
 *
 *   A  floating controls 740–1024 (cookie consent visible + dock + back-to-top)
 *   B  populated wishlist / compare / cart
 *   C  invoice print media (no chrome, totals, Armenian glyphs available)
 *   D  footer copyright year + unresolved template tokens
 *   E  mobile keyboard (simulated viewport shrink) on PDP + live chat
 *   F  admin runtime: CMS confirm focus, busy fieldset, settings save state
 *
 * Usage: node scripts/qa-flows.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const BASE_URL = process.env.PROBE_URL || 'http://127.0.0.1:4194';
const OUT_DIR = path.resolve(process.env.QA_OUT_DIR || path.join('..', 'lumex-qa-ws7'));
const JSON_MODE = process.argv.includes('--json');

const checks = [];
function record(id, label, ok, detail = '') {
  checks.push({ id, label, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id} · ${label}${detail ? ` — ${detail}` : ''}`);
}

function rectsOverlap(a, b) {
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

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

async function box(page, selector) {
  const locator = page.locator(selector).first();
  if ((await locator.count()) === 0) return null;
  if (!(await locator.isVisible().catch(() => false))) return null;
  return locator.boundingBox();
}

async function run() {
  if (!fs.existsSync('dist/index.html')) throw new Error('dist/index.html missing. Run npm run build first.');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let server;
  if (!process.env.PROBE_URL) {
    server = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', '4194', '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
  }
  const executablePath = resolveExecutablePath();
  let browser;

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

    // ---------------------------------------------------------------- A. dock
    for (const width of [740, 768, 788, 820, 900, 1024]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        hasTouch: width < 1024,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      // Fresh consent state → the cookie banner is on screen together with the dock.
      await page.addInitScript(() => {
        window.localStorage.setItem('lumex_lang', 'hy');
        window.localStorage.removeItem('lumex_cookie_consent');
      });
      for (const route of ['/', '/catalog', '/contact']) {
        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(700);
        const cookie = await box(page, '[data-fixed-layer="cookie"]');
        const dock = await box(page, '[data-testid="floating-contact-dock"]');
        const nav = await box(page, 'nav.safe-bottom');
        const sticky = await box(page, '[data-fixed-layer="purchase"]');
        const overlaps = [];
        if (cookie && dock) overlaps.push(['cookie', 'dock', rectsOverlap(cookie, dock)]);
        if (cookie && nav) overlaps.push(['cookie', 'nav', rectsOverlap(cookie, nav)]);
        if (cookie && sticky) overlaps.push(['cookie', 'sticky', rectsOverlap(cookie, sticky)]);
        if (dock && nav) overlaps.push(['dock', 'nav', rectsOverlap(dock, nav)]);
        if (dock && sticky) overlaps.push(['dock', 'sticky', rectsOverlap(dock, sticky)]);
        const bad = overlaps.filter((entry) => entry[2]).map((entry) => entry.join('∩'));
        record(
          `A/${width}${route}`,
          `floating controls ${width}px ${route}`,
          bad.length === 0,
          bad.length ? `overlap: ${bad.join(', ')}` : `cookie=${cookie ? 'on' : 'off'} dock=${dock ? 'on' : 'off'}`,
        );
      }
      await context.close();
    }

    // Back-to-top must never sit under the dock: it is offset above the support layer.
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 800 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.addInitScript(() => window.localStorage.setItem('lumex_cookie_consent', 'accepted'));
      await page.goto(`${BASE_URL}/faq`, { waitUntil: 'domcontentloaded' });
      // Wait until the route content makes the document scrollable, otherwise the
      // wheel event has nothing to move and the button never appears.
      await page
        .waitForFunction(
          () => document.documentElement.scrollHeight > window.innerHeight * 1.8,
          undefined,
          { timeout: 20000 },
        )
        .catch(() => undefined);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(400);
      if (!(await box(page, '.lumex-back-to-top'))) {
        await page.mouse.wheel(0, 2000);
        await page.waitForTimeout(800);
      }
      const toTop = await box(page, '.lumex-back-to-top');
      const dock = await box(page, '[data-testid="floating-contact-dock"]');
      record(
        'A/back-to-top',
        'back-to-top visible after scroll and clear of the dock',
        Boolean(toTop) && !(dock && rectsOverlap(toTop, dock)),
        `toTop=${toTop ? `${Math.round(toTop.y)}` : 'hidden'} dock=${dock ? `${Math.round(dock.y)}` : 'hidden'}`,
      );
      await context.close();
    }

    // ------------------------------------------------------- B. populated UI
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.localStorage.setItem('lumex_lang', 'hy');
        window.localStorage.setItem('lumex_cookie_consent', 'accepted');
      });
      await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'domcontentloaded' });
      await page.locator('main article a[href^="/product/"]').first().waitFor({ state: 'visible', timeout: 20000 });

      // Both toggles persist asynchronously; the header badges are the settled truth,
      // so they are awaited instead of navigating straight after the click.
      const cards = page.locator('main article:has(a[href^="/product/"])');
      await cards.first().locator('button[aria-pressed]').nth(0).click();
      await page
        .locator('header a[href="/wishlist"] span[aria-hidden="true"]')
        .waitFor({ state: 'visible', timeout: 15000 });
      await cards.first().locator('button[aria-pressed]').nth(1).click();
      await cards.nth(1).locator('button[aria-pressed]').nth(1).click();
      await page.waitForFunction(
        () => {
          const badge = document.querySelector('header a[href="/compare"] span[aria-hidden="true"]');
          return Boolean(badge && Number(badge.textContent) >= 2);
        },
        undefined,
        { timeout: 15000 },
      );

      await page.goto(`${BASE_URL}/wishlist`, { waitUntil: 'domcontentloaded' });
      // The page hydrates the wishlist from the API and then resolves the product ids
      // to cards, so the grid (not a fixed delay) is what is awaited here.
      await page
        .locator('main article a[href^="/product/"]')
        .first()
        .waitFor({ state: 'visible', timeout: 20000 })
        .catch(() => undefined);
      const wishlistItems = await page.locator('main a[href^="/product/"]').count();
      record('B/wishlist', 'wishlist renders the saved item', wishlistItems > 0, `links=${wishlistItems}`);

      await page.goto(`${BASE_URL}/compare`, { waitUntil: 'domcontentloaded' });
      await page
        .locator('main table')
        .first()
        .waitFor({ state: 'visible', timeout: 20000 })
        .catch(() => undefined);
      const compareCells = await page.locator('main table th, main table td').count();
      const compareOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      record(
        'B/compare',
        'compare table renders with in-container scrolling only',
        compareCells > 10 && compareOverflow <= 1,
        `cells=${compareCells} pageOverflow=${compareOverflow}`,
      );

      // Populated cart: two distinct lines.
      await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'domcontentloaded' });
      await page.locator('main article a[href^="/product/"]').first().click();
      await page.waitForURL(/\/product\//);
      await page.locator('main button:has(svg.lucide-shopping-cart)').first().waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('main button:has(svg.lucide-shopping-cart)').first().click();
      await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'domcontentloaded' });
      await page.locator('main article a[href^="/product/"]').nth(1).click();
      await page.waitForURL(/\/product\//);
      await page.locator('main button:has(svg.lucide-shopping-cart)').first().waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('main button:has(svg.lucide-shopping-cart)').first().click();
      await page.goto(`${BASE_URL}/cart`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1200);
      const lines = await page.locator('main').innerText();
      const lineCount = await page.locator('main img, main [role="img"]').count();
      const cartOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      record(
        'B/cart',
        'populated cart renders lines, totals and no page overflow',
        lines.includes('֏') && cartOverflow <= 1 && lineCount >= 2,
        `images=${lineCount} overflow=${cartOverflow}`,
      );

      // The header cart icon is a link to /cart; the drawer is opened from the
      // "added to cart" toast action, which is the real trigger to exercise.
      await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'domcontentloaded' });
      await page.locator('main article a[href^="/product/"]').first().click();
      await page.waitForURL(/\/product\//);
      const addButton = page.locator('main button:has(svg.lucide-shopping-cart)').first();
      await addButton.waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(500); // let the delivery estimate settle before the CTA
      await addButton.click();
      const toastAction = page
        .locator('[data-sonner-toast]')
        .getByRole('button', { name: 'Բացել' })
        .first();
      await toastAction.waitFor({ state: 'visible', timeout: 10000 });
      await toastAction.click();
      const drawer = page.locator('[role="dialog"]').first();
      await drawer.waitFor({ state: 'visible', timeout: 10000 });
      const drawerLines = await drawer.locator('a[href^="/product/"]').count();
      record(
        'B/cart-drawer',
        'toast action opens the cart drawer with the added line',
        drawerLines > 0,
        `lines=${drawerLines}`,
      );
      await context.close();
    }

    // ------------------------------------------------------- C. invoice print
    {
      const context = await browser.newContext({ viewport: { width: 1024, height: 1400 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.localStorage.setItem('lumex_lang', 'hy');
        window.localStorage.setItem('lumex_cookie_consent', 'accepted');
      });
      // The invoice route needs an order id; reuse the newest persisted order.
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
      const invoiceInfo = await page.evaluate(async () => {
        const request = indexedDB.open('lumex_db');
        const db = await new Promise((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const tx = db.transaction('orders', 'readonly');
        const store = tx.objectStore('orders');
        const all = await new Promise((resolve, reject) => {
          const get = store.getAll();
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        });
        const newest = all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
        return newest ? { id: newest.id, total: newest.total, phone: newest.customer?.phone, items: newest.items?.length } : null;
      });
      if (!invoiceInfo) {
        record('C/invoice', 'invoice renders for a placed order', false, 'no order in IndexedDB');
      } else {
        await page.goto(
          `${BASE_URL}/invoice/${invoiceInfo.id}?phone=${encodeURIComponent(invoiceInfo.phone || '')}`,
          { waitUntil: 'domcontentloaded' },
        );
        // The invoice resolves the order asynchronously; wait for the rendered table.
        await page
          .locator('article table')
          .first()
          .waitFor({ state: 'visible', timeout: 20000 })
          .catch(() => undefined);
        const screen = await page.evaluate(() => ({
          hasTotal: document.body.innerText.includes('֏'),
          rows: document.querySelectorAll('article tbody tr').length,
        }));
        await page.emulateMedia({ media: 'print' });
        await page.waitForTimeout(300);
        // The invoice renders its own <header> and <footer> (brand + totals), so the
        // site chrome must be targeted by its no-print class instead of by tag name.
        const print = await page.evaluate(() => {
          const hidden = (selector) => {
            const el = document.querySelector(selector);
            if (!el) return true;
            const style = getComputedStyle(el);
            return style.display === 'none' || style.visibility === 'hidden';
          };
          const table = document.querySelector('article table');
          return {
            siteHeader: hidden('header.no-print'),
            siteFooter: hidden('footer.no-print'),
            dock: hidden('[data-fixed-layer="support"]'),
            nav: hidden('nav.safe-bottom'),
            invoiceHeader: !hidden('article header'),
            invoiceFooter: !hidden('article footer'),
            tableWidth: table ? Math.round(table.getBoundingClientRect().width) : 0,
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            armenianFont: document.fonts?.check('16px "Noto Sans Armenian"') ?? false,
          };
        });
        record(
          'C/invoice-print',
          'print media hides site chrome, keeps invoice header/footer and table in page',
          print.siteHeader &&
            print.siteFooter &&
            print.dock &&
            print.nav &&
            print.invoiceHeader &&
            print.invoiceFooter &&
            print.pageOverflow <= 1,
          JSON.stringify(print),
        );
        record(
          'C/invoice-content',
          'invoice shows item rows and a total',
          screen.hasTotal && screen.rows > 0,
          `rows=${screen.rows} total=${screen.hasTotal}`,
        );
        record('C/invoice-font', 'Armenian webfont is available to print', print.armenianFont, '');
        await page.emulateMedia({ media: 'screen' });
      }
      await context.close();
    }

    // ------------------------------------------------------------- D. footer
    for (const lang of ['hy', 'ru']) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.addInitScript((l) => {
        window.localStorage.setItem('lumex_lang', l);
        window.localStorage.setItem('lumex_cookie_consent', 'accepted');
      }, lang);
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1000);
      const footer = await page.evaluate(() => {
        const el = document.querySelector('footer');
        return el ? el.innerText.replace(/\u00a0/g, ' ') : '';
      });
      const year = String(new Date().getFullYear());
      const unresolved = /\{\{|\}\}|\{[a-zA-Z]+\}|%[A-Z_]+%|\bundefined\b|\bnull\b/.test(footer);
      record(
        `D/footer-${lang}`,
        'footer copyright renders the current year with no template tokens',
        footer.includes(year) && !unresolved,
        unresolved ? `unresolved token in footer copy` : `year=${year}`,
      );
      await context.close();
    }

    // ----------------------------------- E. mobile keyboard (simulated) ----
    // Headless Playwright cannot raise a real soft keyboard, so the keyboard-
    // open layout is exercised by shrinking 390x844 to the usable height the
    // keyboard leaves (~424px). This is a layout simulation, not a device claim.
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.localStorage.setItem('lumex_lang', 'hy');
        window.localStorage.setItem('lumex_cookie_consent', 'accepted');
      });

      await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'domcontentloaded' });
      const card = page.locator('main article a[href^="/product/"]').first();
      await card.waitFor({ state: 'visible', timeout: 20000 });
      await card.click();
      await page.waitForURL(/\/product\//);
      await page
        .locator('[data-testid="product-add-to-cart"]')
        .waitFor({ state: 'visible', timeout: 20000 });
      await page.waitForTimeout(400);

      const barAtFull = await box(page, '[data-fixed-layer="purchase"]');
      await page.setViewportSize({ width: 390, height: 424 });
      await page.waitForTimeout(600);
      const barAtKeyboard = await box(page, '[data-fixed-layer="purchase"]');
      const cta = page.locator('[data-testid="product-add-to-cart"]');
      await cta.scrollIntoViewIfNeeded().catch(() => {});
      const ctaBox = await cta.boundingBox().catch(() => null);
      const ctaReachable = Boolean(ctaBox) && ctaBox.y >= 0 && ctaBox.y + ctaBox.height <= 425;
      record(
        'E/product-keyboard',
        'keyboard-height viewport hides the sticky bar and keeps the CTA reachable',
        Boolean(barAtFull) && barAtKeyboard === null && ctaReachable,
        `fullBar=${Boolean(barAtFull)} keyboardBar=${Boolean(barAtKeyboard)} ctaReachable=${ctaReachable}`,
      );

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      const chatTrigger = page.locator('[data-testid="floating-chat-trigger"]');
      await chatTrigger.waitFor({ state: 'visible', timeout: 20000 });
      await chatTrigger.click();
      // A first-time visitor gets the start-chat form (name + contact) before
      // the composer exists, so the session has to be opened first.
      const startBtn = page.locator('[data-testid="live-chat-start-btn"]');
      await startBtn.waitFor({ state: 'visible', timeout: 20000 });
      await page.fill('#chat-visitor-name', 'QA Probe');
      await page.fill('#chat-visitor-contact', 'qa-probe@example.com');
      await startBtn.click();
      const chatInput = page.locator('[data-testid="live-chat-input"]');
      await chatInput.waitFor({ state: 'visible', timeout: 20000 });
      await chatInput.click();
      await page.waitForTimeout(400);

      await page.setViewportSize({ width: 390, height: 424 });
      await page.waitForTimeout(700);
      const panel = await box(page, '[data-testid="live-chat-panel"]');
      const input = await box(page, '[data-testid="live-chat-input"]');
      const dock = await box(page, '[data-testid="floating-contact-dock"]');
      const insideViewport = (r) => Boolean(r) && r.y >= -1 && r.y + r.height <= 425;
      record(
        'E/chat-keyboard',
        'chat panel and composer stay inside the keyboard-shrunk viewport',
        insideViewport(panel) && insideViewport(input) && dock === null,
        `panel=${insideViewport(panel)} input=${insideViewport(input)} dockHidden=${dock === null}`,
      );
      await context.close();
    }

    // --------------------------------------------------------- F. admin flows
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.localStorage.setItem('lumex_lang', 'hy');
        window.localStorage.setItem('lumex_cookie_consent', 'accepted');
      });
      await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded' });
      await page.fill('#admin-email', 'admin@lumex.am');
      await page.fill('#admin-password', 'admin123');
      await page.locator('form button[type="submit"]').click();
      await page.waitForURL(/\/admin$/, { timeout: 20000 });

      // CMS editor: dirty state → sticky bar → save → bar disappears (save-state recovery).
      await page.goto(`${BASE_URL}/admin/content/announcement`, { waitUntil: 'domcontentloaded' });
      await page.locator('#ann-text-hy').waitFor({ state: 'visible', timeout: 20000 });
      await page.fill('#ann-text-hy', `QA-${Date.now()}`);
      await page.waitForTimeout(400);
      const barBefore = await page.locator('[data-admin-chrome][role="region"]').count();
      await page.locator('[data-admin-chrome][role="region"] button').last().click();
      await page.waitForTimeout(2500);
      const barAfter = await page.locator('[data-admin-chrome][role="region"]').count();
      record(
        'F/cms-save-state',
        'unsaved bar appears on edit and clears after a successful save',
        barBefore > 0 && barAfter === 0,
        `before=${barBefore} after=${barAfter}`,
      );

      // Settings: the save control is disabled until the form is dirty, then it
      // saves and returns to the clean (disabled) state.
      await page.goto(`${BASE_URL}/admin/settings`, { waitUntil: 'domcontentloaded' });
      await page.locator('#store-phone').waitFor({ state: 'visible', timeout: 20000 });
      const saveButton = page.locator('form button[type="submit"]').first();
      const disabledWhenClean = await saveButton.isDisabled();
      await page.locator('#store-phone').fill('+374 10 55 55 55');
      await page.waitForTimeout(400);
      const enabledWhenDirty = await saveButton.isEnabled();
      await saveButton.click();
      await page
        .locator('[data-sonner-toast]')
        .filter({ hasText: 'Կարգավորումները պահպանվեցին' })
        .first()
        .waitFor({ state: 'visible', timeout: 20000 });
      const saveRegion = page.locator('[data-admin-chrome][role="region"]');
      const saveRegionCleared = await saveRegion
        .waitFor({ state: 'hidden', timeout: 5000 })
        .then(() => true, () => false);
      const recoveredClean = (await saveButton.isDisabled()) && saveRegionCleared;
      record(
        'F/settings-save',
        'save is disabled when clean, enabled when dirty, then returns to clean',
        disabledWhenClean && enabledWhenDirty && recoveredClean,
        `cleanDisabled=${disabledWhenClean} dirtyEnabled=${enabledWhenDirty} recovered=${recoveredClean}`,
      );

      // Backup restore: export → upload → review rows → explicit confirm gate.
      // The confirmation is cancelled on purpose so no data is written.
      await page.goto(`${BASE_URL}/admin/backup`, { waitUntil: 'domcontentloaded' });
      await page.locator('input[type="file"]').waitFor({ state: 'attached', timeout: 20000 });
      const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
      await page
        .getByRole('button', { name: 'Ներբեռնել JSON պահուստային պատճեն' })
        .first()
        .click();
      const download = await downloadPromise;
      const backupPath = path.join(OUT_DIR, 'qa-backup.json');
      await download.saveAs(backupPath);
      await page.setInputFiles('input[type="file"]', backupPath);
      const review = page.locator('main [role="region"]:has(dl)');
      await review.waitFor({ state: 'visible', timeout: 15000 });
      const reviewText = await review.innerText();
      const reviewStores = await review.locator('li').count();
      const showsVersion = /Տարբերակ/.test(reviewText);
      // The destructive action must ask for explicit confirmation before writing.
      await review.locator('button').last().click();
      const dialog = page.locator('[role="dialog"]');
      await dialog.waitFor({ state: 'visible', timeout: 10000 });
      const confirmShown = /Վերականգնե՞լ պահուստային/.test(await dialog.innerText());
      await dialog.getByRole('button', { name: 'Չեղարկել' }).click();
      await page.waitForTimeout(500);
      const stillPending = await review.isVisible();
      const noRestoreBanner =
        (await page.locator('[role="status"]').filter({ hasText: /վերականգնվեց/ }).count()) === 0;
      record(
        'F/backup-review',
        'restore shows a review step and requires explicit confirmation',
        showsVersion && reviewStores >= 3 && confirmShown && stillPending && noRestoreBanner,
        `stores=${reviewStores} version=${showsVersion} confirm=${confirmShown} cancelled=${stillPending}`,
      );
      await context.close();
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

  const failed = checks.filter((c) => !c.ok);
  fs.writeFileSync(path.join(OUT_DIR, 'qa-flows.json'), JSON.stringify({ checks }, null, 2));
  if (JSON_MODE) console.log(JSON.stringify({ total: checks.length, failed: failed.length, checks }, null, 2));
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed. artifacts: ${OUT_DIR}`);
  if (failed.length) process.exitCode = 1;
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
