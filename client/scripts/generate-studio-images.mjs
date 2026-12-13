import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

/**
 * Derives the responsive WebP photography consumed by
 * `src/lib/studioImages.ts`, `src/lib/seo.ts` and the OG tags in `index.html`
 * from the full-resolution originals kept in `src/assets/images`.
 *
 * The encoder is the headless Chromium already installed for the Playwright
 * E2E suites (canvas `convertToBlob`), so this needs no extra image dependency.
 *
 * Every output may declare an `aspect` (width / height). The encoder then
 * cover-crops the master to that ratio before scaling, so a campaign frame and
 * the same scene on a phone stay deliberate compositions instead of a squashed
 * single crop. Sources may be absolute paths, which lets generated masters live
 * outside the shipped asset directory.
 *
 * Run: node scripts/generate-studio-images.mjs
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMAGES_DIR = path.resolve(__dirname, '../src/assets/images');
/** Full-resolution campaign masters. Generated artwork is not committed. */
const MASTERS_DIR = path.resolve(__dirname, '../.artwork');
const WEBP_QUALITY = 0.82;

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const MANIFEST = [
  {
    source: 'hero_lumex_tools_1796067151938.jpg',
    outputs: [
      { file: 'hero_lumex_tools_1200.webp', width: 1200 },
      { file: 'hero_lumex_tools_640.webp', width: 640 },
    ],
  },
  {
    source: 'cat_drills_studio_1796235826522.jpg',
    outputs: [
      { file: 'cat_drills_studio_800.webp', width: 800 },
      { file: 'cat_drills_studio_400.webp', width: 400 },
    ],
  },
  {
    source: 'cat_hammer_studio_1796235826245.jpg',
    outputs: [
      { file: 'cat_hammer_studio_800.webp', width: 800 },
      { file: 'cat_hammer_studio_400.webp', width: 400 },
    ],
  },
  {
    source: 'cat_grinder_studio_1796235826526.jpg',
    outputs: [
      { file: 'cat_grinder_studio_800.webp', width: 800 },
      { file: 'cat_grinder_studio_400.webp', width: 400 },
    ],
  },
  {
    source: 'cat_laser_studio_1796235826502.jpg',
    outputs: [
      { file: 'cat_laser_studio_800.webp', width: 800 },
      { file: 'cat_laser_studio_400.webp', width: 400 },
    ],
  },
  {
    source: 'cat_saw_studio_1796235827606.jpg',
    outputs: [
      { file: 'cat_saw_studio_800.webp', width: 800 },
      { file: 'cat_saw_studio_400.webp', width: 400 },
    ],
  },
  {
    source: 'cat_handtools_studio_1796235828128.jpg',
    outputs: [
      { file: 'cat_handtools_studio_800.webp', width: 800 },
      { file: 'cat_handtools_studio_400.webp', width: 400 },
    ],
  },
];

// Campaign frames: desktop is a wide editorial composition, mobile is an
// independently reframed portrait master rather than a crop of the desktop one.
const HERO_DESKTOP_ASPECT = 2400 / 1100;
const HERO_MOBILE_ASPECT = 1024 / 1280;
const CATEGORY_ASPECT = 3 / 4;

const CAMPAIGN_ASSETS = [
  'brand-world',
  'professional-tools',
  'hand-tools',
  'new-arrivals',
  'materials',
  'selected-offers',
];

const CATEGORY_ASSETS = [
  'cordless-screwdrivers',
  'jigsaws',
  'welding-equipment',
  'air-compressors',
  'pressure-washers',
  'sanders-polishers',
  'routers-planers',
  'generators',
  'ladders-scaffolding',
  'safety-gear',
  'tool-storage',
  'garden-power-tools',
  'consumables-bits',
];

const CAMPAIGN_MANIFEST = CAMPAIGN_ASSETS.flatMap((id) => [
  {
    source: `hero-${id}-desktop.png`,
    outputs: [
      { file: `hero-${id}-desktop-1600.webp`, width: 1600, aspect: HERO_DESKTOP_ASPECT },
      { file: `hero-${id}-desktop-1000.webp`, width: 1000, aspect: HERO_DESKTOP_ASPECT },
    ],
  },
  {
    source: `hero-${id}-mobile.png`,
    outputs: [
      { file: `hero-${id}-mobile-900.webp`, width: 900, aspect: HERO_MOBILE_ASPECT },
      { file: `hero-${id}-mobile-560.webp`, width: 560, aspect: HERO_MOBILE_ASPECT },
    ],
  },
]);

