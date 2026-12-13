import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as esbuild from 'esbuild';

/**
 * LUMEX repo-hygiene guard (release gate).
 *
 * Static source scan enforcing the project's non-negotiable rules. Exits with a
 * non-zero code and a precise report whenever any violation is found.
 */

const SRC_ROOT = path.resolve(import.meta.dirname, '..', 'src');
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const JSON_MODE = process.argv.includes('--json');

/** Files permitted to contain literal hex/rgb (token definitions + chart theme + documented SVG assets). */
const COLOR_ALLOWLIST = [
  path.join('lib', 'chartTheme.ts'),
  'index.css',
  path.join('components', 'layout', 'Logo.tsx'),
];
/** Files permitted to reference the legacy PG- SKU (seed migration + its tests). */
const BRANDING_ALLOWLIST = [path.join('services', 'seed.ts')];

const ALLOWED_ROUNDED = new Set([
  'rounded-checkbox',
  'rounded-small',
  'rounded-category',
  'rounded-dialog',
  'rounded-control',
  'rounded-card',
  'rounded-hero',
  'rounded-full',
  'rounded-none',
  'rounded-inherit',
  'rounded-t-control',
  'rounded-b-control',
  'rounded-l-control',
  'rounded-r-control',
  'rounded-t-card',
  'rounded-b-card',
  'rounded-l-card',
  'rounded-r-card',
  'rounded-t-hero',
  'rounded-b-hero',
  'rounded-l-hero',
  'rounded-r-hero',
]);

const ALLOWED_SHADOW = new Set([
  'shadow-0',
  'shadow-1',
  'shadow-2',
  'shadow-3',
  'shadow-4',
  'shadow-5',
  'shadow-none',
  'shadow-edge',
  'shadow-soft',
  'shadow-card',
  'shadow-hover',
  'shadow-float',
]);

/** Rules contributed outside `RULES`: 3 i18n parity checks + 3 brand-surface checks. */
const EXTRA_CHECKS = 6;

