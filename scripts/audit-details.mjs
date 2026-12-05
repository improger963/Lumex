import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

/**
 * Deep presentation audit used by the polish pass.
 *
 * verify-ux proves routes are clean (axe, overflow, console). This script digs
 * into the things a pass/fail gate cannot express: exact elements behind
 * off-scale spacing/type, clipped text, floating-widget collisions with real
 * CTAs, and whether every interactive control visibly changes on hover.
 *
 * Usage: node scripts/audit-details.mjs --out=docs/polish/audit.json
 */

const BASE_URL = 'http://127.0.0.1:4187';
const outArg = process.argv.find((a) => a.startsWith('--out='));
const OUT_FILE = path.resolve(outArg ? outArg.slice('--out='.length) : 'docs/polish/audit.json');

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

const probe = () => {
  const offenders = [];
  const clipped = [];
  // Short, human-usable selector path for an element.
  const walk = (el) => {
    const parts = [];
    let node = el;
    let depth = 0;
    while (node && node.nodeType === 1 && depth < 5) {
      const tag = node.tagName.toLowerCase();
      const cls = (node.getAttribute('class') || '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 3)
        .join('.');
      const role = node.getAttribute('role');
      const testid = node.getAttribute('data-testid');
      let label = tag;
      if (testid) label += `[${testid}]`;
      else if (role) label += `[role=${role}]`;
      if (cls) label += `.${cls}`;
      parts.unshift(label);
      node = node.parentElement;
      depth += 1;
    }
    return parts.join(' > ');
  };

  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  for (const el of Array.from(document.querySelectorAll('body *'))) {
    if (!visible(el)) continue;
    const s = getComputedStyle(el);
    const fs = Math.round(parseFloat(s.fontSize) * 10) / 10;
    const props = [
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
    ];
    const cls = el.getAttribute('class') || '';
    // Auto margins land on arbitrary computed values by definition; only
    // authored spacing is a design-system question.
    const autoMargin =
      /\b(?:m[trblxy]?|mx|my)-auto\b/.test(cls) || /margin[^:]*:\s*auto/.test(el.getAttribute('style') || '');
    for (const prop of props) {
      if (autoMargin && prop.startsWith('margin')) continue;
      const raw = s[prop];
      if (!raw || raw === 'normal' || raw === 'auto') continue;
      const px = parseFloat(raw);
      if (!Number.isFinite(px) || px <= 0 || px > 128) continue;
      const rounded = Math.round(px * 10) / 10;
      const mod4 = Math.abs(rounded % 4);
      if (rounded > 2 && mod4 > 0.2 && Math.abs(mod4 - 4) > 0.2) {
        offenders.push({ px: rounded, prop, fontSize: fs, path: walk(el) });
      }
    }
    // Text clipped by a fixed box (ellipsis on a label that could wrap).
    const isSrOnly = /\bsr-only\b/.test(cls);
    if (
      !isSrOnly &&
      (s.overflow === 'hidden' || s.overflowX === 'hidden' || s.textOverflow === 'ellipsis') &&
      el.childNodes.length > 0 &&
      el.scrollWidth > el.clientWidth + 2 &&
      (el.textContent || '').trim().length > 0
    ) {
      clipped.push({
        text: (el.textContent || '').trim().slice(0, 48),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        path: walk(el),
      });
    }
  }

  // Floating fixed widgets vs. real controls. Only the widget's actual
  // clickable children count: a fixed wrapper's padded bounding box is
  // transparent and would report phantom overlaps.
  const collisions = [];
  const fixed = Array.from(document.querySelectorAll('body *')).filter((el) => {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed') return false;
    if (!visible(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 36 && r.height >= 36 && r.width <= 320 && r.height <= 320;
  });
  const widgetHits = [];
  for (const widget of fixed) {
    for (const child of Array.from(widget.querySelectorAll('button, a[href], [role="button"]'))) {
      if (!visible(child)) continue;
      widgetHits.push({ el: child, owner: widget, r: child.getBoundingClientRect() });
    }
  }
  const controls = Array.from(
    document.querySelectorAll('button, a[href], [role="button"], input, select'),
  ).filter((el) => visible(el) && !widgetHits.some((h) => h.el === el || h.owner.contains(el)));
  for (const hit of widgetHits) {
    for (const control of controls) {
      const cr = control.getBoundingClientRect();
      const ox = Math.min(hit.r.right, cr.right) - Math.max(hit.r.left, cr.left);
      const oy = Math.min(hit.r.bottom, cr.bottom) - Math.max(hit.r.top, cr.top);
      if (ox > 4 && oy > 4) {
        collisions.push({
          widget: walk(hit.owner),
          control: `${control.tagName.toLowerCase()} "${(control.textContent || control.getAttribute('aria-label') || '').trim().slice(0, 40)}"`,
          overlap: `${Math.round(ox)}x${Math.round(oy)}`,
        });
      }
    }
  }

  return {
    intlHy: new Intl.DateTimeFormat(['hy-AM', 'en-GB'], {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(2026, 11, 7, 12))),
    offenders,
    clipped,
    collisions,
  };
};

async function auditRoute(page, label) {
  const res = await page.evaluate(probe);
  return { route: label, ...res };
}

async function hoverCoverage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('lumex_lang', 'hy');
    localStorage.setItem('lumex_cookie_consent', 'accepted');
  });
  await page.goto(`${BASE_URL}/dev/styleguide`, { waitUntil: 'networkidle' });
  await page.waitForSelector('main button', { timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(300);

  const groups = [
    ['button', 'main button:not([disabled])'],
    ['link', 'main a[href]'],
    ['tab', 'main [role="tab"]'],
    ['checkbox', 'main [role="checkbox"], main [data-slot="checkbox"]'],
    ['switch', 'main [role="switch"], main [data-slot="switch"]'],
    ['input', 'main input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([aria-hidden="true"]):not([tabindex="-1"]):not([disabled])'],
  ];
  const results = [];
  for (const [name, selector] of groups) {
    const count = await page.locator(selector).count();
    let changed = 0;
    let sampled = 0;
    const unchanged = [];
    for (let i = 0; i < Math.min(count, 8); i += 1) {
      const el = page.locator(selector).nth(i);
      if (!(await el.isVisible().catch(() => false))) continue;
      const read = () =>
        el.evaluate((node) => {
          // Wrapper-based primitives (checkbox, switch, radio) paint their state
          // on a child span, so the signature has to include the subtree or the
          // audit reports a hover that genuinely happened as missing.
          const parts = [];
          const sig = (n) => {
            const s = getComputedStyle(n);
            return [
              s.backgroundColor,
              s.color,
              s.borderColor,
              s.boxShadow,
              s.transform,
              s.textDecorationLine,
              s.opacity,
            ].join(',');
          };
          parts.push(sig(node));
          for (const d of Array.from(node.querySelectorAll('*')).slice(0, 4)) {
            parts.push(sig(d));
          }
          return parts.join('|');
        });
      const before = await read();
      await el.hover().catch(() => undefined);
      await page.waitForTimeout(180);
      const after = await read();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(60);
      sampled += 1;
      if (before !== after) {
        changed += 1;
      } else {
        const label = await el
          .evaluate((node) => `${node.tagName.toLowerCase()} "${(node.textContent || node.getAttribute('aria-label') || '').trim().slice(0, 40)}" ${(node.getAttribute('class') || '').split(/\s+/).slice(0, 4).join('.')}`)
          .catch(() => 'unknown');
        unchanged.push(label);
      }
    }
    results.push({ kind: name, total: count, sampled, changed, unchanged });
  }

  // Focus-visible coverage: walk with the real Tab key so the browser enters
  // keyboard modality (a programmatic .focus() never sets :focus-visible on a
  // button and produced false failures before).
  await page.goto(`${BASE_URL}/dev/styleguide`, { waitUntil: 'networkidle' });
  const focus = { total: 0, withIndicator: 0, failures: [] };
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const has = (n) => {
        const s = getComputedStyle(n);
        const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
        const ring = s.boxShadow !== 'none';
        return outline || ring;
      };
      let visible = has(el);
      if (!visible) {
        for (const d of Array.from(el.querySelectorAll('*'))) {
          if (has(d)) {
            visible = true;
            break;
          }
        }
      }
      return {
        ok: visible,
        label: `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 32)}" ${(el.getAttribute('class') || '').split(/\s+/).slice(0, 4).join('.')}`,
      };
    });
    if (!info) break;
    focus.total += 1;
    if (info.ok) focus.withIndicator += 1;
    else focus.failures.push(info.label);
  }

  await ctx.close();
  return { hover: results, focus };
}

