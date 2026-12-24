import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');

const BASE_URL = 'http://127.0.0.1:4185';
const MODE = process.argv.includes('--mode=before') ? 'before' : 'after';
const MISSING_ONLY = process.argv.includes('--missing-only');
// Screenshots live outside the repo during an audit (UX_OUT_DIR) and default to docs/ux/<mode>.
const OUT_DIR = process.env.UX_OUT_DIR
  ? path.resolve(process.env.UX_OUT_DIR)
  : path.resolve('docs/ux', MODE);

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

function assert(condition, message) {
  if (!condition) {
    throw new Error(`UX Verification Failed: ${message}`);
  }
}

async function waitStable(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts?.ready);
  // Entrance / stagger animations still fading when axe samples produce false
  // color-contrast failures (composited opacity blends the palette). Wait for
  // every finite animation to finish; infinite ones (shimmer) are skipped.
  await page.evaluate(async () => {
    const finite = (document.getAnimations?.() ?? []).filter((animation) => {
      const timing = animation.effect?.getComputedTiming?.();
      return (
        timing !== undefined &&
        timing.iterations !== Infinity &&
        animation.playState === 'running'
      );
    });
    const settled = Promise.all(
      finite.map((animation) => animation.finished.catch(() => undefined)),
    );
    await Promise.race([
      settled,
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  });
  // Motion (framer) entrance animations are rAF-driven, so they never surface in
  // document.getAnimations(). Poll until every inline-opacity element has faded in.
  await page
    .waitForFunction(
      () =>
        Array.from(document.querySelectorAll('[style*="opacity"]')).every(
          (el) => Number.parseFloat(getComputedStyle(el).opacity) === 1,
        ),
      undefined,
      { timeout: 4000, polling: 100 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(350);
}

async function setLanguage(page, lang) {
  await page.evaluate((l) => {
    localStorage.setItem('lumex_lang', l);
    localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, lang);
}

async function maybeScreenshot(page, fileName, auditFn) {
  const fullPath = path.join(OUT_DIR, fileName);
  const exists = fs.existsSync(fullPath);
  if (MISSING_ONLY && exists) {
    return;
  }
  await waitStable(page);
  if (auditFn) {
    await auditFn();
  }
  await page.screenshot({ path: fullPath });
}

async function runAxeAudit(page, label) {
  const hasAxe = await page.evaluate(() => Boolean(window.axe));
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_PATH });
  }
  const results = await page.evaluate(async () => {
    const res = await window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      },
    });
    // WCAG 1.4.3 exempts text that belongs to an inactive component, but axe
    // evaluates the text node, so a disabled primary button (emerald at 50%
    // opacity via `disabled:opacity-50`) is reported as serious whenever the
    // audit samples it. Drop only that exempt case - contrast on any interactive
    // element still fails the gate.
    const inactive = (node) => {
      const selector = node.target?.[0];
      const el = typeof selector === 'string' ? document.querySelector(selector) : null;
      return Boolean(el?.closest('[disabled], [aria-disabled="true"], fieldset[disabled]'));
    };
    let exempted = 0;
    res.violations = res.violations
      .map((v) => {
        if (v.id !== 'color-contrast') return v;
        const kept = v.nodes.filter((n) => !inactive(n));
        exempted += v.nodes.length - kept.length;
        return { ...v, nodes: kept };
      })
      .filter((v) => v.nodes.length > 0);
    return { violations: res.violations, exempted };
  });

  if (results.exempted > 0) {
    console.log(
      `  note: ${label} sampled ${results.exempted} inactive control(s); their contrast is exempt under WCAG 1.4.3`,
    );
  }

  const seriousOrCritical = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  if (seriousOrCritical.length > 0) {
    const details = seriousOrCritical
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes, sample: ${v.nodes[0]?.html?.slice(0, 120)})`,
      )
      .join('\n  ');
    throw new Error(`axe-core violations on ${label}:\n  ${details}`);
  }
  return results.violations.length;
}

async function measureCls(page) {
  return page.evaluate(async () => {
    return await new Promise((resolve) => {
      let cls = 0;
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) {
              cls += entry.value;
            }
          }
        });
        observer.observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(cls);
        }, 300);
      } catch {
        resolve(0);
      }
    });
  });
}

async function captureMatrixForLangAndViewport(browser, lang, viewport, suffix) {
  // Audit and capture the resting UI: reduced motion makes the app skip entrance
  // animations, so axe never samples half-faded cards (false contrast failures).
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!txt.includes('picsum.photos') && !txt.includes('WebSocket') && !txt.includes('ws://')) {
        consoleErrors.push(`[${lang}-${suffix}] ${txt}`);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(`[${lang}-${suffix}] ${err.message}`));

  await page.addInitScript((l) => {
    window.localStorage.setItem('lumex_lang', l);
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  }, lang);

  const auditRoute = async (label, checkCls = false) => {
    if (MODE !== 'after') return;
    // Queries that resolve after `networkidle` (the mock API adds 200-400ms per
    // call) can leave a primary action disabled for a moment - the cart's
    // checkout CTA disables itself while cart lines are being verified. Wait for
    // that to clear, bounded, so axe samples the resting UI rather than a
    // loading state. A permanently disabled control keeps its own semantics and
    // its text is exempt under WCAG 1.4.3 (see runAxeAudit).
    await page
      .waitForFunction(() => !document.querySelector('main button[disabled], main [aria-busy="true"]'), undefined, {
        timeout: 1200,
        polling: 100,
      })
      .catch(() => {});
    if (checkCls) {
      const cls = await measureCls(page);
      assert(cls < 0.1, `High CLS (${cls.toFixed(4)}) on ${label}`);
    }
    await runAxeAudit(page, label);
    const overflow = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    assert(
      overflow.sw <= overflow.iw + 1,
      `Overflow on ${label}: ${overflow.sw} > ${overflow.iw}`,
    );
  };

  // 1. Home
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await setLanguage(page, lang);
  await page.reload({ waitUntil: 'networkidle' });
  await maybeScreenshot(page, `home-${lang}-${suffix}.png`, () =>
    auditRoute(`home-${lang}-${suffix}`, true),
  );

  // Discover a real category href from Home or fallback. The homepage tiles
  // link into the catalog, so the fallback must be a seeded slug — the old
  // '/category/drills' never existed and every run audited a 404 page.
  const categoryHref = await page.evaluate(() => {
    const a = document.querySelector('a[href^="/category/"]');
    return a ? a.getAttribute('href') : '/category/drills-drivers';
  });

  // 2. Category
  await page.goto(`${BASE_URL}${categoryHref || '/catalog'}`, { waitUntil: 'networkidle' });
  await maybeScreenshot(page, `category-${lang}-${suffix}.png`, () =>
    auditRoute(`category-${lang}-${suffix}`),
  );

  // 3. Search
  await page.goto(`${BASE_URL}/search?q=Bosch`, { waitUntil: 'networkidle' });
  await maybeScreenshot(page, `search-${lang}-${suffix}.png`, () =>
    auditRoute(`search-${lang}-${suffix}`),
  );

  // 4. Contact
  await page.goto(`${BASE_URL}/contact`, { waitUntil: 'networkidle' });
  await maybeScreenshot(page, `contact-${lang}-${suffix}.png`, () =>
    auditRoute(`contact-${lang}-${suffix}`),
  );

  // 5. Catalog (also toggle wishlist/compare on first two cards for Wishlist/Compare screenshots)
  await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
  await page.locator('main article a[href^="/product/"]').first().waitFor({ state: 'visible', timeout: 15000 });
  await maybeScreenshot(page, `catalog-${lang}-${suffix}.png`, () =>
    auditRoute(`catalog-${lang}-${suffix}`, true),
  );

  const cards = page.locator('main article:has(a[href^="/product/"])');
  if ((await cards.count()) >= 2) {
    const firstWish = cards.first().locator('button[aria-pressed]').nth(0);
    if ((await firstWish.getAttribute('aria-pressed')) !== 'true') await firstWish.click();
    const firstCmp = cards.first().locator('button[aria-pressed]').nth(1);
    if ((await firstCmp.getAttribute('aria-pressed')) !== 'true') await firstCmp.click();
    const secondCmp = cards.nth(1).locator('button[aria-pressed]').nth(1);
    if ((await secondCmp.getAttribute('aria-pressed')) !== 'true') await secondCmp.click();
  }

  // 6. Wishlist & 7. Compare
  await page.goto(`${BASE_URL}/wishlist`, { waitUntil: 'networkidle' });
  await maybeScreenshot(page, `wishlist-${lang}-${suffix}.png`, () =>
    auditRoute(`wishlist-${lang}-${suffix}`),
  );

  await page.goto(`${BASE_URL}/compare`, { waitUntil: 'networkidle' });
  await maybeScreenshot(page, `compare-${lang}-${suffix}.png`, () =>
    auditRoute(`compare-${lang}-${suffix}`),
  );

  // 8. Product detail
  await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
  await page.locator('main article a[href^="/product/"]').first().click();
  await page.waitForURL(/\/product\//);
  await page.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  await maybeScreenshot(page, `product-${lang}-${suffix}.png`, () =>
    auditRoute(`product-${lang}-${suffix}`),
  );

  // Add item to cart
  const addBtn = page.locator('main button:has(svg.lucide-shopping-cart)').first();
  await addBtn.click();
  await page.waitForTimeout(350);

  // 9. Cart
  await page.goto(`${BASE_URL}/cart`, { waitUntil: 'networkidle' });
  await maybeScreenshot(page, `cart-${lang}-${suffix}.png`, () =>
    auditRoute(`cart-${lang}-${suffix}`),
  );

  // 10. Checkout
  await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'networkidle' });
  await maybeScreenshot(page, `checkout-${lang}-${suffix}.png`, () =>
    auditRoute(`checkout-${lang}-${suffix}`),
  );

  // Place COD order for Confirmation + Track Order
  await page.fill('#checkout-name', 'Արմեն Պողոսյան');
  await page.fill('#checkout-phone', '+37491234567');
  await page.fill('#checkout-email', 'armen@lumex.am');
  await page.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();
  await page.locator('#checkout-street').waitFor({ state: 'visible' });
  await page.fill('#checkout-street', 'Կոմիտասի պող. 15');
  await page.fill('#checkout-building', '4');
  await page.fill('#checkout-address', 'Երևան, Կոմիտասի պող. 15');
  await page.locator('#checkout-address').blur();
  const step2Next = page.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first();
  await step2Next.scrollIntoViewIfNeeded();
  await step2Next.click();
  await page.locator('input[type="radio"][value="cash_on_delivery"]').waitFor({ state: 'visible' });
  await page.locator('input[type="radio"][value="cash_on_delivery"]').check();
  await page.locator('main form div.flex.justify-end > button[type="button"]:not([inert] *)').first().click();
  await page.locator('main form button[type="submit"]').first().click();
  await page.waitForURL(/\/order-confirmation\/ORD-/, { timeout: 10000 });
  const ordMatch = new URL(page.url()).pathname.match(/ORD-[A-Z0-9-]+/i);
  const createdOrderId = ordMatch ? ordMatch[0] : '';

  // 11. Order Confirmation
  await maybeScreenshot(page, `confirmation-${lang}-${suffix}.png`, () =>
    auditRoute(`confirmation-${lang}-${suffix}`),
  );

  // 12. Track Order
  await page.goto(
    `${BASE_URL}/track-order?orderId=${encodeURIComponent(createdOrderId)}&phone=${encodeURIComponent('+37491234567')}`,
    { waitUntil: 'networkidle' },
  );
  if (createdOrderId) {
    await page.locator(`text=${createdOrderId}`).first().waitFor({ state: 'visible', timeout: 8000 });
  }
  await maybeScreenshot(page, `track-order-${lang}-${suffix}.png`, () =>
    auditRoute(`track-order-${lang}-${suffix}`),
  );

  // 13. Customer Account
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-email', 'customer1@lumex.am');
  await page.fill('#login-password', 'customer123');
  await page.locator('main form button[type="submit"]').click();
  await page.waitForURL(/\/account/);
  await maybeScreenshot(page, `account-${lang}-${suffix}.png`, () =>
    auditRoute(`account-${lang}-${suffix}`),
  );

  // 14. Admin Dashboard
  await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
  await page.fill('#admin-email', 'admin@lumex.am');
  await page.fill('#admin-password', 'admin123');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/admin$/);
  await page.locator('.recharts-surface').first().waitFor({ state: 'visible', timeout: 15000 });
  await maybeScreenshot(page, `admin-dashboard-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-dashboard-${lang}-${suffix}`),
  );

  // 15. Admin Products
  await page.goto(`${BASE_URL}/admin/products`, { waitUntil: 'networkidle' });
  await page
    .locator(viewport.width >= 768 ? 'tbody tr' : 'main h1')
    .first()
    .waitFor({ state: 'visible', timeout: 12000 });
  await maybeScreenshot(page, `admin-products-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-products-${lang}-${suffix}`),
  );

  // 16. Admin Orders
  await page.goto(`${BASE_URL}/admin/orders`, { waitUntil: 'networkidle' });
  await page
    .locator(viewport.width >= 768 ? 'tbody tr' : 'main h1')
    .first()
    .waitFor({ state: 'visible', timeout: 12000 });
  await maybeScreenshot(page, `admin-orders-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-orders-${lang}-${suffix}`),
  );

  // 16b. Admin Content hub + Home builder editor (WS2 CMS)
  await page.goto(`${BASE_URL}/admin/website`, { waitUntil: 'networkidle' });
  await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 12000 });
  await maybeScreenshot(page, `admin-content-hub-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-content-hub-${lang}-${suffix}`),
  );

  await page.goto(`${BASE_URL}/admin/website?tab=home&section=blocks`, { waitUntil: 'networkidle' });
  await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 12000 });
  await maybeScreenshot(page, `admin-content-home-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-content-home-${lang}-${suffix}`),
  );

  // 17. Admin Settings → Staff (Phase 05 §8: the users console is a tab now)
  await page.goto(`${BASE_URL}/admin/settings?tab=staff`, { waitUntil: 'networkidle' });
  await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 10000 });
  await maybeScreenshot(page, `admin-users-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-users-${lang}-${suffix}`),
  );

  // 18. Admin Settings
  await page.goto(`${BASE_URL}/admin/settings`, { waitUntil: 'networkidle' });
  await page.locator('#store-phone').waitFor({ state: 'visible', timeout: 10000 });
  await maybeScreenshot(page, `admin-settings-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-settings-${lang}-${suffix}`),
  );

  // 18b. Admin Finance (owner money view)
  await page.goto(`${BASE_URL}/admin/finance`, { waitUntil: 'networkidle' });
  await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 12000 });
  // Audit and capture the loaded KPI cards, not the skeleton state.
  await page.waitForFunction(
    () => Boolean(document.querySelector('main')?.innerText.includes('֏')),
    null,
    { timeout: 15000 },
  );
  await maybeScreenshot(page, `admin-finance-${lang}-${suffix}.png`, () =>
    auditRoute(`admin-finance-${lang}-${suffix}`),
  );

  // 19. Dev Styleguide
  await page.goto(`${BASE_URL}/dev/styleguide`, { waitUntil: 'networkidle' });
  await page.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  await maybeScreenshot(page, `styleguide-${lang}-${suffix}.png`, () =>
    auditRoute(`styleguide-${lang}-${suffix}`),
  );

  await context.close();
  return { consoleErrors, pageErrors };
}

async function runAfterInteractiveAndResponsiveChecks(browser) {
  const kbCtx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  const kbPage = await kbCtx.newPage();
  await kbPage.addInitScript(() => {
    window.localStorage.setItem('lumex_cookie_consent', 'accepted');
  });
  await kbPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

  const isReduced = await kbPage.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  assert(isReduced, 'Expected prefers-reduced-motion: reduce to match');

  const searchInput = kbPage.locator('header input').first();
  await searchInput.click();
  await searchInput.fill('Bosch');
  await kbPage.locator('header a[href^="/product/"]').first().waitFor({ state: 'visible', timeout: 8000 });
  await searchInput.press('ArrowDown');
  const activeOptionCount = await kbPage.locator('header [aria-selected="true"]').count();
  assert(activeOptionCount === 1, 'Expected ArrowDown in header search to highlight first suggestion');
  await searchInput.press('Enter');
  await kbPage.waitForURL(/\/product\//, { timeout: 8000 });

  await kbPage.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
  await kbPage.fill('#admin-email', 'admin@lumex.am');
  await kbPage.fill('#admin-password', 'admin123');
  await kbPage.locator('form button[type="submit"]').click();
  await kbPage.waitForURL(/\/admin$/);
  await kbPage.locator('body').click();
  await kbPage.keyboard.press('Shift+/');
  await kbPage.locator('[data-testid="admin-shortcuts-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
  await kbPage.keyboard.press('Escape');
  await kbPage.locator('[data-testid="admin-shortcuts-dialog"]').waitFor({ state: 'detached', timeout: 5000 });

  await kbCtx.close();
}

async function main() {
  if (!fs.existsSync('dist/index.html')) {
    throw new Error('dist/index.html missing. Run npm run build first.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', '4185', '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );

  let serverLogs = '';
  server.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  const executablePath = resolveExecutablePath();
  let browser;

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    const allConsoleErrors = [];
    const allPageErrors = [];

    const viewports = [
      { name: '375', width: 375, height: 812 },
      { name: '768', width: 768, height: 1024 },
      { name: '1280', width: 1280, height: 800 },
      { name: '1920', width: 1920, height: 1080 },
    ];

    for (const lang of ['hy', 'ru']) {
      for (const vp of viewports) {
        const res = await captureMatrixForLangAndViewport(
          browser,
          lang,
          { width: vp.width, height: vp.height },
          vp.name,
        );
        allConsoleErrors.push(...res.consoleErrors);
        allPageErrors.push(...res.pageErrors);
      }
    }

    if (MODE === 'after') {
      await runAfterInteractiveAndResponsiveChecks(browser);
    }

    assert(allConsoleErrors.length === 0, `Console errors: ${allConsoleErrors.join(' | ')}`);
    assert(allPageErrors.length === 0, `Page errors: ${allPageErrors.join(' | ')}`);

    const count = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.png')).length;
    console.log(
      `PASS: verify-ux (${MODE}) completed cleanly (${count} PNGs in ${OUT_DIR}).`,
    );
  } catch (err) {
    if (serverLogs) {
      console.error('Preview server logs:\n', serverLogs);
    }
    throw err;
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

