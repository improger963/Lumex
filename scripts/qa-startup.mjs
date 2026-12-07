/**
 * Workstream 08 — startup critical-path attribution (§01, §13).
 *
 * `qa-perf.mjs` answers "how fast is the largest paint"; this harness answers
 * "where did the time go". It records, per load:
 *
 *   ttfb / fcp / lcp / cls           standard paint metrics
 *   seed:start  seed:end             IndexedDB initialization (app marks)
 *   gate:open                        the readiness boundary released
 *   shell / cards / image            first DOM commit of the layout, the first
 *                                    product card, the first decoded `<img>`
 *   routeChunk                       when the route module was requested and
 *                                    finished (resource timing) - the value that
 *                                    shows whether it serializes behind seeding
 *
 * Cold = a brand-new browser context (empty HTTP cache + empty IndexedDB, so it
 * pays the one-off seed). Warm = a repeat load in the same context, after one
 * throwaway load so the seed is never charged twice. Every row is the median of
 * the samples and all LCP samples are printed, matching the methodology of
 * `qa-perf.mjs`. No sample is discarded and no threshold is applied here - this
 * harness reports, it does not grade.
 *
 * Usage: node scripts/qa-startup.mjs [--json] [--samples=3] [--routes=home,catalog]
 *                            [--vps=desktop,mobile]
 */
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const PORT = 4198;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const JSON_OUT = process.argv.includes('--json');
const samplesArg = process.argv.find((arg) => arg.startsWith('--samples='));
const SAMPLE_COUNT = samplesArg ? Number(samplesArg.split('=')[1]) || 3 : 3;
const readListArg = (name) => {
  const arg = process.argv.find((item) => item.startsWith(`--${name}=`));
  if (!arg) return null;
  return arg
    .slice(name.length + 3)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
};
const ROUTE_FILTER = readListArg('routes');
const VIEWPORT_FILTER = readListArg('vps');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Buffered observers + a frame loop that stamps the first DOM milestone. */
const INIT = () => {
  const probe = {
    marks: {},
    lcp: 0,
    shifts: [],
    lcpElement: null,
    longTasks: [],
    idbReads: {},
    idbReadMs: {},
  };
  window.__probe = probe;

  // Store-level read counters. Unlike timings these are deterministic, so they
  // prove whether a page still scans a whole object store once, twice or three
  // times for the same data (LX-1011).
  try {
    const original = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function patchedGetAll(...args) {
      const store = this.name;
      probe.idbReads[store] = (probe.idbReads[store] ?? 0) + 1;
      const started = performance.now();
      const request = original.apply(this, args);
      request.addEventListener('success', () => {
        probe.idbReadMs[store] =
          Math.round((probe.idbReadMs[store] ?? 0) + (performance.now() - started));
      });
      return request;
    };
  } catch {
    /* instrumentation only */
  }

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration < 50) continue;
        probe.longTasks.push({ t: Math.round(entry.startTime), d: Math.round(entry.duration) });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* unsupported */
  }

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        probe.lcp = entry.startTime;
        if (entry.element) {
          probe.lcpElement = `${entry.element.tagName.toLowerCase()}${
            entry.element.className ? '.' + String(entry.element.className).split(/\s+/)[0] : ''
          }`;
        }
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    /* unsupported */
  }

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        probe.shifts.push({ t: entry.startTime, v: entry.value });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    /* unsupported */
  }

  const stamp = (name, value) => {
    if (probe.marks[name] === undefined) probe.marks[name] = Math.round(value);
  };

  const watch = () => {
    const now = performance.now();
    if (probe.marks.shell === undefined && document.getElementById('main-content')) {
      stamp('shell', now);
    }
    if (probe.marks.cards === undefined && document.querySelector('main article')) {
      stamp('cards', now);
    }
    if (probe.marks.image === undefined) {
      const img = document.querySelector('main img');
      if (img && img.complete && img.naturalWidth > 0) stamp('image', now);
    }
    if (
      probe.marks.shell !== undefined &&
      probe.marks.cards !== undefined &&
      probe.marks.image !== undefined
    ) {
      stamp('stable', now);
      return;
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
};

const COLLECT = () => {
  const nav = performance.getEntriesByType('navigation')[0] || {};
  const paint = performance.getEntriesByType('paint');
  const fcp = paint.find((p) => p.name === 'first-contentful-paint');
  const probe = window.__probe || { marks: {}, shifts: [] };

  // First occurrence wins: `ensureSeeded()` re-runs on every later query once its
  // promise is cleared, so the earliest mark is the real startup seed.
  const stageMarks = {};
  for (const entry of performance.getEntriesByType('mark')) {
    if (!entry.name.startsWith('lumex-startup:')) continue;
    const stage = entry.name.slice('lumex-startup:'.length);
    if (stageMarks[stage] !== undefined) continue;
    stageMarks[stage] = Math.round(entry.startTime);
  }

  const resources = performance.getEntriesByType('resource');
  const chunks = resources
    .filter((entry) => /\/assets\/[^/]+\.js$/.test(entry.name))
    .map((entry) => ({
      name: entry.name.split('/').pop(),
      start: Math.round(entry.startTime),
      end: Math.round(entry.responseEnd),
      size: entry.transferSize || 0,
    }));

  const sumTransfer = (re) =>
    Math.round(
      resources
        .filter((entry) => re.test(entry.name))
        .reduce((total, entry) => total + (entry.transferSize || 0), 0) / 1024,
    );

  let cumulative = 0;
  const shifts = (probe.shifts ?? []).slice().sort((a, b) => a.t - b.t);
  for (const shift of shifts) cumulative += shift.v;

  return {
    lcp: Math.round(probe.lcp ?? 0),
    lcpElement: probe.lcpElement ?? null,
    cls: Number(cumulative.toFixed(4)),
    fcp: Math.round(fcp?.startTime ?? 0),
    ttfb: Math.round(nav.responseStart ?? 0),
    dcl: Math.round(nav.domContentLoadedEventEnd ?? 0),
    dom: probe.marks,
    stages: stageMarks,
    longTasks: probe.longTasks ?? [],
    chunks,
    jsKiB: sumTransfer(/\.js$/),
    imgKiB: sumTransfer(/\.(?:webp|jpe?g|png|svg)$/),
    idbReads: probe.idbReads ?? {},
    idbReadMs: probe.idbReadMs ?? {},
    productScans: probe.idbReads?.products ?? 0,
    productScanMs: probe.idbReadMs?.products ?? 0,
  };
};

function median(samples, key) {
  const values = samples.map((s) => s[key]).sort((a, b) => a - b);
  if (values.length === 0) return 0;
  return values[Math.floor(values.length / 2)];
}

function summarize(samples) {
  const domKeys = new Set(samples.flatMap((s) => Object.keys(s.dom ?? {})));
  const stageKeys = new Set(samples.flatMap((s) => Object.keys(s.stages ?? {})));
  const dom = {};
  for (const key of domKeys) dom[key] = medianNested(samples, 'dom', key);
  const stages = {};
  for (const key of stageKeys) stages[key] = medianNested(samples, 'stages', key);

  // The route module is the largest chunk that is not one of the shared vendor
  // chunks; reporting its request start shows whether it waited for the gate.
  const routeChunk = samples
    .map((s) => s.chunks.find((c) => /^[A-Z][A-Za-z]+Page-/.test(c.name)))
    .filter(Boolean)
    .sort((a, b) => a.start - b.start)[Math.floor(samples.length / 2)];

  return {
    lcp: median(samples, 'lcp'),
    lcpSamples: samples.map((s) => s.lcp),
    lcpElement: samples.map((s) => s.lcpElement).find(Boolean) ?? null,
    cls: median(samples, 'cls'),
    fcp: median(samples, 'fcp'),
    ttfb: median(samples, 'ttfb'),
    dcl: median(samples, 'dcl'),
    longTaskMs: samples.map((s) => s.longTasks.reduce((a, t) => a + t.d, 0)),
    longTasks: Math.max(...samples.map((s) => s.longTasks.length)),
    jsKiB: median(samples, 'jsKiB'),
    imgKiB: median(samples, 'imgKiB'),
    seedMs:
      typeof stages['seed:start'] === 'number' && typeof stages['seed:end'] === 'number'
        ? stages['seed:end'] - stages['seed:start']
        : null,
    productScans: median(samples, 'productScans'),
    productScanMs: median(samples, 'productScanMs'),
    dom,
    stages,
    routeChunk: routeChunk ?? null,
  };
}

function medianNested(samples, group, key) {
  const values = samples
    .map((s) => s[group]?.[key])
    .filter((v) => typeof v === 'number')
    .sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? null;
}

async function waitForHttpOk(url, timeoutMs = 40000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await sleep(200);
  }
  throw new Error(`server not up: ${url}`);
}

