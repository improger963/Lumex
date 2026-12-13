/**
 * WS08 diagnostic — is the floating-dock / cookie-banner overlap a real painted
 * layout state or a sampling montage across two Playwright round trips?
 *
 * The release gate (`run-e2e.mjs`) reads the dock box, then the banner box, then
 * the CSS variables in three separate round trips. If the product page's sticky
 * purchase bar mounts between two of those reads, the dock rect and the banner
 * rect come from different instants and the comparison is invalid.
 *
 * This probe samples the same geometry once per animation frame (i.e. every
 * painted layout) and, in the same page, runs both the montage read the gate
 * performs and an atomic single-evaluate read. Not a gate — evidence only.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const PORT = 4197;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PRODUCT = '/product/ryobi-drills-drivers-181';
const ITERATIONS = 8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs in the page on every frame after init; records only when both layers are live. */
function sampler() {
  const frames = [];
  window.__dockFrames = frames;
  const overlaps = (a, b) =>
    a && b && a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 &&
    !(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1);
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  const tick = () => {
    if (frames.length < 900) {
      const dock = rect(document.querySelector('[data-testid="floating-contact-dock"]'));
      const cookie = rect(document.querySelector('[data-fixed-layer="cookie"]'));
      if (dock && cookie) {
        const style = getComputedStyle(document.documentElement);
        frames.push({
          action: style.getPropertyValue('--lumex-action-clearance').trim(),
          floating: style.getPropertyValue('--lumex-floating-bottom').trim(),
          dock: Math.round(dock.y),
          dockBottom: Math.round(dock.y + dock.h),
          cookie: Math.round(cookie.y),
          cookieBottom: Math.round(cookie.y + cookie.h),
          overlap: overlaps(dock, cookie),
        });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** The exact read sequence run-e2e performs: three independent round trips. */
async function montage(page) {
  const dock = page.locator('[data-testid="floating-contact-dock"]');
  if ((await dock.count()) === 0 || !(await dock.isVisible())) return null;
  const dockBox = await dock.boundingBox();
  const cookieRegion = page.locator('div[role="region"]').last();
  if ((await cookieRegion.count()) === 0 || !(await cookieRegion.isVisible())) return null;
  const cookieBox = await cookieRegion.boundingBox();
  const vars = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      action: style.getPropertyValue('--lumex-action-clearance').trim(),
      floating: style.getPropertyValue('--lumex-floating-bottom').trim(),
    };
  });
  return { dockBox, cookieBox, vars };
}

function overlaps(a, b) {
  if (!a || !b || a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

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
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.addInitScript(sampler);

  let montageOverlaps = 0;
  let atomicOverlaps = 0;
  let paintedOverlapFrames = 0;
  const samples = [];

  for (let i = 0; i < ITERATIONS; i++) {
    await page.goto(`${BASE_URL}${PRODUCT}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => (window.__dockFrames.length = 0));
    const top = await montage(page);
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(150);
    const scrolled = await montage(page);
    const atomic = await page.evaluate(() => {
      const r = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.height > 0
          ? { x: b.x, y: b.y, width: b.width, height: b.height }
          : null;
      };
      const dock = r(document.querySelector('[data-testid="floating-contact-dock"]'));
      const cookie = r(document.querySelector('[data-fixed-layer="cookie"]'));
      const style = getComputedStyle(document.documentElement);
      return {
        dock,
        cookie,
        action: style.getPropertyValue('--lumex-action-clearance').trim(),
        floating: style.getPropertyValue('--lumex-floating-bottom').trim(),
      };
    });

    const montageHit = [top, scrolled].filter(
      (read) => read && overlaps(read.dockBox, read.cookieBox),
    ).length;
    const atomicHit = overlaps(atomic.dock, atomic.cookie) ? 1 : 0;
    montageOverlaps += montageHit;
    atomicOverlaps += atomicHit;

    const prevFrames = await page.evaluate(() => window.__dockFrames.slice());
    const frameHits = prevFrames.filter((f) => f.overlap).length;
    paintedOverlapFrames += frameHits;
    samples.push({
      iteration: i + 1,
      montage: montageHit > 0 ? 'OVERLAP' : 'ok',
      montageDetail: [top, scrolled]
        .map((read) =>
          read
            ? `dock ${Math.round(read.dockBox.y)}-${Math.round(read.dockBox.y + read.dockBox.height)} / cookie ${Math.round(read.cookieBox.y)}-${Math.round(read.cookieBox.y + read.cookieBox.height)} (action ${read.vars.action}, floating ${read.vars.floating})`
            : 'n/a',
        )
        .join(' | '),
      atomic: atomicHit ? 'OVERLAP' : 'ok',
      atomicDetail: `dock ${Math.round(atomic.dock?.y ?? -1)} / cookie ${Math.round(atomic.cookie?.y ?? -1)} (action ${atomic.action}, floating ${atomic.floating})`,
      frames: prevFrames.length,
      paintedOverlaps: frameHits,
      paintedDetail: prevFrames
        .filter((f) => f.overlap)
        .slice(0, 3)
        .map((f) => `dock ${f.dock}-${f.dockBottom} / cookie ${f.cookie}-${f.cookieBottom} (action ${f.action}, floating ${f.floating})`)
        .join(' ; '),
    });
  }

  for (const sample of samples) console.log(JSON.stringify(sample));
  console.log('');
  console.log(`SUMMARY ${JSON.stringify({
    iterations: ITERATIONS,
    montageOverlaps,
    atomicOverlaps,
    paintedOverlapFrames,
  })}`);

  await context.close();
} finally {
  if (browser) await browser.close();
  try {
    if (preview.pid) process.kill(-preview.pid, 'SIGTERM');
  } catch {
    preview.kill('SIGTERM');
  }
}
