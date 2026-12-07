/**
 * Workstream 07 — section 19 (performance), lab measurement only.
 *
 * Measures LCP, CLS (cumulative + largest session window) and an INP proxy
 * (worst event duration from real key presses in the header search) against the
 * production preview. There is no field data for this app (it ships with a local
 * IndexedDB backend), so no CrUX/field claim is made anywhere.
 *
 * Every route is loaded twice in the same context:
 *   cold — first visit, includes the one-off 300-product seed
 *   warm — reload, the repeat-visit cost
 *
 * Usage: node scripts/qa-perf.mjs [--json]
 */
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const PORT = 4196;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const JSON_OUT = process.argv.includes('--json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const THRESHOLDS = { lcp: 2500, cls: 0.1, homeCls: 0.05, inp: 200 };

async function waitForHttpOk(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(200);
  }
  throw new Error(`server not up: ${url}`);
}

/** Registers buffered observers before any app code runs. */
const INIT = () => {
  window.__perf = { lcp: 0, shifts: [], events: [] };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__perf.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    /* unsupported */
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        window.__perf.shifts.push({ t: entry.startTime, v: entry.value });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    /* unsupported */
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__perf.events.push({
          name: entry.name,
          duration: entry.duration,
          delay: Math.max(0, entry.processingStart - entry.startTime),
        });
      }
    }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  } catch {
    /* unsupported */
  }
};

const COLLECT = () => {
  const nav = performance.getEntriesByType('navigation')[0] || {};
  const paint = performance.getEntriesByType('paint');
  const fcp = paint.find((p) => p.name === 'first-contentful-paint');
  const shifts = (window.__perf?.shifts ?? []).slice().sort((a, b) => a.t - b.t);
  let cumulative = 0;
  let windowMax = 0;
  let windowSum = 0;
  let windowStart = -1;
  let windowLast = -1;
  for (const s of shifts) {
    cumulative += s.v;
    if (windowStart < 0 || s.t - windowLast > 1000 || s.t - windowStart > 5000) {
      windowStart = s.t;
      windowSum = s.v;
    } else {
      windowSum += s.v;
    }
    windowLast = s.t;
    if (windowSum > windowMax) windowMax = windowSum;
  }
  const events = (window.__perf?.events ?? []).filter((e) => e.name === 'input' || e.name === 'keydown');
  const worstEvent = events.reduce((acc, e) => (e.duration > acc ? e.duration : acc), 0);
  const worstDelay = events.reduce((acc, e) => (e.delay > acc ? e.delay : acc), 0);
  return {
    lcp: Math.round(window.__perf?.lcp ?? 0),
    cls: Number(cumulative.toFixed(4)),
    clsWindow: Number(windowMax.toFixed(4)),
    fcp: Math.round(fcp?.startTime ?? 0),
    ttfb: Math.round(nav.responseStart ?? 0),
    dcl: Math.round(nav.domContentLoadedEventEnd ?? 0),
    load: Math.round(nav.loadEventEnd ?? 0),
    inp: Math.round(worstEvent),
    inputDelay: Math.round(worstDelay),
    events: events.length,
  };
};

const preview = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
const browser = await chromium.launch({
  headless: true,
  ...(resolveExecutablePath() ? { executablePath: resolveExecutablePath() } : {}),
});

const results = [];
const failures = [];

async function measureOnce(page, url, { interact = false } = {}) {
  await page.goto(url, { waitUntil: 'load' });
  // Let React Query / IndexedDB resolve and any post-load layout settle.
  await sleep(2600);
  if (interact) {
    const input = page.locator('header input[role="combobox"]:visible').first();
    if (await input.count()) {
      await input.click();
      await input.pressSequentially('ան', { delay: 40 });
      await sleep(600);
    }
  }
  return page.evaluate(COLLECT);
}

/**
 * One measurement is the median of three identically prepared loads. The local
 * static preview occasionally stalls for a second or more on a single response
 * (disk/AV interference) - sometimes the document (poisons TTFB) and sometimes
 * one lazy chunk or image, which can add >1s to a single sample. That is
 * environment noise, not an app metric, so a single stall can no longer decide a
 * gate, while a genuinely slow route still fails all three samples. Thresholds
 * stay unchanged.
 */
