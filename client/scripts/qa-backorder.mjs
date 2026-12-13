/**
 * Workstream 07 — backorder / pre-order purchase probe (brief §08).
 *
 * The storefront advertises on-order products as buyable while the store allows
 * on-order purchases. This probe walks that promise end to end:
 *
 *   A  an on-order product (stock 0, availabilityType "on_order") exists
 *   B  its product page offers the purchase CTA
 *   C  the cart keeps the line and keeps checkout reachable
 *   D  the checkout page raises no blocking issue for the line
 *
 * Runs against the production preview with disposable browser contexts only.
 *
 * Usage: node scripts/qa-backorder.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

const BASE_URL = process.env.PROBE_URL || 'http://127.0.0.1:4195';
const OUT_DIR = path.resolve(process.env.QA_OUT_DIR || path.join('..', 'lumex-qa-ws7'));
const JSON_MODE = process.argv.includes('--json');

const checks = [];
function record(id, label, ok, detail = '') {
  checks.push({ id, label, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id} · ${label}${detail ? ` — ${detail}` : ''}`);
}

async function waitForServer(url, timeoutMs = 30000) {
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

async function run() {
  if (!fs.existsSync('dist/index.html')) throw new Error('dist/index.html missing. Run npm run build first.');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let server;
  if (!process.env.PROBE_URL) {
    server = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--port', '4195', '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    );
  }
  const executablePath = resolveExecutablePath();
  let browser;

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.localStorage.setItem('lumex_lang', 'hy');
      window.localStorage.setItem('lumex_cookie_consent', 'accepted');
    });

    // Seed the isolated profile by loading the app once, then pick a product the
    // store itself classifies as purchasable-on-order.
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    const candidate = await page.evaluate(async () => {
      const request = indexedDB.open('lumex_db');
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction('products', 'readonly');
      const store = tx.objectStore('products');
      const all = await new Promise((resolve, reject) => {
        const get = store.getAll();
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
      const match = all.find(
        (p) => p.active && p.stock === 0 && p.availabilityType === 'on_order',
      );
      return match ? { id: match.id, slug: match.slug, sku: match.sku } : null;
    });
    record(
      'A/on-order-exists',
      'an active on-order product exists in the seeded catalog',
      Boolean(candidate),
      candidate ? `${candidate.sku} (${candidate.slug})` : 'none seeded',
    );
    if (!candidate) {
      throw new Error('no on-order product to exercise');
    }

    await page.goto(`${BASE_URL}/product/${candidate.slug}`, { waitUntil: 'domcontentloaded' });
    const cta = page.locator('main button:has(svg.lucide-shopping-cart)').first();
    await cta.waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(600); // let the delivery estimate settle
    const ctaEnabled = await cta.isEnabled();
    record(
      'B/product-cta',
      'product page keeps the purchase CTA enabled for an on-order item',
      ctaEnabled,
      `enabled=${ctaEnabled}`,
    );

    if (!ctaEnabled) throw new Error('CTA disabled, cannot continue');
    await cta.click();
    await page.goto(`${BASE_URL}/cart`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    const cartText = await page.locator('main').innerText();
    const cartLines = await page.locator('main img, main [role="img"]').count();
    const checkoutCta = page.locator('main button:has(svg.lucide-arrow-right):visible').first();
    const cartCheckoutEnabled = (await checkoutCta.count()) > 0 && (await checkoutCta.isEnabled());
    record(
      'C/cart-line',
      'the on-order line stays in the cart',
      cartLines > 0,
      `images=${cartLines}`,
    );
    record(
      'C/cart-checkout',
      'cart keeps checkout reachable for an on-order line',
      cartCheckoutEnabled,
      `enabled=${cartCheckoutEnabled} outOfStockCopy=${/սպառվել/.test(cartText)}`,
    );

    await page.goto(`${BASE_URL}/checkout`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    const blockingBanner = await page.locator('[data-testid="checkout-blocking-issues"]').count();
    record(
      'D/checkout-gate',
      'checkout raises no blocking stock issue for an on-order line',
      blockingBanner === 0,
      `blockingBanners=${blockingBanner}`,
    );

    await context.close();
  } finally {
    if (browser) await browser.close();
    if (server?.pid) {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  }

  const failed = checks.filter((c) => !c.ok);
  fs.writeFileSync(path.join(OUT_DIR, 'qa-backorder.json'), JSON.stringify({ checks }, null, 2));
  if (JSON_MODE) console.log(JSON.stringify({ total: checks.length, failed: failed.length, checks }, null, 2));
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed. artifacts: ${OUT_DIR}`);
  if (failed.length) process.exitCode = 1;
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