const preview = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
);
const browser = await chromium.launch({
  headless: true,
  ...(resolveExecutablePath() ? { executablePath: resolveExecutablePath() } : {}),
});

const rows = [];

async function measureOnce(page, url) {
  await page.goto(url, { waitUntil: 'load' });
  // Wait for the page's own "content is on screen" signal instead of a fixed
  // sleep, so a slow run is measured rather than silently truncated. Slow samples
  // are never retried or discarded.
  await page
    .waitForFunction(() => window.__probe?.marks?.stable !== undefined, undefined, {
      timeout: 25000,
      polling: 100,
    })
    .catch(() => {});
  await sleep(700);
  return page.evaluate(COLLECT);
}

try {
  await waitForHttpOk(BASE_URL);

  // Warm the preview's file cache once (same reason as qa-perf.mjs: the first
  // disk read of a hashed asset on this machine can stall for seconds).
  const assets = await readdir(join(process.cwd(), 'dist', 'assets'));
  for (const name of assets) {
    await fetch(`${BASE_URL}/assets/${name}`).then((r) => r.arrayBuffer()).catch(() => {});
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
    (await discoverPage.locator('main article a[href^="/product/"]').first().getAttribute('href').catch(() => null)) ??
    '/catalog';
  await discover.close();

  const routes = [
    { path: '/', name: 'home' },
    { path: '/catalog', name: 'catalog' },
    { path: productHref, name: 'product' },
  ].filter((route) => ROUTE_FILTER === null || ROUTE_FILTER.includes(route.name));
  const viewports = [
    { name: 'desktop', width: 1366, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ].filter((vp) => VIEWPORT_FILTER === null || VIEWPORT_FILTER.includes(vp.name));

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

    const warmContext = await makeContext();
    const warmPage = await warmContext.newPage();
    // One throwaway load so the warm samples never pay the one-off seed.
    await measureOnce(warmPage, `${BASE_URL}/`);

    for (const route of routes) {
      const url = `${BASE_URL}${route.path}`;

      const coldSamples = [];
      for (let attempt = 0; attempt < SAMPLE_COUNT; attempt += 1) {
        const context = await makeContext();
        const page = await context.newPage();
        coldSamples.push(await measureOnce(page, url));
        await context.close();
      }

      const warmSamples = [];
      for (let attempt = 0; attempt < SAMPLE_COUNT; attempt += 1) {
        warmSamples.push(await measureOnce(warmPage, url));
      }

      for (const [phase, samples] of [
        ['cold', coldSamples],
        ['warm', warmSamples],
      ]) {
        rows.push({ route: route.name, path: route.path, viewport: viewport.name, phase, ...summarize(samples) });
      }
    }

    await warmContext.close();
  }

  if (JSON_OUT) {
    console.log(JSON.stringify({ rows }, null, 2));
  } else {
    const header = [
      'route',
      'vp',
      'phase',
      'LCP',
      'CLS',
      'FCP',
      'TTFB',
      'seed-start',
      'seed-end',
      'seed-ms',
      'gate',
      'shell',
      'cards',
      'image',
      'routeChunk',
      'longTasks',
      'blockedMs',
      'jsKiB',
      'imgKiB',
      'prodScans',
      'prodScanMs',
      'lcpEl',
      'lcp-samples',
    ];
    console.log(header.join('\t'));
    for (const row of rows) {
      console.log(
        [
          row.route,
          row.viewport,
          row.phase,
          row.lcp,
          row.cls,
          row.fcp,
          row.ttfb,
          row.stages['seed:start'] ?? '-',
          row.stages['seed:end'] ?? '-',
          row.seedMs ?? '-',
          row.stages['gate:open'] ?? '-',
          row.dom.shell ?? '-',
          row.dom.cards ?? '-',
          row.dom.image ?? '-',
          row.routeChunk ? `${row.routeChunk.name}@${row.routeChunk.start}-${row.routeChunk.end}` : '-',
          row.longTasks,
          row.longTaskMs.join('/'),
          row.jsKiB,
          row.imgKiB,
          row.productScans,
          row.productScanMs,
          row.lcpElement ?? '-',
          row.lcpSamples.join('/'),
        ].join('\t'),
      );
    }
  }
} finally {
  await browser.close();
  try {
    process.kill(-preview.pid, 'SIGTERM');
  } catch {
    preview.kill('SIGTERM');
  }
}
