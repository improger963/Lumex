import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

/**
 * Derives every browser and social identity surface from the approved brand
 * tokens instead of from hand-picked colors:
 *
 * - `public/favicon.svg`      — vector identity tile
 * - `public/icon-192.png`     — manifest / home-screen icon
 * - `public/icon-512.png`     — manifest / install icon
 * - `public/apple-touch-icon.png`
 * - `public/og-image.png`     — 1200×630 social sharing card
 *
 * Token values are read from `src/index.css` and the wordmark/slogan from
 * `src/lib/i18n.ts`, so the assets cannot drift from the design system or the
 * approved bilingual copy. Nothing here uses a color that is not a brand token.
 *
 * The raster passes reuse the headless Chromium already installed for the
 * Playwright suites (canvas `convertToBlob`), matching
 * `scripts/generate-studio-images.mjs`; no image dependency is added.
 *
 * Run: node scripts/generate-brand-assets.mjs
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const FONTS_DIR = path.join(PUBLIC_DIR, 'fonts');
const CSS_FILE = path.join(ROOT, 'src/index.css');
const I18N_FILE = path.join(ROOT, 'src/lib/i18n.ts');

/**
 * Existing mark geometry, unchanged: a rounded plate holding a four-point
 * concave star. `STAR_CONTROL` is the cubic control offset that reproduces the
 * astroid arc of the approved tile at mid-arc, so the SVG and the rasters are
 * the same drawing.
 */
const MARK = {
  viewBox: 64,
  plateRadius: 14 / 64,
  starRadius: 22 / 64,
  starControl: 0.6096,
};

/** Colors come from these tokens only. */
const TOKENS = {
  plate: 'lime-400',
  star: 'graphite-900',
  socialSurface: 'surface-dark',
  socialInk: 'ink-inverse',
  socialInkSecondary: 'ink-inverse-secondary',
  socialAccent: 'lime-400',
};

const ICONS = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'apple-touch-icon.png', size: 180 },
];

const SOCIAL = { file: 'og-image.png', width: 1200, height: 630 };

const FONT_FILES = {
  display: 'manrope-latin-wght-normal.woff2',
  armenian: 'noto-sans-armenian-armenian-wght-normal.woff2',
};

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

/** The star path, shared by the SVG and the raster passes. */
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

function faviconSvg(colors) {
  const { viewBox } = MARK;
  const center = viewBox / 2;
  const plateRadius = Number((viewBox * MARK.plateRadius).toFixed(2));
  const radius = viewBox * MARK.starRadius;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBox} ${viewBox}" fill="none">
  <rect width="${viewBox}" height="${viewBox}" rx="${plateRadius}" fill="${colors.plate}" />
  <path d="${starPath(center, center, radius)}" fill="${colors.star}" />
