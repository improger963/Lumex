/**
 * Art-direction QA capture for the homepage hero.
 *
 * Walks every live campaign slide at a desktop and a phone viewport and writes
 * one screenshot per slide to `docs/ux/art/`, so artwork, focal framing, copy
 * placement, scrim contrast and the missing-artwork fallback can be reviewed
 * side by side after a master or a token changes.
 *
 * Requires a running dev server (`npm run dev`) and Playwright's Chromium.
 * Base URL can be overridden: `LUMEX_BASE_URL=http://127.0.0.1:5173 node scripts/qa-hero-art.mjs`.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.LUMEX_BASE_URL ?? 'http://127.0.0.1:3000';
const OUT = 'docs/ux/art';
const BREAKPOINTS = [
  { label: 'desktop', width: 1440, height: 900 },
  { label: 'mobile', width: 390, height: 844 },
];
const MAX_SLIDES = 6;

mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
let captured = 0;

for (const { label, width, height } of BREAKPOINTS) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    // Motion is frozen so a capture never lands mid-transition.
    reducedMotion: 'reduce',
  });
  await context.addInitScript(() => {
    window.localStorage.setItem('lumex_lang', 'hy');
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  });

  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  const hero = page.locator('section[aria-roledescription]').first();
  const next = page.getByRole('button', { name: /Հաջորդ|Следующая/i }).first();
  const total = Math.min(await hero.locator('[role="group"]').count(), MAX_SLIDES);

  for (let index = 0; index < total; index += 1) {
    await hero.screenshot({ path: `${OUT}/slide-${index + 1}-${label}.png` });
    captured += 1;
    if (index < total - 1) {
      await next.click();
      await page.waitForTimeout(900);
    }
  }

  await context.close();
}

await browser.close();
console.log(`captured ${captured} hero frames into ${OUT}/`);
