import fs from 'node:fs';
import path from 'node:path';

/**
 * LUMEX repo-hygiene guard (release gate).
 *
 * Static source scan enforcing the project's non-negotiable rules. Exits with a
 * non-zero code and a precise report on the first violation category that fails,
 * so it can be wired into CI via `npm run check:guards`.
 *
 * Guards:
 *  1. hardcoded-hex   — colours must come from design tokens, not literal hex.
 *  2. raw-img         — images must go through <LumexImage />, never a raw <img>.
 *  3. viewport-100vh  — use 100dvh (mobile safe), never 100vh.
 *  4. palette-default — no stock Tailwind gray/slate/zinc/neutral/stone utilities.
 *  5. branding        — no legacy "ProGorcik" / "PG-" outside the seed migration path.
 *  6. suppression     — no @ts-ignore / @ts-expect-error / eslint-disable.
 *  7. explicit-any    — no `: any` / `as any` / `<any>`.
 *  8. raw-html        — no dangerouslySetInnerHTML (XSS surface).
 *
 * i18n key integrity is covered separately by src/lib/__tests__/i18nKeys.test.ts.
 */

const SRC_ROOT = path.resolve(import.meta.dirname, '..', 'src');

/** Files permitted to contain literal hex (token definitions + centralised chart theme mirrors). */
const HEX_ALLOWLIST = [path.join('lib', 'chartTheme.ts'), 'index.css'];
/** Files permitted to reference the legacy PG- SKU (seed migration + its tests). */
const BRANDING_ALLOWLIST = [path.join('services', 'seed.ts')];

const RULES = [
  {
    id: 'hardcoded-hex',
    pattern: /#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/,
    allow: (rel) => HEX_ALLOWLIST.some((a) => rel.endsWith(a)),
    message: 'Hardcoded hex colour — use a design token from DESIGN_SYSTEM.md.',
  },
  {
    id: 'raw-img',
    pattern: /<img[\s/>]/,
    allow: () => false,
    message: 'Raw <img> tag — use <LumexImage /> + studioImages.ts.',
  },
  {
    id: 'viewport-100vh',
    pattern: /100vh/,
    allow: () => false,
    message: '100vh found — use 100dvh for correct mobile viewport height.',
  },
  {
    id: 'palette-default',
    pattern: /\b(?:bg|text|border|from|to|via|ring|fill|stroke|divide|outline|decoration|shadow)-(?:gray|slate|zinc|neutral|stone)-\d/,
    allow: () => false,
    message: 'Stock Tailwind palette class — use a LUMEX colour token.',
  },
  {
    id: 'branding',
    pattern: /ProGorcik|PG-/,
    allow: (rel) =>
      BRANDING_ALLOWLIST.some((a) => rel.endsWith(a)) || /\.test\.tsx?$/.test(rel),
    message: 'Legacy branding leftover — product is LUMEX (SKU prefix LX-).',
  },
  {
    id: 'suppression',
    pattern: /@ts-ignore|@ts-expect-error|eslint-disable/,
    allow: () => false,
    message: 'Compiler/lint suppression — fix the underlying issue instead.',
  },
  {
    id: 'explicit-any',
    pattern: /:\s*any\b|\bas\s+any\b|<any>/,
    allow: () => false,
    message: 'Explicit `any` — use a precise type.',
  },
  {
    id: 'raw-html',
    pattern: /dangerouslySetInnerHTML/,
    allow: () => false,
    message: 'dangerouslySetInnerHTML — sanitise/avoid injecting raw HTML.',
  },
];

function collectFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      collectFiles(full, acc);
    } else if (/\.(ts|tsx|css)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      acc.push(full);
    }
  }
  return acc;
}

function scan() {
  const files = collectFiles(SRC_ROOT);
  const violations = [];
  for (const file of files) {
    const rel = path.relative(SRC_ROOT, file);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const rule of RULES) {
      if (rule.allow(rel)) continue;
      lines.forEach((text, i) => {
        // Ignore single-line comments so documented exceptions don't trip guards.
        const trimmed = text.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (rule.pattern.test(text)) {
          violations.push({ rule: rule.id, message: rule.message, file: rel, line: i + 1, text: trimmed.slice(0, 120) });
        }
      });
    }
  }
  return violations;
}

const violations = scan();

if (violations.length > 0) {
  console.error(`\ncheck:guards FAILED — ${violations.length} violation(s):\n`);
  for (const v of violations) {
    console.error(`  [${v.rule}] src/${v.file}:${v.line} — ${v.message}`);
    console.error(`      ${v.text}\n`);
  }
  process.exit(1);
}

console.log(`check:guards PASS — ${RULES.length} hygiene rules clean across src/.`);
