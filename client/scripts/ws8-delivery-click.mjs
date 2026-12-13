/**
 * WS08 diagnostic — why does the 5th delivery-filter click (tomorrow, after
 * today -> tomorrow -> upto3 -> upto7) leave the URL untouched, making
 * run-delivery-e2e.mjs#426 time out on waitForURL?
 *
 * Reproduces the harness sequence and reports, per click: the URL, the radio
 * group's checked value, whether the tested radio is enabled, and any console
 * errors. Not a gate — evidence only.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const PORT = 4196;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OPTIONS = ['today', 'tomorrow', 'upto3', 'upto7', 'tomorrow', 'today', 'tomorrow'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const preview = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
);

let browser;
try {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(BASE_URL);
      if (res.ok) break;
    } catch {
      /* retry */
    }
    await sleep(200);
  }

  browser = await chromium.launch({
    headless: true,
    ...(resolveExecutablePath() ? { executablePath: resolveExecutablePath() } : {}),
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

  await page.goto(`${BASE_URL}/catalog?pageSize=48`, { waitUntil: 'networkidle' });
  await page.locator('main article').first().waitFor({ state: 'visible', timeout: 30000 });

  for (const option of OPTIONS) {
    const chip = page.locator(`[data-testid="delivery-filter-${option}"]`);
    const before = page.url();
    const meta = await page.evaluate((value) => {
      const input = document.querySelector(`[data-testid="delivery-filter-${value}"]`);
      const radios = Array.from(document.querySelectorAll('[data-testid^="delivery-filter-"]'));
      return {
        count: radios.length,
        checkedValues: radios
          .filter((r) => r.checked || r.getAttribute('aria-checked') === 'true' || r.dataset.state === 'checked')
          .map((r) => `${r.getAttribute('data-testid')}:${r.checked ? 'checked' : r.getAttribute('aria-checked') ?? r.dataset.state}`),
        targetDisabled: input ? input.disabled : null,
        targetAriaDisabled: input ? input.getAttribute('aria-disabled') : null,
        targetBox: input ? JSON.stringify(input.getBoundingClientRect()) : null,
      };
    }, option);

    await chip.click();
    let after = before;
    for (let i = 0; i < 20; i++) {
      await sleep(250);
      after = page.url();
      if (after !== before) break;
    }
    const changed = after !== before;
    console.log(
      JSON.stringify({
        option,
        changed,
        before,
        after,
        stateBefore: meta,
        cards: await page.locator('main article').count(),
        consoleErrors: consoleErrors.splice(0).slice(0, 3),
      }),
    );
  }

  await context.close();
} finally {
  if (browser) await browser.close();
  try {
    if (preview.pid) process.kill(-preview.pid, 'SIGTERM');
  } catch {
    preview.kill('SIGTERM');
  }
}
