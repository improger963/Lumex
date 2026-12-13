import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Writes the editable social/external brand templates from the same tokens the
 * app renders, so campaign artwork starts from approved values instead of
 * re-typed hexes or a redrawn mark.
 *
 * Output (all vector, so the copy stays editable in Illustrator/Figma):
 *
 * - `docs/brand/social/lumex-post-square-1080.svg`         — feed post, dark
 * - `docs/brand/social/lumex-post-square-1080-light.svg`    — feed post, light
 * - `docs/brand/social/lumex-post-portrait-1080x1350.svg`   — portrait feed
 * - `docs/brand/social/lumex-story-1080x1920.svg`           — story / reel cover
 * - `docs/brand/social/README.md`                           — usage spec
 *
 * Color values are read from `src/index.css` and the wordmark/slogan from
 * `src/lib/i18n.ts`, so the templates cannot drift from the design system or
 * the approved bilingual copy. The mark geometry matches
 * `src/components/brand/BrandMark.tsx` and `scripts/generate-brand-assets.mjs`.
 *
 * Run: npm run assets:social
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'brand', 'social');
const CSS_FILE = path.join(ROOT, 'src/index.css');
const I18N_FILE = path.join(ROOT, 'src/lib/i18n.ts');

/** Same geometry as the in-app mark and the generated browser assets. */
const MARK = {
  viewBox: 64,
  plateRadius: 14,
  starRadius: 22,
  starControl: 0.6096,
};

/**
 * Each theme names tokens only. `readToken` resolves them from `src/index.css`,
 * so a palette revision flows into every template on the next run.
 */
const THEMES = {
  dark: {
    background: 'surface-dark',
    title: 'ink-inverse',
    subtitle: 'ink-inverse-secondary',
    accent: 'lime-400',
    plate: 'lime-400',
    star: 'graphite-900',
    guide: 'lime-400',
  },
  light: {
    background: 'bg-page',
    title: 'ink-primary',
    subtitle: 'ink-secondary',
    accent: 'lime-700',
    plate: 'lime-400',
    star: 'graphite-900',
    guide: 'lime-600',
  },
};

/**
 * Layouts carry sizes only; every color comes from the theme. `copySlot` is the
 * area reserved for campaign copy — drawn as a guide, never filled with text,
 * so a template cannot ship an unapproved claim.
 */
const FORMATS = [
  {
    file: 'lumex-post-square-1080.svg',
    label: 'Feed post · 1:1',
    width: 1080,
    height: 1080,
    theme: 'dark',
    layout: {
      margin: 96,
      top: 96,
      tile: 112,
      wordmarkSize: 124,
      wordmarkAfterTile: 118,
      sloganSize: 48,
      copySlot: { y: 620, height: 268 },
    },
  },
  {
    file: 'lumex-post-square-1080-light.svg',
    label: 'Feed post · 1:1 · light surface',
    width: 1080,
    height: 1080,
    theme: 'light',
    layout: {
      margin: 96,
      top: 96,
      tile: 112,
      wordmarkSize: 124,
      wordmarkAfterTile: 118,
      sloganSize: 48,
      copySlot: { y: 620, height: 268 },
    },
  },
  {
    file: 'lumex-post-portrait-1080x1350.svg',
    label: 'Portrait feed · 4:5',
    width: 1080,
    height: 1350,
    theme: 'dark',
    layout: {
      margin: 96,
      top: 128,
      tile: 120,
      wordmarkSize: 132,
      wordmarkAfterTile: 126,
      sloganSize: 52,
      copySlot: { y: 820, height: 434 },
    },
  },
  {
    file: 'lumex-story-1080x1920.svg',
    label: 'Story / reel cover · 9:16',
    width: 1080,
    height: 1920,
    theme: 'dark',
    layout: {
      margin: 96,
      /** Story chrome (avatar, caption, reply bar) eats the top and bottom. */
      safeBottom: 320,
      top: 320,
      tile: 128,
      wordmarkSize: 132,
      wordmarkAfterTile: 126,
      sloganSize: 52,
      copySlot: { y: 900, height: 560 },
    },
  },
];