const RULES = [
  {
    id: 'hardcoded-hex',
    pattern: /#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/,
    allow: (rel) => COLOR_ALLOWLIST.some((a) => rel.endsWith(a)),
    message: 'Hardcoded hex colour — use a design token from DESIGN_SYSTEM.md.',
  },
  {
    id: 'hardcoded-rgb-hsl',
    pattern: /\b(?:rgba?|hsla?)\s*\(/i,
    allow: (rel) => COLOR_ALLOWLIST.some((a) => rel.endsWith(a)),
    message: 'Hardcoded rgb/hsl colour — use a design token from DESIGN_SYSTEM.md.',
  },
  {
    id: 'arbitrary-color',
    pattern: /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow)-\[(?:#|rgb|hsl|oklch|var\(--(?!(?:shadow|radius|lumex|lime|graphite|ink|bg|surface|border|status)))/i,
    allow: (rel) => COLOR_ALLOWLIST.some((a) => rel.endsWith(a)),
    message: 'Arbitrary color utility — use a semantic LUMEX token.',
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
    pattern: /\b(?:bg|text|border|from|to|via|ring|fill|stroke|divide|outline|decoration|shadow)-(?:gray|slate|zinc|neutral|stone|emerald|green|teal|brand|champagne|obsidian)-\d/,
    allow: () => false,
    message: 'Stock or retired Tailwind palette class — use a LUMEX lime/graphite/semantic token.',
  },
  {
    id: 'inline-style-color',
    pattern: /style=\{\{[^}]*\b(?:color|backgroundColor|background|borderColor|fill|stroke)\s*:/i,
    allow: (rel) => COLOR_ALLOWLIST.some((a) => rel.endsWith(a)),
    message: 'Inline style color — use CSS tokens / Tailwind utility classes.',
  },
  {
    id: 'important-override',
    pattern: /!important/,
    allow: (rel) => rel === 'index.css',
    message: '`!important` override — resolve via clean specificity or variants.',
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
  // --- UI-layer data guards: visitor-facing copy/data must come from admin ---
  {
    id: 'hardcoded-contact',
    pattern:
      /(?:\+374[\d\s-]{6,})|(?:[A-Za-z0-9._%+-]+@(?:lumex\.am|gmail\.com|mail\.ru|yandex\.ru))|(?:https?:\/\/(?:www\.)?(?:t\.me|wa\.me|instagram\.com|facebook\.com|viber\.com))/,
    allow: (rel) => !isTokenScanTarget(rel),
    // Input masks (`placeholder="+374..."`) are format hints, not stored data.
    skipLine: (text) => /placeholder=/.test(text),
    message:
      'Hardcoded phone/email/social URL in the UI — read it from store settings or CMS content.',
  },
  {
    id: 'hardcoded-brand',
    pattern: /\bLUMEX\b/,
    allow: (rel) => !isTokenScanTarget(rel),
    // Dev-only console prefixes are diagnostics, not visitor-facing copy.
    skipLine: (text) => /console\.[a-z]+\(/.test(text),
    message:
      'Hardcoded brand name — resolve it via useSiteBrand()/DEFAULT_BRAND_NAME.',
  },
  {
    id: 'dead-href',
    pattern: /href=(?:["'`]#["'`]|\{\s*["'`]#["'`]\s*\})|on(?:Click|Change|Submit)=\{\(\)\s*=>\s*\{\s*\}\}/,
    allow: (rel) => !isTokenScanTarget(rel),
    message: 'Dead control — href="#" or an empty handler. Wire it to real behaviour or remove it.',
  },
  {
    id: 'native-mockapi-ui',
    pattern: /from\s+['"][^'"]*services\/mockApi/,
    allow: (rel) => !isTokenScanTarget(rel),
    message: 'UI must call the api facade (services/apiClient), never mockApi directly.',
  },
  {
    id: 'raw-query-key',
    pattern: /queryKey:\s*\[/,
    allow: (rel) => !isTokenScanTarget(rel),
    message: 'Inline query key — use the queryKeys factory so invalidation stays central.',
  },
  // --- Money guards: cost/margin never reach the storefront; tax math has one home ---
  {
    id: 'public-cost-leak',
    pattern: /\bcostPrice\b|\bgoodsCost\b|\.finance\b/,
    allow: (rel) => !isStorefrontPath(rel),
    message:
      'Cost/margin data referenced from a storefront file — costPrice and order.finance are admin-only.',
  },
  {
    id: 'manual-vat-math',
    pattern: /(?:\*\s*0\.2\b|\/\s*1\.2\b|\*\s*20\s*\/\s*(?:100|120)\b|\bvatRate\s*\/\s*100)/,
    allow: (rel) =>
      rel === path.join('lib', 'pricing.ts') ||
      rel === path.join('lib', 'finance.ts') ||
      /\.test\.tsx?$/.test(rel),
    message:
      'Hand-rolled VAT arithmetic — route every tax calculation through computeIncludedVat().',
  },
  // `ink-subtle` is documented for decorative icons, placeholders and dark surfaces.
  // As body copy on the light admin surfaces it fails WCAG AA contrast (axe: serious).
  {
    id: 'subtle-body-copy',
    pattern:
      /text-(?:micro|caption|small|body|large)\b(?:(?!["']).)*\btext-ink-subtle\b|\btext-ink-subtle\b(?:(?!["']).)*\btext-(?:micro|caption|small|body|large)\b/,
    allow: (rel) => !rel.startsWith(path.join('app', 'admin')),
    message:
      'text-ink-subtle used as body copy on a light surface — use text-ink-muted (AA contrast).',
  },
  // The type scale is fixed (DESIGN_SYSTEM.md §5): text-micro … text-display plus
  // the numeric text-price* ramp. Tailwind's default sizes are off-scale and
  // quietly break the vertical rhythm shared by the storefront and the admin.
  // `text-base` stays legal: it is the 16px mobile control floor that keeps iOS
  // from zooming into a focused field.
  {
    id: 'off-scale-type',
    pattern: /\btext-(?:xs|sm|lg|xl|[2-9]xl)\b|\btext-\[\d[^\]]*\]/,
    allow: (rel) => !isTokenScanTarget(rel),
    message:
      'Off-scale text size — use the type ramp (text-micro … text-display, text-price*). `text-base` is the only allowed Tailwind size (16px control floor).',
  },
  // Motion has one clock (src/lib/motion.ts → --motion-* custom properties).
  // A raw millisecond duration silently forks that clock: the interaction keeps
  // its old speed after a token change, and reduced-motion overrides read the
  // token, not the literal. Every transition must name a token instead.
  {
    id: 'raw-duration',
    pattern: /\bduration-\d+/,
    allow: (rel) => !isTokenScanTarget(rel),
    message:
      'Raw transition duration — use a motion token, e.g. duration-(--motion-button), duration-(--motion-hover), duration-(--motion-image).',
  },
  // `transition-all` animates every property, including ones that trigger
  // layout. Interactive surfaces should name colours, transform, shadow opacity
  // or an explicit arbitrary property list so hover/press stays compositor-only.
  {
    id: 'transition-all',
    pattern: /\btransition-all\b/,
    allow: (rel) => !isTokenScanTarget(rel),
    message:
      'transition-all — name the animated properties (`transition-[colors,transform,box-shadow]`, `transition-colors`) to keep interaction compositor-only.',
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

function isTokenScanTarget(rel) {
  return (
    (rel.startsWith(`app${path.sep}`) || rel.startsWith(`components${path.sep}`)) &&
    !/\.test\.tsx?$/.test(rel)
  );
}

/** Visitor-facing UI: app/public + shared components, excluding admin-only surfaces. */
function isStorefrontPath(rel) {
  if (/\.test\.tsx?$/.test(rel)) return false;
  if (rel.startsWith(`app${path.sep}`)) {
    return !rel.startsWith(path.join('app', 'admin'));
  }
  if (rel.startsWith(`components${path.sep}`)) {
    return !rel.startsWith(path.join('components', 'admin'));
  }
  return false;
}

function extractStringLiterals(line) {
  const literals = [];
  const re = /(['"`])((?:\\.|(?!\1).)*)\1/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    literals.push(m[2]);
  }
  return literals;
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
        const trimmed = text.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (rule.skipLine?.(text)) return;
        if (rule.pattern.test(text)) {
          violations.push({
            rule: rule.id,
            message: rule.message,
            file: rel,
            line: i + 1,
            text: trimmed.slice(0, 120),
          });
        }
      });
    }

    if (isTokenScanTarget(rel)) {
      lines.forEach((text, i) => {
        const trimmed = text.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        const literals = extractStringLiterals(text);
        if (literals.length === 0) return;

        for (const str of literals) {
          // Tailwind !important modifier like `!px-4` or `hover:!bg-...`
          if (/(?:^|\s)(?:[a-z0-9-]+:)*![a-z][a-z0-9-]*/.test(str)) {
            violations.push({
              rule: 'important-override',
              message: 'Tailwind `!` important modifier — resolve via clean specificity or variants.',
              file: rel,
              line: i + 1,
              text: trimmed.slice(0, 120),
            });
          }

          if (str.includes('var(--')) continue;

          const tokens = str.split(/\s+/);
          for (const rawTok of tokens) {
            const tok = rawTok.replace(/^(?:[a-z0-9-\[\]]+:)+/, '');
            if (/^rounded(?:-[a-z0-9\[\]_-]+)*$/.test(tok)) {
              if (!ALLOWED_ROUNDED.has(tok)) {
                violations.push({
                  rule: 'stray-rounded',
                  message: `Stray radius "${tok}" — use registered v6 checkbox/small/control/card/category/dialog/hero/full/none tokens.`,
                  file: rel,
                  line: i + 1,
                  text: trimmed.slice(0, 120),
                });
              }
            }
            if (/^shadow(?:-[a-z0-9\[\]_-]+)*$/.test(tok)) {
              if (
                !ALLOWED_SHADOW.has(tok) &&
                !/^shadow-(?:lime|status|ink|graphite|border|lumex)/.test(tok)
              ) {
                violations.push({
                  rule: 'stray-shadow',
                  message: `Stray shadow "${tok}" — use the registered shadow-0 through shadow-5 depth scale or shadow-none.`,
                  file: rel,
                  line: i + 1,
                  text: trimmed.slice(0, 120),
                });
              }
            }
          }
        }
      });
    }
  }
  return violations;
}

function flatten(tree, prefix = '', acc = new Set()) {
  if (!tree || typeof tree !== 'object') return acc;
  for (const [k, v] of Object.entries(tree)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flatten(v, full, acc);
    } else {
      acc.add(full);
    }
  }
  return acc;
}

function checkI18nParityAndKeys(violations) {
  const i18nPath = path.join(SRC_ROOT, 'lib', 'i18n.ts');
  const compiled = esbuild.buildSync({
    entryPoints: [i18nPath],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    logLevel: 'silent',
  });
  const mod = { exports: {} };
  const fn = new vm.Script(compiled.outputFiles[0].text, { filename: 'i18n.cjs' });
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (id === 'i18next') {
        return {
          default: {
            use: () => ({ init: () => Promise.resolve() }),
            init: () => Promise.resolve(),
          },
          use: () => ({ init: () => Promise.resolve() }),
          init: () => Promise.resolve(),
        };
      }
      if (id === 'react-i18next') {
        return { initReactI18next: { type: '3rdParty', init: () => {} } };
      }
      return {};
    },
    window: undefined,
    localStorage: undefined,
    console,
    process,
  };
  fn.runInNewContext(sandbox);
  const resources = mod.exports.resources || sandbox.module.exports.resources;
  if (!resources?.hy?.translation || !resources?.ru?.translation) {
    violations.push({
      rule: 'i18n-load',
      message: 'Failed to load hy/ru translation dictionaries from src/lib/i18n.ts.',
      file: 'lib/i18n.ts',
      line: 1,
      text: '',
    });
    return;
  }

  const hyKeys = flatten(resources.hy.translation);
  const ruKeys = flatten(resources.ru.translation);
  for (const k of hyKeys) {
    if (!ruKeys.has(k)) {
      violations.push({
        rule: 'i18n-missing-key',
        message: `Key "${k}" exists in hy but is missing in ru.`,
        file: 'lib/i18n.ts',
        line: 1,
        text: k,
      });
    }
  }
  for (const k of ruKeys) {
    if (!hyKeys.has(k)) {
      violations.push({
        rule: 'i18n-missing-key',
        message: `Key "${k}" exists in ru but is missing in hy.`,
        file: 'lib/i18n.ts',
        line: 1,
        text: k,
      });
    }
  }

  const files = collectFiles(SRC_ROOT).filter(
    (f) =>
      /\.(ts|tsx)$/.test(f) &&
      !f.endsWith('.test.ts') &&
      !f.endsWith('.test.tsx') &&
      !f.endsWith(path.join('lib', 'i18n.ts')) &&
      !f.endsWith(path.join('lib', 'legalContent.ts')),
  );
  const T_CALL = /(?:\bi18n\.t|\bt)\(\s*(['"])([A-Za-z0-9_.\-]+)\1/g;
  for (const file of files) {
    const rel = path.relative(SRC_ROOT, file);
    const content = fs.readFileSync(file, 'utf8');
    T_CALL.lastIndex = 0;
    let m;
    while ((m = T_CALL.exec(content)) !== null) {
      const key = m[2];
      if (!hyKeys.has(key) || !ruKeys.has(key)) {
        violations.push({
          rule: 'i18n-missing-key',
          message: `Missing translation key "${key}" in hy or ru.`,
          file: rel,
          line: content.slice(0, m.index).split(/\r?\n/).length,
          text: m[0],
        });
      }
    }
  }
}

/**
 * Brand surfaces live outside `src/`: the installed-app manifest, the identity
 * tile and the pre-hydration document head. They are static files, so nothing in
 * the application notices when they drift onto colors the repository never
 * approved, or when the head points at an asset that no longer exists.
 */
function checkBrandSurfaces(violations) {
  const css = fs.readFileSync(path.join(SRC_ROOT, 'index.css'), 'utf8');
  /** hex → token name, and token name → hex, both from the single token block. */
  const approvedColors = new Set();
  const tokenValues = new Map();
  for (const match of css.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\b/g)) {
    approvedColors.add(match[2].toUpperCase());
    tokenValues.set(match[1], match[2].toUpperCase());
  }

  const push = (rule, message, file, line, text) => {
    violations.push({ rule, message, file, line, text });
  };

  for (const rel of ['public/site.webmanifest', 'public/favicon.svg', 'index.html']) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    const lines = content.split(/\r?\n/);
    for (const match of content.matchAll(/#[0-9A-Fa-f]{6}\b/g)) {
      const hex = match[0].toUpperCase();
      if (approvedColors.has(hex)) continue;
      const line = content.slice(0, match.index).split(/\r?\n/).length;
      push(
        'brand-surface-color',
        `${hex} is not a src/index.css token — identity surfaces must reuse approved brand colors.`,
        `../${rel}`,
        line,
        lines[line - 1]?.trim() ?? '',
      );
    }
  }

  const manifestRel = 'public/site.webmanifest';
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, manifestRel), 'utf8'));
  } catch {
    push('brand-surface-token', 'site.webmanifest is not valid JSON.', `../${manifestRel}`, 1, '');
  }

  const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const expectations = [
    { label: 'manifest theme_color', actual: manifest?.theme_color, token: 'graphite-900', file: `../${manifestRel}` },
    { label: 'manifest background_color', actual: manifest?.background_color, token: 'bg-page', file: `../${manifestRel}` },
    { label: 'document theme-color', actual: html.match(/<meta name="theme-color" content="(#[0-9A-Fa-f]{6})"/i)?.[1], token: 'graphite-900', file: '../index.html' },
    { label: 'pre-hydration background', actual: html.match(/background-color:\s*(#[0-9A-Fa-f]{6})/i)?.[1], token: 'bg-page', file: '../index.html' },
  ];
  for (const { label, actual, token, file } of expectations) {
    const expected = tokenValues.get(token);
    if (!expected) continue;
    if (!actual || actual.toUpperCase() !== expected) {
      push(
        'brand-surface-token',
        `${label} must be ${token} (${expected}) so every browser surface matches the design system.`,
        file,
        1,
        actual ?? 'missing',
      );
    }
  }

  for (const match of html.matchAll(/(?:content|href)="(\/[^"]+)"/g)) {
    const asset = match[1].slice(1);
    if (fs.existsSync(path.join(REPO_ROOT, 'public', asset))) continue;
    push(
      'brand-surface-asset',
      `index.html references /${asset}, which does not exist in public/.`,
      '../index.html',
      1,
      match[0],
    );
  }
}

const violations = scan();
checkI18nParityAndKeys(violations);
checkBrandSurfaces(violations);

if (JSON_MODE) {
  const byRule = {};
  for (const v of violations) {
    byRule[v.rule] = (byRule[v.rule] || 0) + 1;
  }
  console.log(JSON.stringify({ total: violations.length, byRule, violations }, null, 2));
  process.exit(violations.length > 0 ? 1 : 0);
}

if (violations.length > 0) {
  console.error(`\ncheck:guards FAILED — ${violations.length} violation(s):\n`);
  for (const v of violations) {
    const where = v.file.startsWith('..') ? v.file.slice(3) : `src/${v.file}`;
    console.error(`  [${v.rule}] ${where}:${v.line} — ${v.message}`);
    if (v.text) console.error(`      ${v.text}\n`);
  }
  process.exit(1);
}

console.log(`check:guards PASS — ${RULES.length + EXTRA_CHECKS} hygiene & token rules clean across src/.`);

