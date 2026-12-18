/*
 * Exports the CMS default content to the Laravel seeder (Backend V9 1, 2).
 *
 * Why a script instead of hand-written PHP: client/src/services/contentSeed.ts is
 * the single authoritative bilingual (hy/ru) copy set the storefront was built and
 * QA'd against. Re-typing it in a PHP seeder would create a second source of truth
 * that drifts on the first copy edit. This run reads the real module through Vite's
 * SSR loader (so the bundled `*.webp` imports resolve), rewrites every bundled image
 * reference into a `@media:<name>` token, and emits:
 *
 *   server/database/seeders/data/content_defaults.json   records + media manifest
 *   server/database/seeders/data/media/<file>            the referenced artwork
 *
 * ContentDefaultsSeeder then installs the bytes on the public disk as real
 * MediaAsset rows and substitutes the tokens, so a fresh backend serves genuinely
 * editable, replaceable assets through the media library instead of a path into
 * the client bundle.
 *
 * Run: npx tsx scripts/export-content-seed.mts   (from client/)
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const CLIENT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DATA = path.resolve(CLIENT_ROOT, '../server/database/seeders/data');
const MEDIA_DIR = path.join(SERVER_DATA, 'media');
const ASSETS_DIR = path.join(CLIENT_ROOT, 'src/assets/images');

/** Which library folder seeded artwork lands in, by record key. */
const FOLDER_BY_KEY: Record<string, string> = {
  'hero-slides': 'heroes',
  home: 'heroes',
  banners: 'banners',
  'daily-offer': 'campaigns',
};

const IMAGE_KEY = /(imageurl|imagemediaid)$/iu;
const ASSET_PATH = /[/\\]([\w.-]+\.(?:webp|png|jpe?g|svg))$/iu;

type MediaDescriptor = {
  name: string;
  file: string;
  folder: string;
  filename: string;
  mime: string;
  alt: { hy: string; ru: string };
};

const MIME: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
};

const media = new Map<string, MediaDescriptor>();
let assetLookups = 0;

/** Localized alt borrowed from the containing block's own copy, when it has any. */
function localizedName(owner: Record<string, unknown> | null): { hy: string; ru: string } {
  for (const field of ['label', 'heading', 'title', 'name']) {
    const value = owner?.[field];

    if (value && typeof value === 'object' && ('hy' in value || 'ru' in value)) {
      const map = value as { hy?: string; ru?: string };

      return { hy: (map.hy ?? '').trim(), ru: (map.ru ?? '').trim() };
    }
  }

  return { hy: '', ru: '' };
}

function registerToken(file: string, owner: Record<string, unknown> | null, folder: string): string {
  const name = path.basename(file).replace(/\.[a-z0-9]+$/iu, '').toLowerCase();

  if (!media.has(name)) {
    media.set(name, {
      name,
      file,
      folder,
      filename: file,
      mime: MIME[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream',
      alt: localizedName(owner),
    });
  }

  return `@media:${name}`;
}

/**
 * Rewrites bundled image URLs into tokens and adds the sibling `*MediaId` the
 * library needs, so the seeded record is shaped exactly like one an operator
 * would have produced with the media picker.
 */
function walk(node: unknown, folder: string, owner: Record<string, unknown> | null): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => walk(item, folder, owner));
  }

  if (!node || typeof node !== 'object') {
    return node;
  }

  const source = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' && IMAGE_KEY.test(key) && ASSET_PATH.test(value)) {
      const match = value.match(ASSET_PATH);
      const file = match ? match[1] : '';
      const onDisk = path.join(ASSETS_DIR, file);

      if (!file || !exists(onDisk)) {
        // A bundled URL the exporter cannot locate is a real problem, not a
        // silent skip: shipping it would plant a broken image on a live site.
        throw new Error(`Unresolvable bundled asset in seed data: ${key} = ${value}`);
      }

      assetLookups += 1;
      const token = registerToken(file, source, folder);
      out[key] = token;

      // A `*Url` reference also gains its `*MediaId` sibling, so the seeded record
      // is shaped exactly like one an operator produced with the media picker.
      if (/url$/iu.test(key)) {
        out[key.replace(/Url$/iu, 'MediaId')] = token;
      }

      continue;
    }

    out[key] = walk(value, folder, source);
  }

  return out;
}

function exists(file: string): boolean {
  try {
    readFileSync(file, { flag: 'r' });
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const vite = await createServer({
    root: CLIENT_ROOT,
    configFile: path.join(CLIENT_ROOT, 'vite.config.ts'),
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'error',
  });

  let records: any[];
  let seedVersion: number;

  try {
    const mod = await vite.ssrLoadModule('/src/services/contentSeed.ts');
    records = mod.buildSeedContentRecords(undefined);
    seedVersion = mod.CONTENT_SEED_VERSION;
  } finally {
    await vite.close();
  }

  const exported = records.map((record) => ({
    key: record.key as string,
    kind: record.kind as string,
    status: record.status as string,
    slug: (record.data?.slug as string | undefined) ?? null,
    data: walk(record.data, FOLDER_BY_KEY[record.key] ?? 'general', null),
  }));

  // Publish the referenced artwork next to the JSON so the seeder can copy it.
  rmSync(MEDIA_DIR, { recursive: true, force: true });
  mkdirSync(MEDIA_DIR, { recursive: true });

  for (const descriptor of media.values()) {
    cpSync(path.join(ASSETS_DIR, descriptor.file), path.join(MEDIA_DIR, descriptor.file));
  }

  const payload = {
    seedVersion,
    exportedAt: new Date().toISOString(),
    media: [...media.values()],
    records: exported,
  };

  writeFileSync(
    path.join(SERVER_DATA, 'content_defaults.json'),
    JSON.stringify(payload, null, 2) + '\n',
    'utf8',
  );

  console.log(
    `exported ${exported.length} records, ${media.size} media assets (${assetLookups} image refs rewritten)`,
  );
}

await main();