const CATEGORY_MANIFEST = CATEGORY_ASSETS.map((id) => ({
  source: `category-${id}.png`,
  outputs: [
    { file: `category-${id}-800.webp`, width: 800, aspect: CATEGORY_ASPECT },
    { file: `category-${id}-400.webp`, width: 400, aspect: CATEGORY_ASPECT },
  ],
}));

MANIFEST.push(...CAMPAIGN_MANIFEST, ...CATEGORY_MANIFEST);

async function encodeInPage(page, dataUri, output) {
  return page.evaluate(
    async ({ dataUri, targetWidth, aspect, quality }) => {
      const sourceBlob = await (await fetch(dataUri)).blob();
      const bitmap = await createImageBitmap(sourceBlob);
      // Never upscale: a derivative can only be as wide as its original.
      const width = Math.min(targetWidth, bitmap.width);
      const height = aspect
        ? Math.round(width / aspect)
        : Math.round((bitmap.height * width) / bitmap.width);

      // Cover-crop the master to the target ratio, centred on the subject.
      const scale = Math.max(width / bitmap.width, height / bitmap.height);
      const cropWidth = Math.min(bitmap.width, width / scale);
      const cropHeight = Math.min(bitmap.height, height / scale);
      const cropX = (bitmap.width - cropWidth) / 2;
      const cropY = (bitmap.height - cropHeight) / 2;

      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2d context unavailable');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, cropX, cropY, cropWidth, cropHeight, 0, 0, width, height);
      const outBlob = await canvas.convertToBlob({ type: 'image/webp', quality });
      const bytes = new Uint8Array(await outBlob.arrayBuffer());
      let binary = '';
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      return { base64: btoa(binary), width, height, sourceWidth: bitmap.width };
    },
    {
      dataUri,
      targetWidth: output.width,
      aspect: output.aspect,
      quality: output.quality ?? WEBP_QUALITY,
    },
  );
}

async function main() {
  const browser = await chromium.launch({
    executablePath: resolveExecutablePath(),
    args: ['--disable-gpu', '--no-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.goto('about:blank');

    let written = 0;
    let skipped = 0;
    let bytesTotal = 0;

    for (const entry of MANIFEST) {
      const candidates = path.isAbsolute(entry.source)
        ? [entry.source]
        : [path.join(MASTERS_DIR, entry.source), path.join(IMAGES_DIR, entry.source)];
      let sourceBuffer;
      let sourcePath;
      for (const candidate of candidates) {
        try {
          sourceBuffer = await fs.readFile(candidate);
          sourcePath = candidate;
          break;
        } catch {
          // try the next root
        }
      }
      if (!sourceBuffer || !sourcePath) {
        skipped += 1;
        console.warn(`  ! missing master: ${entry.source}`);
        continue;
      }
      const mime = MIME_BY_EXT[path.extname(sourcePath).toLowerCase()];
      if (!mime) {
        skipped += 1;
        console.warn(`  ! unsupported master format: ${entry.source}`);
        continue;
      }
      const dataUri = `data:${mime};base64,${sourceBuffer.toString('base64')}`;

      for (const output of entry.outputs) {
        const { base64, width, height } = await encodeInPage(page, dataUri, output);
        const targetPath = path.join(IMAGES_DIR, output.file);
        const buffer = Buffer.from(base64, 'base64');
        await fs.writeFile(targetPath, buffer);
        written += 1;
        bytesTotal += buffer.byteLength;
        console.log(
          `  ${output.file}  ${width}x${height}  ${(buffer.byteLength / 1024).toFixed(0)} KB`,
        );
      }
    }

    console.log(
      `Generated ${written} WebP derivatives (${(bytesTotal / 1024).toFixed(0)} KB total) in ${IMAGES_DIR}` +
        (skipped > 0 ? ` — ${skipped} master(s) unavailable` : ''),
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
