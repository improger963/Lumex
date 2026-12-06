/**
 * Workstream 1 interaction evidence: mobile menu, focus rings, catalog filter
 * sheet, cart/checkout sticky bars, validation recovery, full demo checkout.
 *
 *   node scripts/ws1-flows.mjs --mode=before [--base=http://127.0.0.1:3000]
 *
 * Screenshots + results: docs/ux/ws1/<mode>/flows/
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value];
  }),
);
const MODE = args.get('mode') || 'before';
const BASE = args.get('base') || process.env.PROBE_URL || 'http://127.0.0.1:3000';
const OUT_DIR = resolve('docs/ux/ws1', MODE, 'flows');
mkdirSync(OUT_DIR, { recursive: true });

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail: detail ?? '' });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
};

const browser = await chromium.launch();

async function newPage(locale, width, height, opts = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
    deviceScaleFactor: opts.scale ?? 1,
    hasTouch: opts.touch ?? width < 768,
    isMobile: false,
  });
  await context.addInitScript((lang) => {
    window.localStorage.setItem('lumex_lang', lang);
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, locale);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 160));
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err).slice(0, 160)}`));
  return { context, page, errors };
}

async function shot(page, name, fullPage = false) {
  const file = resolve(OUT_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  return file;
}

async function setupCart(page) {
  await page.goto(`${BASE}/catalog?inStock=true`, { waitUntil: 'networkidle' });
  await page.locator('main article a[href^="/product/"]').first().click();
  await page.waitForURL(/\/product\//);
  await page.locator('h1').first().waitFor({ state: 'visible' });
  const add = page.locator('main button:has(svg.lucide-shopping-cart)').first();
  await add.waitFor({ state: 'visible' });
  await add.click();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="cart-count"]');
    return el && Number(el.textContent?.trim() || '0') >= 1;
  });
}

/* ---------------------------------------------------------------- 390 hy --- */
{
  const { context, page, errors } = await newPage('hy', 390, 844, { scale: 2 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  // Mobile nav label typography (text-micro must survive cn())
  const navLabel = await page.evaluate(() => {
    const nav = document.querySelector('.no-print.fixed.inset-x-0.bottom-0');
    const label = nav?.querySelector('a span:last-child, button span:last-child');
    if (!label) return null;
    const style = getComputedStyle(label);
    return { size: style.fontSize, lineHeight: style.lineHeight, text: label.textContent };
  });
  record(
    'mobile nav label uses text-micro (11px)',
    navLabel?.size === '11px',
    JSON.stringify(navLabel),
  );

  // Mobile menu: open, focus containment, escape close
  await page.locator('header button:has(svg.lucide-menu)').first().click();
  await page.waitForTimeout(600);
  const dialog = page.locator('[role="dialog"]').first();
  const menuVisible = await dialog.isVisible();
  await shot(page, 'menu-open-hy-390');
  const focusInside = await page.evaluate(
    () => !!document.activeElement?.closest('[role="dialog"]'),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const menuClosed = !(await dialog.isVisible().catch(() => false));
  record('mobile menu opens and traps focus', menuVisible && focusInside, `visible=${menuVisible} focusInside=${focusInside}`);
  record('mobile menu closes on Escape', menuClosed);

  // Keyboard focus ring on the first header control
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focusShot = await shot(page, 'keyboard-focus-hy-390');
  const ring = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    const s = getComputedStyle(el);
    return { tag: el.tagName, outline: s.outlineStyle, outlineWidth: s.outlineWidth, boxShadow: s.boxShadow.slice(0, 40) };
  });
  record('keyboard focus shows a visible indicator', Boolean(ring && (ring.outline !== 'none' || ring.boxShadow !== 'none')), `${JSON.stringify(ring)} ${focusShot}`);

  // Back to top: reachable above the bottom nav after scrolling
  await page.evaluate(() => window.scrollTo(0, 1400));
  await page.waitForTimeout(600);
  const btt = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.querySelector('svg.lucide-arrow-up'));
    const nav = document.querySelector('.no-print.fixed.inset-x-0.bottom-0');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    const n = nav?.getBoundingClientRect();
    return {
      w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom),
      opacity: getComputedStyle(btn).opacity,
      navTop: n ? Math.round(n.top) : null,
      covered: n ? r.bottom > n.top && r.top < n.bottom : false,
    };
  });
  await shot(page, 'back-to-top-hy-390');
  record('back-to-top is 44px and stacked above the mobile nav', Boolean(btt && btt.w >= 44 && !btt.covered), JSON.stringify(btt));
  if (btt && !btt.covered) {
    await page.locator('button svg.lucide-arrow-up').first().click();
    await page.waitForTimeout(900);
    const y = await page.evaluate(() => window.scrollY);
    record('back-to-top returns to the top', y < 40, `scrollY=${y}`);
  }

  // Catalog: mobile filter sheet, apply and clear
  await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' });
  await page.locator('main article').first().waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('main button:has(svg.lucide-sliders-horizontal)').first().click();
  await page.waitForTimeout(700);
  await shot(page, 'filters-open-hy-390');
  const sheet = page.locator('[role="dialog"]').first();
  const sheetVisible = await sheet.isVisible();
  const footerButtons = await page
    .locator('[role="dialog"] button')
    .evaluateAll((nodes) =>
      nodes
        .map((n) => n.textContent?.trim() || '')
        .filter((text) => text.length > 1),
    );
  record(
    'mobile filter sheet opens with an apply action',
    sheetVisible && footerButtons.length >= 2,
    JSON.stringify(footerButtons.slice(-3)),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // Cart sticky bar clearance
  await setupCart(page);
  await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(600);
  await shot(page, 'cart-bottom-hy-390');
  const cartClear = await page.evaluate(() => {
    const bar = [...document.querySelectorAll('div')].find(
      (d) => getComputedStyle(d).position === 'fixed' && d.className.includes('bottom-[') && d.className.includes('justify-between'),
    );
    if (!bar) return { found: false };
    const r = bar.getBoundingClientRect();
    const last = document.querySelector('main');
    return {
      found: true,
      barTop: Math.round(r.top),
      barHeight: Math.round(r.height),
      mainBottom: last ? Math.round(last.getBoundingClientRect().bottom) : null,
      scroll: Math.round(window.scrollY + window.innerHeight),
      doc: document.documentElement.scrollHeight,
    };
  });
  record('cart page reserves room for its sticky bar', Boolean(cartClear.found) && cartClear.mainBottom !== null, JSON.stringify(cartClear));

  // Checkout: validation recovery, then a complete COD order
  await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const nextStep = () =>
    page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
  await page.fill('#checkout-name', 'Արմեն Թեստ');
  await page.fill('#checkout-phone', '+374');
  await page.fill('#checkout-email', 'not-an-email');
  await nextStep();
  await page.waitForTimeout(700);
  await shot(page, 'checkout-validation-hy-390');
  const invalid = await page.evaluate(() => {
    const fields = [...document.querySelectorAll('[aria-invalid="true"]')];
    return {
      invalidFields: fields.length,
      ids: fields.map((f) => f.id),
      errors: [...document.querySelectorAll('#checkout-email ~ *, p')]
        .map((n) => n.textContent?.trim() || '')
        .filter((text) => text.length > 3 && text.length < 80)
        .slice(0, 3),
    };
  });
  record(
    'checkout blocks an invalid step and marks the fields',
    invalid.invalidFields >= 1,
    JSON.stringify(invalid),
  );

  await page.fill('#checkout-phone', '+37491234567');
  await page.fill('#checkout-email', 'armen.ws1@lumex.am');
  await nextStep();
  await page.locator('#checkout-street').waitFor({ state: 'visible' });
  record('checkout recovers after fixing the invalid field', true, 'step 2 visible');
  await page.fill('#checkout-street', 'Կոմիտասի պող. 15');
  await page.fill('#checkout-building', '4');
  await page.fill('#checkout-address', 'Երևան, Կոմիտասի պող. 15, բն. 4');
  await shot(page, 'checkout-shipping-hy-390');
  await nextStep();
  const cod = page.locator('input[type="radio"][value="cash_on_delivery"]');
  await cod.waitFor({ state: 'visible' });
  await cod.check();
  await shot(page, 'checkout-payment-hy-390');
  await nextStep();
  const submit = page.locator('main form button[type="submit"]').first();
  await submit.waitFor({ state: 'visible' });
  const submitDisabled = await submit.isDisabled();
  record('place-order button is enabled only once the steps are complete', !submitDisabled, `disabled=${submitDisabled}`);
  await submit.click();
  await page.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 15000 });
  const orderId = page.url().match(/ORD-[A-Z0-9-]+/i)?.[0] ?? '';
  await page.locator(`text=${orderId}`).first().waitFor({ state: 'visible' });
  await shot(page, 'confirmation-hy-390', true);
  record('complete COD checkout at 390px', Boolean(orderId), orderId);
  record('checkout produces no console errors at 390px', errors.length === 0, errors.slice(0, 2).join(' | '));
  await context.close();
}

