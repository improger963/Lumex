import heroTools1200 from '../assets/images/hero_lumex_tools_1200.webp';
import heroTools640 from '../assets/images/hero_lumex_tools_640.webp';
import drills800 from '../assets/images/cat_drills_studio_800.webp';
import drills400 from '../assets/images/cat_drills_studio_400.webp';
import hammer800 from '../assets/images/cat_hammer_studio_800.webp';
import hammer400 from '../assets/images/cat_hammer_studio_400.webp';
import grinder800 from '../assets/images/cat_grinder_studio_800.webp';
import grinder400 from '../assets/images/cat_grinder_studio_400.webp';
import laser800 from '../assets/images/cat_laser_studio_800.webp';
import laser400 from '../assets/images/cat_laser_studio_400.webp';
import saw800 from '../assets/images/cat_saw_studio_800.webp';
import saw400 from '../assets/images/cat_saw_studio_400.webp';
import handTools800 from '../assets/images/cat_handtools_studio_800.webp';
import handTools400 from '../assets/images/cat_handtools_studio_400.webp';

export const STUDIO_HERO_IMAGE = heroTools1200;

export const STUDIO_IMAGES_POOL = [
  drills800,
  hammer800,
  grinder800,
  saw800,
  laser800,
  handTools800,
  heroTools1200,
] as const;

const STUDIO_SRCSET_MAP: Record<string, string> = {
  [heroTools1200]: `${heroTools640} 640w, ${heroTools1200} 1200w`,
  [drills800]: `${drills400} 400w, ${drills800} 800w`,
  [hammer800]: `${hammer400} 400w, ${hammer800} 800w`,
  [grinder800]: `${grinder400} 400w, ${grinder800} 800w`,
  [laser800]: `${laser400} 400w, ${laser800} 800w`,
  [saw800]: `${saw400} 400w, ${saw800} 800w`,
  [handTools800]: `${handTools400} 400w, ${handTools800} 800w`,
};

const CATEGORY_IMAGE_MAP: Record<string, string> = {
  'drills-drivers': drills800,
  'hammer-drills': hammer800,
  'angle-grinders': grinder800,
  'cordless-screwdrivers': drills800,
  'circular-saws': saw800,
  jigsaws: saw800,
  'measuring-laser': laser800,
  'hand-tools': handTools800,
  'wrenches-pliers': handTools800,
  'welding-equipment': grinder800,
  'air-compressors': hammer800,
  'pressure-washers': grinder800,
  'sanders-polishers': grinder800,
  'routers-planers': saw800,
  generators: hammer800,
};

function hashSeed(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getCategoryStudioImage(slug: string): string {
  if (CATEGORY_IMAGE_MAP[slug]) {
    return CATEGORY_IMAGE_MAP[slug];
  }
  return STUDIO_IMAGES_POOL[hashSeed(slug) % STUDIO_IMAGES_POOL.length];
}

export function getStudioImageSrcSet(resolvedSrc: string): string | undefined {
  return STUDIO_SRCSET_MAP[resolvedSrc];
}

/**
 * Resolves seeded placeholder URLs (picsum.photos) to bundled studio photography
 * matching tool domain aesthetics while preserving any real uploaded/custom URLs verbatim.
 */
export function resolveStudioImageSrc(src: string): string {
  if (!src) return '';
  if (!src.includes('picsum.photos/seed/')) {
    return src;
  }

  const afterSeed = src.split('picsum.photos/seed/')[1] ?? '';
  const seedKey = afterSeed.split('/')[0] ?? afterSeed;

  for (const [slug, img] of Object.entries(CATEGORY_IMAGE_MAP)) {
    if (seedKey.includes(slug)) {
      const indexMatch = seedKey.match(/-(\d+)$/);
      if (indexMatch) {
        const baseIdx = STUDIO_IMAGES_POOL.indexOf(img as (typeof STUDIO_IMAGES_POOL)[number]);
        const offset = Number.parseInt(indexMatch[1], 10);
        if (baseIdx >= 0 && Number.isFinite(offset) && offset > 1) {
          return STUDIO_IMAGES_POOL[(baseIdx + offset - 1) % STUDIO_IMAGES_POOL.length];
        }
      }
      return img;
    }
  }

  return STUDIO_IMAGES_POOL[hashSeed(seedKey) % STUDIO_IMAGES_POOL.length];
}
