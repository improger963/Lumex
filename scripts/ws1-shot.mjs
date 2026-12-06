/**
 * Ad-hoc close-up capture for Workstream 1 visual review.
 *   node scripts/ws1-shot.mjs --path=/ --lang=hy --width=390 --height=844
 *        [--y=0] [--scale=2] [--out=docs/ux/ws1/zoom.png] [--full] [--sel=css]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value];
  }),
);
const BASE = args.get('base') || 'http://127.0.0.1:3000';
const width = Number(args.get('width') || 390);
const height = Number(args.get('height') || 844);
const lang = args.get('lang') || 'hy';
const y = Number(args.get('y') || 0);
const scale = Number(args.get('scale') || 1);
const out = resolve(args.get('out') || `docs/ux/ws1/zoom-${width}.png`);
mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: scale,
  reducedMotion: 'reduce',
});
await context.addInitScript((l) => {
  window.localStorage.setItem('lumex_lang', l);
  window.localStorage.setItem('lumex_cookie_consent', 'accepted');
}, lang);
const page = await context.newPage();
await page.goto(`${BASE}${args.get('path') || '/'}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
if (y) {
  await page.evaluate((top) => window.scrollTo(0, top), y);
  await page.waitForTimeout(500);
}
const sel = args.get('sel');
if (sel) {
  await page.locator(sel).first().screenshot({ path: out });
} else {
  await page.screenshot({ path: out, fullPage: args.has('full') });
}
const metrics = await page.evaluate(() => {
  const rect = (el) => (el ? (({ x, y, width, height }) => ({ x, y, w: Math.round(width), h: Math.round(height) }))(el.getBoundingClientRect()) : null);
  const nav = document.querySelector('nav[aria-label]');
  const hero = document.querySelector('main h1');
  const cta = document.querySelector('main a[href="/catalog"], main a[href^="/category/"]');
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    nav: rect(nav),
    navBottom: nav ? Math.round(nav.getBoundingClientRect().bottom) : null,
    navDetail: nav
      ? {
          pad: getComputedStyle(nav).padding,
          inner: (() => {
            const d = nav.firstElementChild;
            if (!d) return null;
            const item = d.firstElementChild;
            const label = item?.querySelector('span:last-child');
            return {
              d: rect(d),
              item: rect(item),
              label: rect(label),
              labelLine: label ? getComputedStyle(label).lineHeight : null,
              itemGap: item ? getComputedStyle(item).rowGap : null,
              itemClass: item ? String(item.className) : null,
            };
          })(),
        }
      : null,
    h1: rect(hero),
    h1Font: hero ? getComputedStyle(hero).fontSize : null,
    cta: rect(cta),
    fixed: [...document.querySelectorAll('body *')]
      .filter((n) => getComputedStyle(n).position === 'fixed')
      .map((n) => ({ tag: n.tagName.toLowerCase(), cls: String(n.className).slice(0, 80), ...rect(n) })),
  };
});
console.log(JSON.stringify(metrics, null, 1));
await browser.close();