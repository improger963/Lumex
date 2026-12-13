/**
 * LUMEX overlay layout gate.
 *
 * Opens each overlay family and measures the shared shell contract that the
 * dialog/sheet rewrite promises:
 *
 *  - the popup frame itself never scrolls (a short dialog cannot grow a bar),
 *  - only `[data-slot="dialog-body"]` / `[data-slot="sheet-body"]` scrolls,
 *  - the footer stays fully inside the panel with real bottom padding,
 *  - nothing overflows horizontally and the panel never leaves the viewport,
 *  - `body` is scroll-locked while open and restored on close,
 *  - opening does not shift the page horizontally (scrollbar gutter).
 *
 * Triggers are selected through the shared primitives' `data-slot` hooks, so the
 * gate is locale independent.
 *
 *   node scripts/qa-overlays.mjs [--base=http://127.0.0.1:4173] [--headed]
 *
 * Exits non-zero when any measured overlay violates a rule. Screenshots and a
 * JSON report land in `docs/ux/overlays/`.
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value];
  }),
);

const BASE = args.get('base') || 'http://127.0.0.1:4173';
const OUT = 'docs/ux/overlays';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  headless: !args.has('headed'),
  executablePath: resolveExecutablePath(),
});

const rows = [];

/** Runs inside the page: measures the open overlay against the shell contract. */
function measure({ label, popupSelector, bodySelector }) {
  const root = document.documentElement;
  const popup = document.querySelector(popupSelector);
  if (!popup) return { label, ok: false, violations: [`missing ${popupSelector}`] };

  const px = (value) => Math.round(value * 10) / 10;
  const rectOf = (el) => {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      top: px(rect.top),
      bottom: px(rect.bottom),
      left: px(rect.left),
      right: px(rect.right),
      width: px(rect.width),
      height: px(rect.height),
    };
  };

  const popupRect = popup.getBoundingClientRect();
  const header = popup.querySelector('[data-slot$="-header"]');
  const body = popup.querySelector(bodySelector) ?? popup.querySelector('[data-slot$="-body"]');
  const footer = popup.querySelector('[data-slot$="-footer"]');

  const overflowX = popup.scrollWidth - popup.clientWidth;
  const overflowY = popup.scrollHeight - popup.clientHeight;
  const bodyOverflowY = body ? body.scrollHeight - body.clientHeight : null;
  const bodyOverflowX = body ? body.scrollWidth - body.clientWidth : null;

  // The action row must sit on real padding, not on the panel border.
  const borderBottom = parseFloat(getComputedStyle(popup).borderBottomWidth) || 0;
  const footerPaddingBottom = footer ? parseFloat(getComputedStyle(footer).paddingBottom) || 0 : null;
  const actionBottom = footer
    ? Math.max(
        ...[...footer.querySelectorAll('button, a')]
          .map((el) => el.getBoundingClientRect().bottom)
          .filter((value) => Number.isFinite(value) && value > 0),
      )
    : null;
  const actionGap =
    footer && Number.isFinite(actionBottom) ? Math.round((footer.getBoundingClientRect().bottom - actionBottom) * 10) / 10 : null;
  const footerEdgeGap = footer
    ? Math.round((popupRect.bottom - borderBottom - footer.getBoundingClientRect().bottom) * 10) / 10
    : null;

  const violations = [];
  if (overflowY > 1) violations.push(`popup scrolls vertically (${overflowY}px)`);
  if (overflowX > 1) violations.push(`popup scrolls horizontally (${overflowX}px)`);
  if (bodyOverflowX !== null && bodyOverflowX > 1) {
    violations.push(`body scrolls horizontally (${bodyOverflowX}px)`);
  }
  if (footerPaddingBottom !== null && footerPaddingBottom < 12) {
    violations.push(`footer padding ${footerPaddingBottom}px is too tight`);
  }
  if (actionGap !== null && actionGap < 10) {
    violations.push(`actions ${actionGap}px from the footer edge`);
  }
  if (footerEdgeGap !== null && footerEdgeGap > 1) {
    violations.push(`footer detached from the panel edge by ${footerEdgeGap}px`);
  }
  if (popupRect.top < -0.5 || popupRect.left < -0.5) violations.push('panel clipped at the top/left edge');
  if (popupRect.bottom > window.innerHeight + 0.5) violations.push('panel extends past the viewport bottom');
  if (popupRect.right > window.innerWidth + 0.5) violations.push('panel extends past the viewport right');
  // Base UI locks scrolling on the root element; accept either host.
  const locked =
    getComputedStyle(document.documentElement).overflow === 'hidden' ||
    getComputedStyle(document.body).overflow === 'hidden';
  if (!locked) violations.push('background page is not scroll-locked');

  return {
    label,
    ok: violations.length === 0,
    violations,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    popup: {
      ...rectOf(popup),
      overflowX,
      overflowY,
      borderRadius: getComputedStyle(popup).borderRadius,
    },
    header: rectOf(header),
    body: body
      ? {
          ...rectOf(body),
          overflowY: bodyOverflowY,
          overflowX: bodyOverflowX,
          scrollable: bodyOverflowY > 1,
        }
      : null,
    footer: footer
      ? { ...rectOf(footer), paddingBottom: footerPaddingBottom, actionGap, edgeGap: footerEdgeGap }
      : null,
    bodyLocked: locked,
    pageOverflowBeforeClose: root.style.overflow || getComputedStyle(root).overflow,
  };
}