/** Resolves a raw hex or a semantic alias (`var(--graphite-900)`) from :root. */
function readToken(css, name, depth = 0) {
  if (depth > 4) {
    throw new Error(`Token --${name} resolves through too many aliases`);
  }
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{3,8}|var\\(--[a-z0-9-]+\\))`, 'i'));
  if (!match) {
    throw new Error(`Token --${name} is missing from src/index.css`);
  }
  const alias = match[1].match(/^var\(--([a-z0-9-]+)\)$/i);
  if (alias) {
    return readToken(css, alias[1], depth + 1);
  }
  return match[1].toUpperCase();
}

function readBrandCopy(source) {
  const start = source.indexOf('brand: {');
  if (start === -1) {
    throw new Error('The hy `brand` dictionary is missing from src/lib/i18n.ts');
  }
  const block = source.slice(start, source.indexOf('},', start));
  const name = block.match(/name:\s*'([^']+)'/);
  const tagline = block.match(/tagline:\s*'([^']+)'/);
  if (!name || !tagline) {
    throw new Error('`brand.name` or `brand.tagline` is missing from src/lib/i18n.ts');
  }
  return { name: name[1], tagline: tagline[1] };
}

function escapeXml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Four-point star centred on (cx, cy), matching the identity tile. */
function starPath(cx, cy, radius) {
  const c = radius * MARK.starControl;
  const round = (value) => Number(value.toFixed(2));
  return [
    `M ${round(cx)} ${round(cy - radius)}`,
    `C ${round(cx)} ${round(cy - c)} ${round(cx + c)} ${round(cy)} ${round(cx + radius)} ${round(cy)}`,
    `C ${round(cx + c)} ${round(cy)} ${round(cx)} ${round(cy + c)} ${round(cx)} ${round(cy + radius)}`,
    `C ${round(cx)} ${round(cy + c)} ${round(cx - c)} ${round(cy)} ${round(cx - radius)} ${round(cy)}`,
    `C ${round(cx - c)} ${round(cy)} ${round(cx)} ${round(cy - c)} ${round(cx)} ${round(cy - radius)}`,
    'Z',
  ].join(' ');
}

function identityTile(x, y, size, colors) {
  const plateRadius = Number(((size * MARK.plateRadius) / MARK.viewBox).toFixed(2));
  const starRadius = (size * MARK.starRadius) / MARK.viewBox;
  const centerX = x + size / 2;
  const centerY = y + size / 2;
  return [
    `    <rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${plateRadius}" fill="${colors.plate}" />`,
    `    <path d="${starPath(centerX, centerY, starRadius)}" fill="${colors.star}" />`,
  ].join('\n');
}

function guides({ width, height, layout, colors, label, copySlot }) {
  const { margin } = layout;
  const safeBottom = layout.safeBottom ?? margin;
  const stroke = colors.guide;
  const lines = [
    `  <g id="safe-area-guides" fill="none" stroke="${stroke}" stroke-opacity="0.55" stroke-width="2">`,
    `    <rect x="${margin}" y="${margin}" width="${width - margin * 2}" height="${height - margin - safeBottom}" stroke-dasharray="10 12" />`,
    `    <rect x="${copySlot.x}" y="${copySlot.y}" width="${width - margin * 2}" height="${copySlot.height}" stroke-dasharray="4 10" />`,
    '  </g>',
    '  <g id="guide-labels" fill="' + stroke + '" fill-opacity="0.75" font-family="JetBrains Mono, ui-monospace, monospace" font-size="20" letter-spacing="1">',
    `    <text x="${margin}" y="${margin - 18}">${escapeXml(label)}</text>`,
    `    <text x="${copySlot.x}" y="${copySlot.y - 18}">CAMPAIGN COPY SLOT</text>`,
    '  </g>',
  ];
  return lines.join('\n');
}