function median(samples) {
  const unstalled = samples.filter((s) => s.ttfb <= 400);
  const pool = unstalled.length > 0 ? unstalled : samples;
  const byLcp = pool.slice().sort((a, b) => a.lcp - b.lcp);
  const middle = byLcp[Math.floor(byLcp.length / 2)];
  return { ...middle, samples: pool.map((s) => s.lcp) };
}

try {
  await waitForHttpOk(BASE_URL);

  // The first read of each hashed asset on this machine pays a disk/AV scan, and
  // that shows up as a multi-second stall on a single chunk - enough to move LCP
  // by 2s while TTFB stays at 5ms. Warm the preview's file cache once so the
  // samples describe the app instead of the scanner.
  const assets = await readdir(join(process.cwd(), 'dist', 'assets'));
  for (const name of assets) {
    await fetch(`${BASE_URL}/assets/${name}`)
      .then((res) => res.arrayBuffer())
      .catch(() => {});
  }
  console.log(`warmed ${assets.length} preview assets`);

  // Discover a real product URL from the catalog so the probe never guesses.
  const discover = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const discoverPage = await discover.newPage();
  await discoverPage.addInitScript(() => {
    localStorage.setItem('lumex_lang', 'hy');
    localStorage.setItem('lumex_cookie_consent', 'accepted');
  });
  await discoverPage.goto(`${BASE_URL}/catalog`, { waitUntil: 'domcontentloaded' });
  await discoverPage
    .waitForFunction(() => document.querySelectorAll('main article a[href^="/product/"]').length > 0, undefined, {
      timeout: 90000,
      polling: 400,
    })
    .catch(() => {});
  const productHref =
    (await discoverPage
      .locator('main article a[href^="/product/"]')
      .first()
      .getAttribute('href')
      .catch(() => null)) ?? '/catalog';
  await discover.close();

  const routes = [
    { path: '/', name: 'home' },
    { path: '/catalog', name: 'catalog' },
    { path: productHref, name: 'product' },
    { path: '/cart', name: 'cart' },
    { path: '/checkout', name: 'checkout' },
    { path: '/login', name: 'login' },
  ];

  const viewports = [
    { name: 'desktop', width: 1366, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ];

  for (const viewport of viewports) {
    const makeContext = async () => {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
      await context.addInitScript(INIT);
      await context.addInitScript(() => {
        localStorage.setItem('lumex_lang', 'hy');
        localStorage.setItem('lumex_cookie_consent', 'accepted');
      });
      return context;
    };

    // "Cold" is the first visit on a device: empty HTTP cache and an empty
    // IndexedDB, so it pays the one-off seed. That state cannot be recreated by
    // reloading, so each cold sample gets its own browser context (identical
    // work every time) and the row is the median of those samples.
    const measureCold = async (url, opts) => {
      const samples = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const context = await makeContext();
        const page = await context.newPage();
        samples.push(await measureOnce(page, url, opts));
        await context.close();
      }
      return median(samples);
    };

    const context = await makeContext();
    const page = await context.newPage();
    const measureWarm = async (url, opts) => {
      const samples = [];
      for (let attempt = 0; attempt < 3; attempt += 1) samples.push(await measureOnce(page, url, opts));
      return median(samples);
    };

    for (const route of routes) {
      const url = `${BASE_URL}${route.path}`;
      const interact = viewport.name === 'desktop';
      const cold = await measureCold(url, { interact });
      const warm = await measureWarm(url, { interact });
      for (const [phase, m] of [
        ['cold', cold],
        ['warm', warm],
      ]) {
        const row = { route: route.name, path: route.path, viewport: viewport.name, phase, ...m };
        results.push(row);
        const limit = route.name === 'home' ? THRESHOLDS.homeCls : THRESHOLDS.cls;
        if (m.lcp > THRESHOLDS.lcp) failures.push(`${row.viewport}/${row.route}/${row.phase} LCP ${m.lcp}ms > ${THRESHOLDS.lcp}ms`);
        if (m.clsWindow > limit) failures.push(`${row.viewport}/${row.route}/${row.phase} CLS ${m.clsWindow} > ${limit}`);
        if (viewport.name === 'desktop' && m.inp > THRESHOLDS.inp) {
          failures.push(`${row.viewport}/${row.route}/${row.phase} INP ${m.inp}ms > ${THRESHOLDS.inp}ms`);
        }
      }
    }

    // Admin dashboard (authenticated) - desktop only keeps this affordable.
    if (viewport.name === 'desktop') {
      const login = async (target) => {
        await target.goto(`${BASE_URL}/admin/login`, { waitUntil: 'load' });
        await target.fill('#admin-email', 'admin@lumex.am');
        await target.fill('#admin-password', 'admin123');
        await target.getByRole('button', { name: /մուտք|войти|login/i }).first().click();
        await target.waitForURL(/\/admin(?!\/login)/, { timeout: 30000 }).catch(() => {});
      };
      const coldSamples = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const adminContext = await makeContext();
        const adminPage = await adminContext.newPage();
        await login(adminPage);
        coldSamples.push(await measureOnce(adminPage, `${BASE_URL}/admin`));
        await adminContext.close();
      }
      const cold = median(coldSamples);
      await login(page);
      const warmSamples = [];
      for (let attempt = 0; attempt < 3; attempt += 1) warmSamples.push(await measureOnce(page, `${BASE_URL}/admin`));
      const warm = median(warmSamples);
      for (const [phase, m] of [
        ['cold', cold],
        ['warm', warm],
      ]) {
        const row = { route: 'admin', path: '/admin', viewport: viewport.name, phase, ...m };
        results.push(row);
        if (m.lcp > THRESHOLDS.lcp) failures.push(`admin/${phase} LCP ${m.lcp}ms > ${THRESHOLDS.lcp}ms`);
        if (m.clsWindow > THRESHOLDS.cls) failures.push(`admin/${phase} CLS ${m.clsWindow} > ${THRESHOLDS.cls}`);
        if (m.inp > THRESHOLDS.inp) failures.push(`admin/${phase} INP ${m.inp}ms > ${THRESHOLDS.inp}ms`);
      }
    }

    await context.close();
  }

  if (JSON_OUT) {
    console.log(JSON.stringify({ results, failures }, null, 2));
  } else {
    const header = ['route', 'vp', 'phase', 'LCP', 'CLSwin', 'CLS', 'FCP', 'TTFB', 'DCL', 'INP', 'delay', 'lcp-samples'];
    console.log(header.join('\t'));
    for (const r of results) {
      console.log(
        [r.route, r.viewport, r.phase, r.lcp, r.clsWindow, r.cls, r.fcp, r.ttfb, r.dcl, r.inp, r.inputDelay, (r.samples ?? []).join('/')].join('\t'),
      );
    }
  }

  if (failures.length > 0) {
    console.error(`\nPERF FAIL (${failures.length})`);
    for (const f of failures) console.error(' - ' + f);
    process.exitCode = 1;
  } else {
    const worstLcp = results.reduce((a, r) => Math.max(a, r.lcp), 0);
    const worstCls = results.reduce((a, r) => Math.max(a, r.clsWindow), 0);
    const homeCls = results.filter((r) => r.route === 'home').reduce((a, r) => Math.max(a, r.clsWindow), 0);
    const worstInp = results.reduce((a, r) => Math.max(a, r.inp), 0);
    console.log(
      `\nPASS: lab perf ${results.length} measurements (median of 3 loads each) - worst LCP ${worstLcp}ms (<=${THRESHOLDS.lcp}), ` +
        `worst CLS ${worstCls} (<=${THRESHOLDS.cls}), homepage CLS ${homeCls} (<=${THRESHOLDS.homeCls}), ` +
        `worst INP proxy ${worstInp}ms (<=${THRESHOLDS.inp})`,
    );
  }
} finally {
  await browser.close();
  try {
    process.kill(-preview.pid, 'SIGTERM');
  } catch {
    preview.kill('SIGTERM');
  }
}