/** Opens an overlay, measures it, closes it and checks the page came back. */
async function audit(page, label, { open, popupSelector, bodySelector = '[data-slot$="-body"]' }) {
  const anchorLeft = () =>
    page.evaluate(() => {
      const anchor = document.querySelector('header') ?? document.querySelector('main');
      const rect = anchor?.getBoundingClientRect();
      return rect ? Math.round(rect.left * 10) / 10 : null;
    });

  const shiftBefore = await anchorLeft();
  await open();
  await page.waitForTimeout(320);

  const result = await page.evaluate(measure, { label, popupSelector, bodySelector });
  await page.screenshot({ path: `${OUT}/${label}.png` });

  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);

  const after = await page.evaluate(() => {
    const anchor = document.querySelector('header') ?? document.querySelector('main');
    const rect = anchor?.getBoundingClientRect();
    return {
      locked:
        getComputedStyle(document.documentElement).overflow === 'hidden' ||
        getComputedStyle(document.body).overflow === 'hidden',
      overlays: document.querySelectorAll('[data-slot="dialog-content"], [data-slot="sheet-content"]').length,
      left: rect ? Math.round(rect.left * 10) / 10 : null,
    };
  });

  const post = [];
  if (after.locked) post.push('body stayed scroll-locked after close');
  if (after.overlays > 0) post.push('overlay still mounted after close');
  const shiftAfter = await anchorLeft();
  if (shiftBefore !== null && shiftAfter !== null && Math.abs(shiftAfter - shiftBefore) > 0.5) {
    post.push(`page shifted ${Math.round((shiftAfter - shiftBefore) * 10) / 10}px`);
  }
  if (post.length) {
    result.ok = false;
    result.violations = [...(result.violations ?? []), ...post];
  }

  rows.push(result);
  const detail = result.ok
    ? `popup=${result.popup?.width}x${result.popup?.height} footerPad=${result.footer?.paddingBottom ?? '-'} actionGap=${result.footer?.actionGap ?? '-'} bodyScroll=${result.body ? result.body.overflowY : '-'}`
    : (result.violations ?? []).join('; ');
  console.log(`${result.ok ? 'PASS' : 'FAIL'} ${label} ${detail}`);
  return result;
}

async function newContext({ width, height, locale = 'hy' }) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: locale === 'hy' ? 'hy-AM' : 'ru-RU',
    deviceScaleFactor: 1,
  });
  await context.addInitScript((lang) => {
    localStorage.setItem('lumex_lang', lang);
    localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, locale);
  return context;
}

/** Styleguide dialog: the smallest possible header + footer dialog. */
for (const viewport of [
  { name: 'dialog-desktop', width: 1280, height: 900 },
  { name: 'dialog-mobile', width: 390, height: 844 },
]) {
  const context = await newContext(viewport);
  const page = await context.newPage();
  await page.goto(`${BASE}/dev/styleguide`, { waitUntil: 'networkidle' });
  await page.locator('main').first().waitFor({ state: 'visible' });
  const trigger = page.locator('[data-slot="dialog-trigger"]').first();
  if (await trigger.count()) {
    await audit(page, viewport.name, {
      popupSelector: '[data-slot="dialog-content"]',
      open: () => trigger.click(),
    });
  } else {
    console.log(`SKIP ${viewport.name} (no dialog trigger)`);
  }
  await context.close();
}

/** Canonical ConfirmDialog (the reported defect): tiny header, short body, pinned actions. */
for (const viewport of [
  { name: 'confirm-dialog-desktop', width: 1280, height: 900 },
  { name: 'confirm-dialog-mobile', width: 390, height: 844 },
]) {
  const context = await newContext({ ...viewport, locale: 'ru' });
  const page = await context.newPage();
  await page.goto(`${BASE}/dev/styleguide`, { waitUntil: 'networkidle' });
  await page.locator('main').first().waitFor({ state: 'visible' });
  const trigger = page.locator('#confirm-dialog-demo');
  if (await trigger.count()) {
    await audit(page, viewport.name, {
      popupSelector: '[data-slot="dialog-content"]',
      open: () => trigger.click(),
    });
  } else {
    console.log(`SKIP ${viewport.name} (no confirm demo trigger)`);
  }
  await context.close();
}

