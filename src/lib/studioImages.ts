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
  'circular-saws': saw800,
  'measuring-laser': laser800,
  'hand-tools': handTools800,
  'wrenches-pliers': handTools800,
};

export function getCategoryStudioImage(slug: string): string {
  return CATEGORY_IMAGE_MAP[slug] ?? '';
}

export function getStudioImageSrcSet(resolvedSrc: string): string | undefined {
  return STUDIO_SRCSET_MAP[resolvedSrc];
}

/**
 * Rejects seeded placeholder URLs (picsum.photos) so callers show a truthful
 * missing-image state, while preserving real uploaded/custom URLs verbatim.
 */
export function resolveStudioImageSrc(src: string): string {
  if (!src) return '';
  // Seed placeholders are not SKU photography. Leave their stored values intact
  // while showing the explicit missing-image state until real media is supplied.
  return /(?:^|\/\/)picsum\.photos(?:\/|$)/i.test(src) ? '' : src;
}
