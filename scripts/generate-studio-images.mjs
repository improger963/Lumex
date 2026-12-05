import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { resolveExecutablePath } from './lib/resolve-browser.mjs';

/**
 * Derives the responsive WebP studio photography consumed by
 * `src/lib/studioImages.ts`, `src/lib/seo.ts` and the OG tags in `index.html`
 * from the full-resolution JPEG originals kept in `src/assets/images`.
 *
 * The encoder is the headless Chromium already installed for the Playwright
 * E2E suites (canvas `convertToBlob`), so this needs no extra image dependency.
 *
 * Run: node scripts/generate-studio-images.mjs
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMAGES_DIR = path.resolve(__dirname, '../src/assets/images');
const WEBP_QUALITY = 0.82;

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

async function encodeInPage(page, dataUri, targetWidth) {
  return page.evaluate(
    async ({ dataUri, targetWidth, quality }) => {
      const sourceBlob = await (await fetch(dataUri)).blob();
      const bitmap = await createImageBitmap(sourceBlob);
      // Never upscale: a derivative can only be as wide as its original.
      const width = Math.min(targetWidth, bitmap.width);
      const height = Math.round((bitmap.height * width) / bitmap.width);
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2d context unavailable');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      const outBlob = await canvas.convertToBlob({ type: 'image/webp', quality });
      const bytes = new Uint8Array(await outBlob.arrayBuffer());
      let binary = '';
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      return { base64: btoa(binary), width, height, sourceWidth: bitmap.width };
    },
    { dataUri, targetWidth, quality: WEBP_QUALITY },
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
    let bytesTotal = 0;

    for (const entry of MANIFEST) {
      const sourcePath = path.join(IMAGES_DIR, entry.source);
      const sourceBuffer = await fs.readFile(sourcePath);
      const dataUri = `data:image/jpeg;base64,${sourceBuffer.toString('base64')}`;

      for (const output of entry.outputs) {
        const { base64, width, height } = await encodeInPage(page, dataUri, output.width);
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
      `Generated ${written} WebP derivatives (${(bytesTotal / 1024).toFixed(0)} KB total) in ${IMAGES_DIR}`,
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