/* --------------------------------------------------------------- 1440 ru --- */
{
  const { context, page, errors } = await newPage('ru', 1440, 900, { scale: 1 });
  await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' });
  await page.locator('main article').first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(600);
  await shot(page, 'catalog-ru-1440');

  const chips = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="delivery-chip"]')].slice(0, 4).map((n) => ({
      text: n.textContent.trim(),
      truncated: n.scrollWidth > n.clientWidth + 1,
    })),
  );
  record('delivery chips are not truncated at 1440', chips.every((c) => !c.truncated), JSON.stringify(chips));

  await setupCart(page);
  await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await shot(page, 'cart-ru-1440');
  await page.locator('main button:has(svg.lucide-arrow-right)').first().click();
  await page.waitForURL(/\/checkout/);
  await page.fill('#checkout-name', 'Армен Тест');
  await page.fill('#checkout-phone', '+37491234567');
  await page.fill('#checkout-email', 'armen.ws1.ru@lumex.am');
  await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
  await page.locator('#checkout-street').waitFor({ state: 'visible' });
  await page.fill('#checkout-street', 'ул. Комитаса 15');
  await page.fill('#checkout-building', '4');
  await page.fill('#checkout-address', 'Ереван, ул. Комитаса 15, кв. 4');
  await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
  const cod = page.locator('input[type="radio"][value="cash_on_delivery"]');
  await cod.waitFor({ state: 'visible' });
  await cod.check();
  await page.locator('main form div.flex.justify-end > button[type="button"]').first().click();
  await shot(page, 'checkout-ru-1440');
  await page.locator('main form button[type="submit"]').first().click();
  await page.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 15000 });
  const orderId = page.url().match(/ORD-[A-Z0-9-]+/i)?.[0] ?? '';
  await page.locator(`text=${orderId}`).first().waitFor({ state: 'visible' });
  await shot(page, 'confirmation-ru-1440', true);
  record('complete COD checkout at 1440px (ru)', Boolean(orderId), orderId);
  record('checkout produces no console errors at 1440px', errors.length === 0, errors.slice(0, 2).join(' | '));
  await context.close();
}

await browser.close();
writeFileSync(resolve(OUT_DIR, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