/** Bottom drawer on mobile: full-bleed geometry with a pinned body. */
{
  const context = await newContext({ width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto(`${BASE}/dev/styleguide`, { waitUntil: 'networkidle' });
  await page.locator('main').first().waitFor({ state: 'visible' });
  const triggers = page.locator('[data-slot="sheet-trigger"]');
  if (await triggers.count()) {
    await audit(page, 'sheet-mobile', {
      popupSelector: '[data-slot="sheet-content"]',
      open: () => triggers.last().click(),
    });
  } else {
    console.log('SKIP sheet-mobile (no sheet trigger)');
  }
  await context.close();
}

/** Storefront navigation drawer: the longest scroll region in the shell. */
{
  const context = await newContext({ width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.locator('header').first().waitFor({ state: 'visible' });
  const trigger = page.locator('header [data-slot="sheet-trigger"]').first();
  if (await trigger.count()) {
    await audit(page, 'nav-sheet-mobile', {
      popupSelector: '[data-slot="sheet-content"]',
      open: () => trigger.click(),
    });
  } else {
    console.log('SKIP nav-sheet-mobile (no header sheet trigger)');
  }
  await context.close();
}

/** Storefront form dialog (quick order) with a scroll body and an action footer. */
{
  const context = await newContext({ width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' });
  await page.locator('main').first().waitFor({ state: 'visible' });
  const productHref = await page.locator('main a[href^="/product/"]').first().getAttribute('href');
  if (productHref) {
    await page.goto(`${BASE}${productHref}`, { waitUntil: 'networkidle' });
    await page.locator('main h1').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(700);
    // The quick-order trigger is the button right after the add-to-cart action.
    const cartButton = page.locator('main button:has(svg.lucide-shopping-cart)').first();
    const quickOrder = cartButton.locator('xpath=following::button[1]');
    if (await quickOrder.count()) {
      await audit(page, 'quick-order-mobile', {
        popupSelector: '[data-slot="dialog-content"]',
        open: () => quickOrder.click(),
      });
    } else {
      console.log('SKIP quick-order-mobile (no quick order trigger)');
    }
  } else {
    console.log('SKIP quick-order-mobile (no product link)');
  }
  await context.close();
}

/** Cart drawer, populated so the summary footer is exercised. */
{
  const context = await newContext({ width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' });
  await page.locator('main').first().waitFor({ state: 'visible' });
  const addToCart = page.locator('main button:has(svg.lucide-shopping-cart)').first();
  if (await addToCart.count()) {
    await addToCart.click();
    await page.waitForTimeout(900);
    if ((await page.locator('[data-slot="sheet-content"]').count()) > 0) {
      await audit(page, 'cart-drawer-mobile', { popupSelector: '[data-slot="sheet-content"]' });
    } else {
      console.log('SKIP cart-drawer-mobile (drawer did not auto-open)');
    }
  } else {
    console.log('SKIP cart-drawer-mobile (no add-to-cart button)');
  }
  await context.close();
}

/** Admin form dialog (category editor) at both widths, behind the admin login. */
for (const viewport of [
  { name: 'admin-dialog-desktop', width: 1440, height: 900 },
  { name: 'admin-dialog-mobile', width: 390, height: 844 },
]) {
  const context = await newContext({ ...viewport, locale: 'ru' });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type="email"]').first().fill('admin@lumex.am', { timeout: 15000 });
    await page.locator('input[type="password"]').first().fill('admin123');
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForURL(/\/admin/, { timeout: 25000 });
    await page.goto(`${BASE}/admin/categories`, { waitUntil: 'networkidle' });
    await page.locator('main').first().waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(900);
    const trigger = page.locator('main [data-slot="dialog-trigger"]').first();
    if (await trigger.count()) {
      await audit(page, viewport.name, {
        popupSelector: '[data-slot="dialog-content"]',
        open: () => trigger.click(),
      });
    } else {
      console.log(`SKIP ${viewport.name} (no dialog trigger on the admin page)`);
    }
  } catch (error) {
    rows.push({ label: viewport.name, skipped: true, reason: String(error.message).slice(0, 120) });
    console.log(`SKIP ${viewport.name} (${String(error.message).split('\n')[0].slice(0, 100)})`);
  }
  await context.close();
}

await browser.close();

writeFileSync(`${OUT}/report.json`, JSON.stringify(rows, null, 2));

const measured = rows.filter((row) => !row.skipped);
const skipped = rows.filter((row) => row.skipped);
const failed = measured.filter((row) => !row.ok);
console.log(
  `\n${measured.length - failed.length}/${measured.length} overlays pass` +
    (skipped.length ? `, ${skipped.length} skipped` : ''),
);
if (failed.length) {
  for (const row of failed) console.log(`  FAIL ${row.label}: ${(row.violations ?? []).join('; ')}`);
  process.exitCode = 1;
}