</svg>
`;
}

async function readFontDataUri(file) {
  const buffer = await fs.readFile(path.join(FONTS_DIR, file));
  return `data:font/woff2;base64,${buffer.toString('base64')}`;
}

async function encodeInPage(page, payload) {
  const result = await page.evaluate(async ({ job, mark }) => {
    const { kind, width, height, colors, copy, fonts, letterSpacing } = job;

    await document.fonts.load(`800 76px "LumexDisplay"`);
    await document.fonts.load(`400 36px "LumexArmenian"`);
    await document.fonts.ready;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable');

    const drawStar = (cx, cy, radius) => {
      const c = radius * mark.starControl;
      ctx.beginPath();
      ctx.moveTo(cx, cy - radius);
      ctx.bezierCurveTo(cx, cy - c, cx + c, cy, cx + radius, cy);
      ctx.bezierCurveTo(cx + c, cy, cx, cy + c, cx, cy + radius);
      ctx.bezierCurveTo(cx, cy + c, cx - c, cy, cx - radius, cy);
      ctx.bezierCurveTo(cx - c, cy, cx, cy - c, cx, cy - radius);
      ctx.closePath();
      ctx.fillStyle = colors.star;
      ctx.fill();
    };

    const drawTile = (x, y, size) => {
      ctx.beginPath();
      ctx.roundRect(x, y, size, size, size * mark.plateRadius);
      ctx.fillStyle = colors.plate;
      ctx.fill();
      drawStar(x + size / 2, y + size / 2, size * mark.starRadius);
    };

    if (kind === 'icon') {
      const size = width;
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, size * mark.plateRadius);
      ctx.fillStyle = colors.plate;
      ctx.fill();
      drawStar(size / 2, size / 2, size * mark.starRadius);
    }

    if (kind === 'social') {
      ctx.fillStyle = colors.socialSurface;
      ctx.fillRect(0, 0, width, height);

      const left = 96;
      const tile = 96;
      const tileTop = 176;
      drawTile(left, tileTop, tile);

      const wordmarkBaseline = tileTop + tile + 80;
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = colors.socialInk;
      ctx.font = '800 76px "LumexDisplay", sans-serif';
      ctx.letterSpacing = letterSpacing;
      ctx.fillText(copy.name, left, wordmarkBaseline);

      ctx.fillStyle = colors.socialInkSecondary;
      ctx.font = '400 36px "LumexArmenian", "LumexDisplay", sans-serif';
      ctx.letterSpacing = '0.2px';
      ctx.fillText(copy.tagline, left, wordmarkBaseline + 58);

      ctx.fillStyle = colors.socialAccent;
      ctx.fillRect(left, wordmarkBaseline + 100, 64, 2);
    }

    const dataUrl = canvas.toDataURL('image/png');
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), width, height };
  }, { job: payload.job, mark: MARK });

  return { buffer: Buffer.from(result.base64, 'base64'), width: result.width, height: result.height };
}

async function main() {
  const [css, i18n] = await Promise.all([
    fs.readFile(CSS_FILE, 'utf8'),
    fs.readFile(I18N_FILE, 'utf8'),
  ]);

  const colors = {
    plate: readToken(css, TOKENS.plate),
    star: readToken(css, TOKENS.star),
    socialSurface: readToken(css, TOKENS.socialSurface),
    socialInk: readToken(css, TOKENS.socialInk),
    socialInkSecondary: readToken(css, TOKENS.socialInkSecondary),
    socialAccent: readToken(css, TOKENS.socialAccent),
  };
  const copy = readBrandCopy(i18n);

  const [displayFont, armenianFont] = await Promise.all([
    readFontDataUri(FONT_FILES.display),
    readFontDataUri(FONT_FILES.armenian),
  ]);

  const svg = faviconSvg(colors);
  await fs.writeFile(path.join(PUBLIC_DIR, 'favicon.svg'), svg, 'utf8');
  console.log(`wrote favicon.svg (${Buffer.byteLength(svg)} bytes) — ${colors.plate} / ${colors.star}`);

  const browser = await chromium.launch({
    executablePath: resolveExecutablePath(),
    args: ['--disable-gpu', '--no-sandbox'],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(
      `<!doctype html><html><head><style>
        @font-face {
          font-family: 'LumexDisplay';
          src: url(${displayFont}) format('woff2');
          font-weight: 100 800;
          font-style: normal;
        }
        @font-face {
          font-family: 'LumexArmenian';
          src: url(${armenianFont}) format('woff2');
          font-weight: 100 800;
          font-style: normal;
        }
      </style></head><body></body></html>`,
      { waitUntil: 'domcontentloaded' },
    );

    for (const icon of ICONS) {
      const { buffer } = await encodeInPage(page, {
        job: { kind: 'icon', width: icon.size, height: icon.size, colors },
      });
      await fs.writeFile(path.join(PUBLIC_DIR, icon.file), buffer);
      console.log(`wrote ${icon.file} (${buffer.byteLength} bytes)`);
    }

    const social = await encodeInPage(page, {
      job: {
        kind: 'social',
        width: SOCIAL.width,
        height: SOCIAL.height,
        colors,
        copy,
        letterSpacing: '1.5px',
      },
    });
    await fs.writeFile(path.join(PUBLIC_DIR, SOCIAL.file), social.buffer);
    console.log(
      `wrote ${SOCIAL.file} (${social.buffer.byteLength} bytes) — "${copy.name}" / "${copy.tagline}"`,
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
