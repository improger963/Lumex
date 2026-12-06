/**
 * WS0.3 — Admin task-time baseline.
 *
 * Measures the time-to-ready and click count for the ten operator jobs named in
 * docs/admin-master/AUDIT.md, against a production build served by `vite
 * preview`. Each job starts from a cold navigation so the number reflects what
 * an operator actually waits for when they jump straight into the screen.
 *
 * The measurement is deliberately at the "job entry screen is usable" boundary
 * (first impression + time to interactive). Full multi-step workflow proofs live
 * in `scripts/run-e2e.mjs`; this file exists to prove there is no regression in
 * how fast a job can be *started* and to give later runs a comparable number.
 *
 * Usage:
 *   npx vite build
 *   node scripts/measure-admin-jobs.mjs [--out=docs/admin-master/baseline.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const BASE_URL = 'http://127.0.0.1:4187';
const outArg = process.argv.find((a) => a.startsWith('--out='));
const OUT_FILE = path.resolve(
  outArg ? outArg.slice('--out='.length) : 'docs/admin-master/baseline.json',
);
const ADMIN_EMAIL = 'admin@lumex.am';
const ADMIN_PASSWORD = 'admin123';

/** The ten jobs from the audit, each mapped to its entry screen. */
const JOBS = [
  { id: 'job1-new-order-to-shipped', route: '/admin/orders?status=new', label: 'New order → shipped' },
  { id: 'job2-change-one-price', route: '/admin/products', label: 'Change one price' },
  { id: 'job3-stock-20-products', route: '/admin/inventory', label: 'Stock for 20 products' },
  { id: 'job4-answer-chat', route: '/admin/chats', label: 'Answer a chat' },
  { id: 'job5-find-order-by-phone', route: '/admin/orders', label: 'Find order by phone' },
  { id: 'job6-add-product', route: '/admin/products/new', label: 'Add a product' },
  { id: 'job7-reimport-price-list', route: '/admin/products?import=1', label: 'Re-import price list' },
  { id: 'job8-publish-banner', route: '/admin/content/banners', label: 'Publish a banner' },
  { id: 'job9-edit-hero-text', route: '/admin/content/home', label: 'Edit hero text' },
  { id: 'job10-add-faq-item', route: '/admin/content/faq', label: 'Add a FAQ item' },
];

async function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Preview server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function login(page) {
  await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#admin-email', ADMIN_EMAIL);
  await page.fill('#admin-password', ADMIN_PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/admin(\/)?$/, { timeout: 30000 });
}

async function measureJob(page, job) {
  const started = Date.now();
  await page.goto(`${BASE_URL}${job.route}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('main h1', { state: 'visible', timeout: 30000 });
  const readyMs = Date.now() - started;

  const metrics = await page.evaluate(() => ({
    clicks: window.__lumexClickCount ?? 0,
    domNodes: document.querySelectorAll('*').length,
    forms: document.querySelectorAll('form').length,
    interactive: document.querySelectorAll('button, a[href], input, select, textarea').length,
  }));

  return {
    id: job.id,
    label: job.label,
    route: job.route,
    readyMs,
    ...metrics,
  };
}

async function main() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run `npx vite build` first.');
  }
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

  const server = spawn(
    process.execPath,
    [
      'node_modules/vite/bin/vite.js',
      'preview',
      '--port',
      '4187',
      '--strictPort',
      '--host',
      '127.0.0.1',
      '--bypass-lock',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );

  const executablePath = resolveExecutablePath();
  let browser;
  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    await page.addInitScript(() => {
      window.__lumexClickCount = 0;
      window.localStorage.setItem('lumex_lang', 'hy');
      window.localStorage.setItem('lumex_cookie_consent', 'accepted');
      document.addEventListener(
        'click',
        () => {
          window.__lumexClickCount += 1;
        },
        true,
      );
    });

    await login(page);

    const results = [];
    for (const job of JOBS) {
      // Reset the click counter per job so counts are per-job, not cumulative.
      await page.evaluate(() => {
        window.__lumexClickCount = 0;
      });
      results.push(await measureJob(page, job));
    }

    await context.close();

    const totalMs = results.reduce((sum, job) => sum + job.readyMs, 0);
    const report = {
      generatedAt: new Date().toISOString(),
      baseUrl: BASE_URL,
      viewport: '1280x800',
      locale: 'hy',
      methodology:
        'Cold navigation to each job entry screen; ready = first <main> heading visible after network idle. ' +
        'clicks = document-level click events captured while the screen became ready. ' +
        'Full workflow proofs are covered by scripts/run-e2e.mjs.',
      totals: {
        jobs: results.length,
        totalMs,
        averageReadyMs: Math.round(totalMs / results.length),
        slowestJob: results.reduce((slowest, job) => (job.readyMs > slowest.readyMs ? job : slowest)).id,
      },
      jobs: results,
    };

    fs.writeFileSync(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Baseline written to ${OUT_FILE}`);
    console.table(
      results.map((job) => ({
        job: job.id,
        readyMs: job.readyMs,
        clicks: job.clicks,
        interactive: job.interactive,
      })),
    );
  } finally {
    if (browser) await browser.close();
    try {
      if (server.pid) process.kill(-server.pid, 'SIGTERM');
    } catch {
      server.kill('SIGTERM');
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
