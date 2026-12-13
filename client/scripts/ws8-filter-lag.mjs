/**
 * WS08 diagnostic — after a delivery-filter click the address bar changes
 * immediately but the rendered radio can stay on the previous value. When the
 * rendered value is already the one the next click targets, that click is a
 * no-op and `waitForURL` never resolves (run-delivery-e2e.mjs#426).
 *
 * Measures, per click: the URL, the rendered radio value and how long the
 * rendered value takes to catch up (React Router commits navigations inside a
 * transition, so a slow render leaves the UI behind the address bar), plus the
 * long-task time observed while it catches up.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const PORT = 4195;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OPTIONS = ['today', 'tomorrow', 'upto3', 'upto7'];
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
  await page.addInitScript(() => {
    window.__longTasks = [];
    if (typeof PerformanceObserver === 'undefined') return;
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__longTasks.push(Math.round(entry.duration));
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
    } catch {
      /* unsupported */
    }
  });

  await page.goto(`${BASE_URL}/catalog?pageSize=48`, { waitUntil: 'networkidle' });
  await page.waitForFunction(
    () => document.querySelectorAll('main article a[href^="/product/"]').length > 0,
    undefined,
    { timeout: 90000, polling: 400 },
  );

  const readState = () =>
    page.evaluate(() => {
      const checked = Array.from(document.querySelectorAll('[data-testid^="delivery-filter-"]'))
        .filter((node) => node.getAttribute('aria-checked') === 'true' || node.checked)
        .map((node) => node.getAttribute('data-testid').replace('delivery-filter-', ''));
      const live = document.querySelector('main p[aria-live="polite"]');
      return {
        url: window.location.search,
        checked,
        live: (live?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40),
      };
    });

  console.log(JSON.stringify({ initial: await readState() }));

  for (const option of OPTIONS) {
    await page.evaluate(() => (window.__longTasks.length = 0));
    const started = Date.now();
    await page.locator(`[data-testid="delivery-filter-${option}"]`).click();

    let caughtUpMs = null;
    let state = await readState();
    for (let i = 0; i < 100; i++) {
      await sleep(100);
      state = await readState();
      if (state.checked.length === 1 && state.checked[0] === option) {
        caughtUpMs = Date.now() - started;
        break;
      }
    }
    const longTasks = await page.evaluate(() => window.__longTasks.slice());

    console.log(
      JSON.stringify({
        clicked: option,
        caughtUpMs,
        state,
        longTaskCount: longTasks.length,
        longTaskTotalMs: longTasks.reduce((sum, value) => sum + value, 0),
        longTaskMaxMs: longTasks.length ? Math.max(...longTasks) : 0,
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
