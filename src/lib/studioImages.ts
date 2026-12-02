import heroToolsImg from '../assets/images/hero_lumex_tools_1796067151938.jpg';
import drillsImg from '../assets/images/cat_drills_studio_1796235826522.jpg';
import hammerImg from '../assets/images/cat_hammer_studio_1796235826245.jpg';
import grinderImg from '../assets/images/cat_grinder_studio_1796235826526.jpg';
import laserImg from '../assets/images/cat_laser_studio_1796235826502.jpg';
import sawImg from '../assets/images/cat_saw_studio_1796235827606.jpg';
import handToolsImg from '../assets/images/cat_handtools_studio_1796235828128.jpg';

export const STUDIO_HERO_IMAGE = heroToolsImg;

export const STUDIO_IMAGES_POOL = [
  drillsImg,
  hammerImg,
  grinderImg,
  sawImg,
  laserImg,
  handToolsImg,
  heroToolsImg,
] as const;

const CATEGORY_IMAGE_MAP: Record<string, string> = {
  'drills-drivers': drillsImg,
  'hammer-drills': hammerImg,
  'angle-grinders': grinderImg,
  'cordless-screwdrivers': drillsImg,
  'circular-saws': sawImg,
  jigsaws: sawImg,
  'measuring-laser': laserImg,
  'hand-tools': handToolsImg,
  'wrenches-pliers': handToolsImg,
  'welding-equipment': grinderImg,
  'air-compressors': hammerImg,
  'pressure-washers': grinderImg,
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

  // Match category keywords in slug if present so products look accurate to their category
  for (const [slug, img] of Object.entries(CATEGORY_IMAGE_MAP)) {
    if (seedKey.includes(slug)) {
      // Shift slightly if gallery image index (-2, -3, -4) is present so thumbnails show distinct studio angles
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