async function main() {
  if (!fs.existsSync('dist/index.html')) throw new Error('dist/index.html missing. Build first.');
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
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('lumex_lang', 'hy');
      localStorage.setItem('lumex_cookie_consent', 'accepted');
    });

    await page.goto(`${BASE_URL}/catalog?inStock=true`, { waitUntil: 'networkidle' });
    const prodHref = await page.evaluate(
      () => document.querySelector('main article a[href^="/product/"]')?.getAttribute('href') || '/catalog',
    );

    const publicRoutes = [
      ['/', 'home'],
      ['/catalog', 'catalog'],
      [prodHref, 'product'],
      ['/cart', 'cart'],
      ['/checkout', 'checkout'],
      ['/contact', 'contact'],
      ['/track-order', 'track-order'],
      ['/dev/styleguide', 'styleguide'],
    ];

    const routes = [];
    for (const [href, label] of publicRoutes) {
      await page.goto(`${BASE_URL}${href}`, { waitUntil: 'networkidle' });
      routes.push(await auditRoute(page, label));
    }

    // Add a product to the cart so the cart summary renders real content.
    await page.goto(`${BASE_URL}${prodHref}`, { waitUntil: 'networkidle' });
    const addBtn = page.locator('main button:has(svg.lucide-shopping-cart)').first();
    if (await addBtn.count()) {
      await addBtn.click();
      await page.waitForTimeout(300);
    }
    for (const [href, label] of [
      ['/cart', 'cart-filled'],
      ['/checkout', 'checkout-filled'],
    ]) {
      await page.goto(`${BASE_URL}${href}`, { waitUntil: 'networkidle' });
      routes.push(await auditRoute(page, label));
    }

    await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });
    await page.fill('#admin-email', 'admin@lumex.am');
    await page.fill('#admin-password', 'admin123');
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/\/admin$/);
    for (const [href, label] of [
      ['/admin', 'admin-dashboard'],
      ['/admin/orders', 'admin-orders'],
      ['/admin/products', 'admin-products'],
      ['/admin/users', 'admin-users'],
      ['/admin/settings', 'admin-settings'],
    ]) {
      await page.goto(`${BASE_URL}${href}`, { waitUntil: 'networkidle' });
      routes.push(await auditRoute(page, label));
    }

    await ctx.close();

    const interactions = await hoverCoverage(browser);

    const report = {
      timestamp: new Date().toISOString(),
      intlHy: routes[0]?.intlHy,
      interactions,
      routes,
    };
    fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2));

    for (const r of routes) {
      console.log(
        `${r.route.padEnd(18)} spacing:${String(r.offenders.length).padStart(3)} clipped:${String(
          r.clipped.length,
        ).padStart(3)} collisions:${r.collisions.length}`,
      );
    }
    console.log('hover:', JSON.stringify(interactions.hover));
    console.log('focus:', JSON.stringify(interactions.focus));
    console.log(`Intl hy-AM -> "${report.intlHy}"`);
    console.log(`audit written to ${OUT_FILE}`);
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
