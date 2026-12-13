/**
 * Workstream 1 drawer + keyboard audit: cart drawer open/Escape, keyboard-only
 * checkout step with focus visibility.
 *
 *   node scripts/ws1-drawer.mjs [--mode=after] [--base=http://127.0.0.1:3000]
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value];
  }),
);
const BASE = args.get('base') || 'http://127.0.0.1:3000';
const MODE = args.get('mode') || 'after';
const OUT = `docs/ux/ws1/${MODE}/flows`;
mkdirSync(OUT, { recursive: true });

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: 'hy-AM',
  hasTouch: true,
  reducedMotion: 'reduce',
});
await context.addInitScript(() => {
  localStorage.setItem('lumex_lang', 'hy');
  localStorage.setItem('lumex_cookie_consent', 'accepted');
});
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});

// ------------------------------------------------------------------ cart drawer
await page.goto(`${BASE}/catalog`, { waitUntil: 'networkidle' });
await page.locator('main article a[href^="/product/"]').first().waitFor();
const productHref = await page.locator('main article a[href^="/product/"]').first().getAttribute('href');
await page.goto(`${BASE}${productHref}`, { waitUntil: 'networkidle' });
await page.locator('main h1').first().waitFor();
await page.locator('main button:has(svg.lucide-shopping-cart)').first().click();
await page.waitForTimeout(800);

const cartTrigger = page.locator('[data-sonner-toast] button').first();
if ((await cartTrigger.count()) === 0) {
  check('cart drawer opens from the add-to-cart toast', false, 'no toast action');
} else {
  await cartTrigger.click();
  const dialog = page.locator('[role="dialog"]').first();
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(500);
  const drawer = await dialog.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const buttons = [...el.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { label: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 24), h: Math.round(r.height) };
    });
    return {
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      text: (el.textContent || '').replace(/\s+/g, ' ').slice(0, 80),
      minTarget: buttons.length ? Math.min(...buttons.map((b) => b.h)) : 0,
      buttons: buttons.length,
    };
  });
  check(
    'cart drawer renders on mobile',
    drawer.width > 300 && drawer.height > 400 && drawer.buttons > 1,
    JSON.stringify(drawer),
  );
  await page.screenshot({ path: `${OUT}/cart-drawer-hy-390.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const closed = await page.locator('[role="dialog"]').count();
  check('cart drawer closes on Escape', closed === 0, `dialogs=${closed}`);
}

// --------------------------------------------------------- keyboard checkout
await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
await page.locator('#checkout-name').waitFor();
await page.locator('#checkout-name').click();
const focusOrder = [];
await page.keyboard.type('Կարեն Թեստյան');
for (let i = 0; i < 12; i += 1) {
  await page.keyboard.press('Tab');
  const info = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    const style = getComputedStyle(el);
    return {
      id: el.id || '',
      tag: el.tagName.toLowerCase(),
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
      ring: style.boxShadow.slice(0, 40),
    };
  });
  focusOrder.push(info);
  if (info?.id === 'checkout-phone') break;
}
const phoneStep = focusOrder[focusOrder.length - 1];
check(
  'keyboard focus moves name -> phone with a visible ring',
  phoneStep?.id === 'checkout-phone' &&
    (phoneStep.outline.includes('solid') || phoneStep.ring.includes('rgb')),
  JSON.stringify(phoneStep),
);
await page.keyboard.type('+374 10 000 000');
await page.keyboard.press('Tab');
await page.keyboard.type('karen@example.com');
const beforeAdvance = await page.locator('#checkout-phone').isVisible();
await page.keyboard.press('Tab');
let advanced = false;
let focused = '';
for (let i = 0; i < 10 && !advanced; i += 1) {
  const info = await page.evaluate(() => {
    const el = document.activeElement;
    return el
      ? { tag: el.tagName.toLowerCase(), label: (el.textContent || '').trim().slice(0, 24) }
      : { tag: '', label: '' };
  });
  focused = `${info.tag}:${info.label}`;
  if (info.tag === 'button') {
    await page.keyboard.press('Enter');
    advanced = true;
    break;
  }
  await page.keyboard.press('Tab');
}
await page.waitForTimeout(600);
const step2 = await page.locator('#checkout-name').count();
check(
  'keyboard-only advance leaves step 1',
  advanced && beforeAdvance && step2 === 0,
  `focused=${focused} advanced=${advanced} step1Removed=${step2 === 0}`,
);

check('no console errors', consoleErrors.length === 0, JSON.stringify(consoleErrors.slice(0, 2)));

await browser.close();
writeFileSync(`${OUT}/drawer-keyboard.json`, JSON.stringify(results, null, 2));
const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (passed !== results.length) process.exitCode = 1;
