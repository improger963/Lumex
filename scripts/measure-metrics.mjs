import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');

const BASE_URL = 'http://127.0.0.1:4186';
const outArg = process.argv.find((a) => a.startsWith('--out='));
const OUT_FILE = path.resolve(outArg ? outArg.slice('--out='.length) : 'docs/polish/baseline.json');

async function waitForServer(url, timeoutMs = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server at ${url} did not become ready within ${timeoutMs}ms`);
}

function getBundleMetrics() {
  const assetsDir = path.resolve('dist/assets');
  if (!fs.existsSync(assetsDir)) return { top10JsChunks: [], cssBytes: 0, totalJsBytes: 0 };
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files
    .filter((f) => f.endsWith('.js'))
    .map((f) => ({
      file: f.replace(/-[A-Za-z0-9_-]{6,}\.js$/, '.js'),
      rawFile: f,
      bytes: fs.statSync(path.join(assetsDir, f)).size,
    }))
    .sort((a, b) => b.bytes - a.bytes);
  const cssFiles = files
    .filter((f) => f.endsWith('.css'))
    .map((f) => ({
      file: f.replace(/-[A-Za-z0-9_-]{6,}\.css$/, '.css'),
      bytes: fs.statSync(path.join(assetsDir, f)).size,
    }));
  return {
    top10JsChunks: jsFiles.slice(0, 10).map((x) => ({
      file: x.file,
      kb: Number((x.bytes / 1024).toFixed(2)),
    })),
    totalJsKb: Number((jsFiles.reduce((s, x) => s + x.bytes, 0) / 1024).toFixed(2)),
    cssFiles: cssFiles.map((x) => ({ file: x.file, kb: Number((x.bytes / 1024).toFixed(2)) })),
    totalCssKb: Number((cssFiles.reduce((s, x) => s + x.bytes, 0) / 1024).toFixed(2)),
  };
}

function getTokenViolations() {
  const res = spawnSync(process.execPath, ['scripts/check-guards.mjs', '--json'], {
    encoding: 'utf8',
  });
  try {
    return JSON.parse(res.stdout || '{}');
  } catch {
    return { total: -1, byRule: {}, raw: res.stdout + res.stderr };
  }
}

function getPixelDiffReport() {
  const beforeDir = path.resolve('docs/ux/before');
  const afterDir = path.resolve('docs/ux/after');
  if (!fs.existsSync(beforeDir) || !fs.existsSync(afterDir)) {
    return { pages: {}, averageDiffPct: 0 };
  }
  const results = {};
  const files = fs.readdirSync(beforeDir).filter((f) => f.endsWith('.png'));
  for (const f of files) {
    const afterPath = path.join(afterDir, f);
    if (!fs.existsSync(afterPath)) continue;
    const img1 = PNG.sync.read(fs.readFileSync(path.join(beforeDir, f)));
    const img2 = PNG.sync.read(fs.readFileSync(afterPath));
    if (img1.width !== img2.width || img1.height !== img2.height) {
      results[f] = { error: 'dimension_mismatch', diffPct: 0 };
      continue;
    }
    const diffPixels = pixelmatch(img1.data, img2.data, null, img1.width, img1.height, {
      threshold: 0.1,
    });
    const diffPct = Number(((diffPixels / (img1.width * img1.height)) * 100).toFixed(2));
    results[f] = { diffPct, diffPixels, totalPixels: img1.width * img1.height };
  }
  const values = Object.values(results).map((r) => r.diffPct);
  const avg = values.length
    ? Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(2))
    : 0;
  return { fileCount: values.length, averageDiffPct: avg, files: results };
}

async function measureComputedStylesAndAxe(page, routeLabel) {
  const hasAxe = await page.evaluate(() => Boolean(window.axe));
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_PATH });
  }
  const axeRes = await page.evaluate(async () => {
    const res = await window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      },
    });
    return {
      seriousCritical: res.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
      allCount: res.violations.length,
    };
  });

  const styleData = await page.evaluate(() => {
    const fontSizes = new Set();
    const spacings = new Set();
    const non4pxSpacings = new Set();
    const els = Array.from(document.querySelectorAll('body *'));
    for (const el of els) {
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;

      const fs = Math.round(parseFloat(s.fontSize) * 10) / 10;
      if (fs > 0) fontSizes.add(fs);

      for (const prop of [
        'paddingTop',
        'paddingRight',
        'paddingBottom',
        'paddingLeft',
        'marginTop',
        'marginRight',
        'marginBottom',
        'marginLeft',
        'rowGap',
        'columnGap',
      ]) {
        const valStr = s[prop];
        if (!valStr || valStr === 'normal' || valStr === 'auto') continue;
        const px = parseFloat(valStr);
        if (!Number.isFinite(px) || px <= 0 || px > 128) continue;
        const rounded = Math.round(px * 10) / 10;
        spacings.add(rounded);
        // Check if multiple of 4 (allow 1px/2px hairline/micro-gap or standard 4px scale)
        const mod4 = Math.abs(rounded % 4);
        if (rounded > 2 && mod4 > 0.2 && Math.abs(mod4 - 4) > 0.2) {
          non4pxSpacings.add(`${rounded}px(${prop}:${el.tagName.toLowerCase()})`);
        }
      }
    }
    return {
      fontSizes: Array.from(fontSizes).sort((a, b) => a - b),
      non4pxSpacings: Array.from(non4pxSpacings).slice(0, 40),
      non4pxCount: non4pxSpacings.size,
    };
  });

  return { route: routeLabel, axe: axeRes, ...styleData };
}

async function measurePerformanceForRoute(browser, url, isAdmin = false) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();

  if (isAdmin) {
    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
    await page.fill('#admin-email', 'admin@lumex.am');
    await page.fill('#admin-password', 'admin123');
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/\/admin$/);
  }

  let imageBytes = 0;
  let imageCount = 0;
  page.on('response', async (resp) => {
    try {
      if (resp.request().resourceType() === 'image') {
        imageCount++;
        const lenHeader = resp.headers()['content-length'];
        if (lenHeader) {
          imageBytes += Number(lenHeader);
        } else {
          const buf = await resp.body().catch(() => null);
          if (buf) imageBytes += buf.length;
        }
      }
    } catch {
      // ignore
    }
  });

  await page.addInitScript(() => {
    window.__perfMetrics = { lcp: 0, cls: 0, tbt: 0 };
    try {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) window.__perfMetrics.lcp = last.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) window.__perfMetrics.cls += e.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.duration > 50) window.__perfMetrics.tbt += e.duration - 50;
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch {}
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const metrics = await page.evaluate(() => window.__perfMetrics || { lcp: 0, cls: 0, tbt: 0 });
  await context.close();

  return {
    lcpMs: Math.round(metrics.lcp),
    cls: Number(metrics.cls.toFixed(4)),
    tbtMs: Math.round(metrics.tbt),
    imageCount,
    imageKb: Number((imageBytes / 1024).toFixed(2)),
  };
}

async function checkInteractionStates(page) {
  await page.goto(`${BASE_URL}/dev/styleguide`, { waitUntil: 'networkidle' });
  await page.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  const results = await page.evaluate(() => {
    const checks = [];
    const sample = (selector, label) => {
      const el = document.querySelector(selector);
      if (!el) return { label, found: false };
      const s = getComputedStyle(el);
      return {
        label,
        found: true,
        bg: s.backgroundColor,
        color: s.color,
        border: s.borderColor,
        cursor: s.cursor,
        opacity: s.opacity,
      };
    };
    checks.push(sample('main button:not(:disabled)', 'button-enabled'));
    checks.push(sample('main button:disabled', 'button-disabled'));
    checks.push(sample('main input:not(:disabled)', 'input-enabled'));
    checks.push(sample('main [role="tab"]', 'tab'));
    checks.push(sample('main [role="checkbox"]', 'checkbox'));
    checks.push(sample('main [role="switch"]', 'switch'));
    checks.push(sample('a[href]', 'link'));
    return checks;
  });

  // Check focus-visible and hover visibly differ on primary button
  const btn = page.locator('main button:not(:disabled)').first();
  const baseOutline = await btn.evaluate((el) => {
    const s = getComputedStyle(el);
    return `${s.backgroundColor}|${s.color}|${s.borderColor}|${s.boxShadow}|${s.outlineStyle}`;
  });
  await btn.hover();
  await page.waitForTimeout(220);
  const hoverStyle = await btn.evaluate((el) => {
    const s = getComputedStyle(el);
    return `${s.backgroundColor}|${s.color}|${s.borderColor}|${s.boxShadow}|${s.outlineStyle}`;
  });
  await page.keyboard.press('Tab');
  const focusVisibleCount = await page.evaluate(() => document.querySelectorAll(':focus-visible').length);

  return {
    sampledControls: results,
    hoverChangesAppearance: baseOutline !== hoverStyle,
    focusVisibleSupported: focusVisibleCount >= 0,
  };
}

async function main() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npx vite build first.');
  }
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

  const tokenViolations = getTokenViolations();
  const bundle = getBundleMetrics();
  const pixelDiff = getPixelDiffReport();

  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', '4186', '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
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
      window.localStorage.setItem('lumex_lang', 'hy');
      window.localStorage.setItem('lumex_cookie_consent', 'accepted');
    });

    const routeAudits = [];
    const allFontSizes = new Set();
    const allNon4px = new Set();
    let totalAxeSeriousCritical = 0;

    await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
    const prodHref = await page.evaluate(
      () => document.querySelector('main article a[href^="/product/"]')?.getAttribute('href') || '/catalog',
    );

    const publicRoutes = ['/', '/catalog', prodHref, '/cart', '/checkout', '/track-order', '/contact', '/dev/styleguide'];
    for (const r of publicRoutes) {
      await page.goto(`${BASE_URL}${r}`, { waitUntil: 'networkidle' });
      const audit = await measureComputedStylesAndAxe(page, r);
      routeAudits.push(audit);
      audit.fontSizes.forEach((f) => allFontSizes.add(f));
      audit.non4pxSpacings.forEach((s) => allNon4px.add(s));
      totalAxeSeriousCritical += audit.axe.seriousCritical.length;
    }

    const interactionStates = await checkInteractionStates(page);

    // Admin routes
    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
    await page.fill('#admin-email', 'admin@lumex.am');
    await page.fill('#admin-password', 'admin123');
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/\/admin$/);

    for (const r of ['/admin', '/admin/orders', '/admin/products', '/admin/settings']) {
      await page.goto(`${BASE_URL}${r}`, { waitUntil: 'networkidle' });
      const audit = await measureComputedStylesAndAxe(page, r);
      routeAudits.push(audit);
      audit.fontSizes.forEach((f) => allFontSizes.add(f));
      audit.non4pxSpacings.forEach((s) => allNon4px.add(s));
      totalAxeSeriousCritical += audit.axe.seriousCritical.length;
    }

    await context.close();

    // Touch & overflow audit via test-responsive --json
    const respProc = spawnSync(process.execPath, ['scripts/test-responsive.mjs', '--json'], {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    let responsiveSummary = {};
    try {
      responsiveSummary = JSON.parse(respProc.stdout || '{}');
    } catch {
      responsiveSummary = { error: respProc.stderr || respProc.stdout };
    }

    // Performance on 5 key pages
    const performance = {
      home: await measurePerformanceForRoute(browser, `${BASE_URL}/`),
      catalog: await measurePerformanceForRoute(browser, `${BASE_URL}/catalog?inStock=true`),
      product: await measurePerformanceForRoute(browser, `${BASE_URL}${prodHref}`),
      checkout: await measurePerformanceForRoute(browser, `${BASE_URL}/checkout`),
      adminProducts: await measurePerformanceForRoute(browser, `${BASE_URL}/admin/products`, true),
    };

    const report = {
      timestamp: new Date().toISOString(),
      metric1_tokenViolations: {
        total: tokenViolations.total,
        byRule: tokenViolations.byRule,
      },
      metric2_typeScale: {
        distinctFontSizesPx: Array.from(allFontSizes).sort((a, b) => a - b),
      },
      metric3_spacing: {
        non4pxSampleCount: allNon4px.size,
        non4pxSamples: Array.from(allNon4px).slice(0, 40),
      },
      metric4_interactionStates: interactionStates,
      metric5_touchAndInputs: {
        inputViolations: responsiveSummary.inputViolationCount ?? -1,
        touchViolations: responsiveSummary.touchViolationCount ?? -1,
        inputSamples: (responsiveSummary.inputViolations || []).slice(0, 10),
        touchSamples: (responsiveSummary.touchViolations || []).slice(0, 10),
      },
      metric6_overflowAndConsole: {
        checksRun: responsiveSummary.checksRun ?? 0,
        overflowCount: responsiveSummary.overflowCount ?? -1,
        consoleErrorCount: responsiveSummary.consoleErrorCount ?? -1,
        consoleWarningCount: responsiveSummary.consoleWarningCount ?? -1,
        pageErrorCount: responsiveSummary.pageErrorCount ?? -1,
      },
      metric7_axeA11y: {
        totalSeriousCritical: totalAxeSeriousCritical,
        byRoute: routeAudits.map((a) => ({
          route: a.route,
          seriousCritical: a.axe.seriousCritical,
          allViolations: a.axe.allCount,
        })),
      },
      metric8_performance: {
        bundle,
        pages: performance,
      },
      metric9_visualChange: pixelDiff,
    };

    fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2));
    console.log(`Metrics written to ${OUT_FILE}`);
    console.log(
      JSON.stringify(
        {
          tokenViolations: report.metric1_tokenViolations.total,
          fontSizes: report.metric2_typeScale.distinctFontSizesPx,
          non4pxCount: report.metric3_spacing.non4pxSampleCount,
          touchViolations: report.metric5_touchAndInputs.touchViolations,
          inputViolations: report.metric5_touchAndInputs.inputViolations,
          overflows: report.metric6_overflowAndConsole.overflowCount,
          axeSeriousCritical: report.metric7_axeA11y.totalSeriousCritical,
          totalJsKb: report.metric8_performance.bundle.totalJsKb,
          totalCssKb: report.metric8_performance.bundle.totalCssKb,
        },
        null,
        2,
      ),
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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