function renderTemplate({ width, height, label, format, colors, copy }) {
  const { layout } = format;
  const { margin, top, tile, wordmarkSize, wordmarkAfterTile, sloganSize } = layout;
  const copySlot = {
    x: margin,
    y: layout.copySlot.y,
    height: layout.copySlot.height,
  };

  const wordmarkBaseline = top + tile + wordmarkAfterTile;
  const ruleY = wordmarkBaseline + Math.round(wordmarkSize * 0.36);
  const ruleWidth = Math.round(width * 0.11);
  const ruleHeight = Math.max(3, Math.round(width * 0.004));
  const sloganBaseline = ruleY + Math.round(sloganSize * 1.9);
  const tracking = Number((width * 0.0055).toFixed(2));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">
  <!--
    LUMEX brand template — ${label}
    Generated by scripts/generate-social-templates.mjs. Do not retype colors:
    ${Object.entries(colors).map(([role, hex]) => `${role}: ${hex}`).join(', ')}
    Mark source: src/components/brand/BrandMark.tsx
    Delete the #safe-area-guides and #guide-labels groups before export.
  -->
  <title>LUMEX — ${escapeXml(label)}</title>
  <desc>Editable LUMEX social template derived from the design tokens in src/index.css.</desc>
  <rect id="surface" width="${width}" height="${height}" fill="${colors.background}" />
  <g id="lockup">
${identityTile(margin, top, tile, colors)}
    <text x="${margin}" y="${wordmarkBaseline}" fill="${colors.title}" font-family="Manrope, Noto Sans Armenian, sans-serif" font-size="${wordmarkSize}" font-weight="800" letter-spacing="${tracking}">${escapeXml(copy.name)}</text>
    <rect x="${margin}" y="${ruleY}" width="${ruleWidth}" height="${ruleHeight}" fill="${colors.accent}" />
    <text x="${margin}" y="${sloganBaseline}" fill="${colors.subtitle}" font-family="Noto Sans Armenian, Manrope, sans-serif" font-size="${sloganSize}" font-weight="500">${escapeXml(copy.tagline)}</text>
  </g>
${guides({ width, height, layout, colors, label, copySlot })}
</svg>
`;
}

function readme(files, colors) {
  const table = files.map((f) => `| \`${f.file}\` | ${f.width}×${f.height} | ${f.label} |`).join('\n');
  return `# LUMEX social & external templates

Editable, token-derived artwork for social posts, stories and external placement.
Everything here is a vector source file: open it, replace the campaign copy slot,
export. Nothing in this folder is a finished campaign — the copy slot is
intentionally empty so no unapproved claim ships.

## Files

| File | Size | Use |
| --- | --- | --- |
${table}

## Regenerate

\`\`\`bash
npm run assets:social
\`\`\`

The generator reads color values from \`src/index.css\` and the wordmark/slogan
from \`src/lib/i18n.ts\` (hy \`brand.name\` / \`brand.tagline\`). Never hand-edit the
fill values in the SVGs: change the token, re-run the script, re-export.

Current token values on this run: ${Object.entries(colors).map(([role, hex]) => `\`${role}\` ${hex}`).join(' · ')}.

## The mark

The identity tile (lime plate + graphite four-point star) is the same drawing
as \`src/components/brand/BrandMark.tsx\` and the generated favicon/install icons.
Copy the \`#lockup\` group; never redraw the star by hand, and never recolor the
star — it stays graphite on the lime plate.

## Rules

- Background is \`surface-dark\` or \`bg-page\`. No third surface.
- Text is \`ink-inverse\` / \`ink-inverse-secondary\` on dark, \`ink-primary\` /
  \`ink-secondary\` on light. Lime is the accent rule only — never body text.
- One campaign message per post, set in Manrope (Latin/digits) and Noto Sans
  Armenian (Armenian), max two lines inside the copy slot.
- Keep the outer dashed margin and the copy slot free of platform UI (avatars,
  captions, story controls). The story template reserves 320 px top and bottom.
- Delete \`#safe-area-guides\` and \`#guide-labels\` before export.
- Fonts are the brand files in \`public/fonts/\`; install them locally so the text
  stays editable instead of being converted to outlines.

## Related

- \`LUMEX_BRAND_GUIDELINES.md\` §20 — external and social identity standards.
- \`DESIGN_SYSTEM.md\` — technical token authority.
- \`scripts/generate-brand-assets.mjs\` — favicon, install icons, 1200×630 share card.
`;
}

async function main() {
  const [css, i18n] = await Promise.all([
    fs.readFile(CSS_FILE, 'utf8'),
    fs.readFile(I18N_FILE, 'utf8'),
  ]);
  const copy = readBrandCopy(i18n);

  const themes = Object.fromEntries(
    Object.entries(THEMES).map(([name, roles]) => [
      name,
      Object.fromEntries(Object.entries(roles).map(([role, token]) => [role, readToken(css, token)])),
    ]),
  );

  await fs.mkdir(OUT_DIR, { recursive: true });

  for (const format of FORMATS) {
    const colors = themes[format.theme];
    const svg = renderTemplate({
      width: format.width,
      height: format.height,
      label: format.label,
      format,
      colors,
      copy,
    });
    await fs.writeFile(path.join(OUT_DIR, format.file), svg, 'utf8');
    console.log(`wrote ${format.file} (${Buffer.byteLength(svg)} bytes) — "${copy.name}" / "${copy.tagline}"`);
  }

  const doc = readme(FORMATS, themes.dark);
  await fs.writeFile(path.join(OUT_DIR, 'README.md'), doc, 'utf8');
  console.log(`wrote README.md (${Buffer.byteLength(doc)} bytes)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
