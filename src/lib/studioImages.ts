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

// Campaign frames are art-directed twice: a wide editorial desktop composition
// and an independently reframed portrait master for phones.
import brandWorldDesktop1600 from '../assets/images/hero-brand-world-desktop-1600.webp';
import brandWorldDesktop1000 from '../assets/images/hero-brand-world-desktop-1000.webp';
import brandWorldMobile900 from '../assets/images/hero-brand-world-mobile-900.webp';
import brandWorldMobile560 from '../assets/images/hero-brand-world-mobile-560.webp';
import professionalToolsDesktop1600 from '../assets/images/hero-professional-tools-desktop-1600.webp';
import professionalToolsDesktop1000 from '../assets/images/hero-professional-tools-desktop-1000.webp';
import professionalToolsMobile900 from '../assets/images/hero-professional-tools-mobile-900.webp';
import professionalToolsMobile560 from '../assets/images/hero-professional-tools-mobile-560.webp';
import handToolsCampaignDesktop1600 from '../assets/images/hero-hand-tools-desktop-1600.webp';
import handToolsCampaignDesktop1000 from '../assets/images/hero-hand-tools-desktop-1000.webp';
import handToolsCampaignMobile900 from '../assets/images/hero-hand-tools-mobile-900.webp';
import handToolsCampaignMobile560 from '../assets/images/hero-hand-tools-mobile-560.webp';
import newArrivalsDesktop1600 from '../assets/images/hero-new-arrivals-desktop-1600.webp';
import newArrivalsDesktop1000 from '../assets/images/hero-new-arrivals-desktop-1000.webp';
import newArrivalsMobile900 from '../assets/images/hero-new-arrivals-mobile-900.webp';
import newArrivalsMobile560 from '../assets/images/hero-new-arrivals-mobile-560.webp';
import materialsDesktop1600 from '../assets/images/hero-materials-desktop-1600.webp';
import materialsDesktop1000 from '../assets/images/hero-materials-desktop-1000.webp';
import materialsMobile900 from '../assets/images/hero-materials-mobile-900.webp';
import materialsMobile560 from '../assets/images/hero-materials-mobile-560.webp';
import selectedOffersDesktop1600 from '../assets/images/hero-selected-offers-desktop-1600.webp';
import selectedOffersDesktop1000 from '../assets/images/hero-selected-offers-desktop-1000.webp';
import selectedOffersMobile900 from '../assets/images/hero-selected-offers-mobile-900.webp';
import selectedOffersMobile560 from '../assets/images/hero-selected-offers-mobile-560.webp';

import catCordless800 from '../assets/images/category-cordless-screwdrivers-800.webp';
import catCordless400 from '../assets/images/category-cordless-screwdrivers-400.webp';
import catJigsaw800 from '../assets/images/category-jigsaws-800.webp';
import catJigsaw400 from '../assets/images/category-jigsaws-400.webp';
import catWelding800 from '../assets/images/category-welding-equipment-800.webp';
import catWelding400 from '../assets/images/category-welding-equipment-400.webp';
import catCompressor800 from '../assets/images/category-air-compressors-800.webp';
import catCompressor400 from '../assets/images/category-air-compressors-400.webp';
import catPressureWasher800 from '../assets/images/category-pressure-washers-800.webp';
import catPressureWasher400 from '../assets/images/category-pressure-washers-400.webp';
import catSander800 from '../assets/images/category-sanders-polishers-800.webp';
import catSander400 from '../assets/images/category-sanders-polishers-400.webp';
import catPlaner800 from '../assets/images/category-routers-planers-800.webp';
import catPlaner400 from '../assets/images/category-routers-planers-400.webp';
import catGenerator800 from '../assets/images/category-generators-800.webp';
import catGenerator400 from '../assets/images/category-generators-400.webp';
import catLadder800 from '../assets/images/category-ladders-scaffolding-800.webp';
import catLadder400 from '../assets/images/category-ladders-scaffolding-400.webp';
import catSafety800 from '../assets/images/category-safety-gear-800.webp';
import catSafety400 from '../assets/images/category-safety-gear-400.webp';
import catStorage800 from '../assets/images/category-tool-storage-800.webp';
import catStorage400 from '../assets/images/category-tool-storage-400.webp';
import catGarden800 from '../assets/images/category-garden-power-tools-800.webp';
import catGarden400 from '../assets/images/category-garden-power-tools-400.webp';
import catConsumables800 from '../assets/images/category-consumables-bits-800.webp';
import catConsumables400 from '../assets/images/category-consumables-bits-400.webp';

export const STUDIO_HERO_IMAGE = heroTools1200;

const STUDIO_SRCSET_MAP: Record<string, string> = {
  [heroTools1200]: `${heroTools640} 640w, ${heroTools1200} 1200w`,
  [drills800]: `${drills400} 400w, ${drills800} 768w`,
  [hammer800]: `${hammer400} 400w, ${hammer800} 768w`,
  [grinder800]: `${grinder400} 400w, ${grinder800} 768w`,
  [laser800]: `${laser400} 400w, ${laser800} 768w`,
  [saw800]: `${saw400} 400w, ${saw800} 768w`,
  [handTools800]: `${handTools400} 400w, ${handTools800} 768w`,

  [brandWorldDesktop1600]: `${brandWorldDesktop1000} 1000w, ${brandWorldDesktop1600} 1600w`,
  [brandWorldMobile900]: `${brandWorldMobile560} 560w, ${brandWorldMobile900} 900w`,
  [professionalToolsDesktop1600]: `${professionalToolsDesktop1000} 1000w, ${professionalToolsDesktop1600} 1600w`,
  [professionalToolsMobile900]: `${professionalToolsMobile560} 560w, ${professionalToolsMobile900} 900w`,
  [handToolsCampaignDesktop1600]: `${handToolsCampaignDesktop1000} 1000w, ${handToolsCampaignDesktop1600} 1600w`,
  [handToolsCampaignMobile900]: `${handToolsCampaignMobile560} 560w, ${handToolsCampaignMobile900} 900w`,
  [newArrivalsDesktop1600]: `${newArrivalsDesktop1000} 1000w, ${newArrivalsDesktop1600} 1600w`,
  [newArrivalsMobile900]: `${newArrivalsMobile560} 560w, ${newArrivalsMobile900} 900w`,
  [materialsDesktop1600]: `${materialsDesktop1000} 1000w, ${materialsDesktop1600} 1600w`,
  [materialsMobile900]: `${materialsMobile560} 560w, ${materialsMobile900} 900w`,
  [selectedOffersDesktop1600]: `${selectedOffersDesktop1000} 1000w, ${selectedOffersDesktop1600} 1600w`,
  [selectedOffersMobile900]: `${selectedOffersMobile560} 560w, ${selectedOffersMobile900} 900w`,

  [catCordless800]: `${catCordless400} 400w, ${catCordless800} 768w`,
  [catJigsaw800]: `${catJigsaw400} 400w, ${catJigsaw800} 768w`,
  [catWelding800]: `${catWelding400} 400w, ${catWelding800} 768w`,
  [catCompressor800]: `${catCompressor400} 400w, ${catCompressor800} 768w`,
  [catPressureWasher800]: `${catPressureWasher400} 400w, ${catPressureWasher800} 768w`,
  [catSander800]: `${catSander400} 400w, ${catSander800} 768w`,
  [catPlaner800]: `${catPlaner400} 400w, ${catPlaner800} 768w`,
  [catGenerator800]: `${catGenerator400} 400w, ${catGenerator800} 768w`,
  [catLadder800]: `${catLadder400} 400w, ${catLadder800} 768w`,
  [catSafety800]: `${catSafety400} 400w, ${catSafety800} 768w`,
  [catStorage800]: `${catStorage400} 400w, ${catStorage800} 768w`,
  [catGarden800]: `${catGarden400} 400w, ${catGarden800} 768w`,
  [catConsumables800]: `${catConsumables400} 400w, ${catConsumables800} 768w`,
};

/**
 * Category artwork for every published catalog category. Images are editorial
 * studio compositions — never presented as the exact SKU photography.
 */
const CATEGORY_IMAGE_MAP: Record<string, string> = {
  'drills-drivers': drills800,
  'hammer-drills': hammer800,
  'angle-grinders': grinder800,
  'cordless-screwdrivers': catCordless800,
  'circular-saws': saw800,
  'jigsaws': catJigsaw800,
  'measuring-laser': laser800,
  'hand-tools': handTools800,
  'wrenches-pliers': handTools800,
  'welding-equipment': catWelding800,
  'air-compressors': catCompressor800,
  'pressure-washers': catPressureWasher800,
  'sanders-polishers': catSander800,
  'routers-planers': catPlaner800,
  'generators': catGenerator800,
  'ladders-scaffolding': catLadder800,
  'safety-gear': catSafety800,
  'tool-storage': catStorage800,
  'garden-power-tools': catGarden800,
  'consumables-bits': catConsumables800,
};

export type HeroCampaignArtworkId =
  | 'brand-world'
  | 'professional-tools'
  | 'hand-tools'
  | 'new-arrivals'
  | 'materials'
  | 'selected-offers';

/** Desktop and mobile masters for every campaign that has finished artwork. */
export const HERO_CAMPAIGN_ARTWORK: Record<
  HeroCampaignArtworkId,
  { desktop: string; mobile: string }
> = {
  'brand-world': { desktop: brandWorldDesktop1600, mobile: brandWorldMobile900 },
  'professional-tools': {
    desktop: professionalToolsDesktop1600,
    mobile: professionalToolsMobile900,
  },
  'hand-tools': {
    desktop: handToolsCampaignDesktop1600,
    mobile: handToolsCampaignMobile900,
  },
  'new-arrivals': {
    desktop: newArrivalsDesktop1600,
    mobile: newArrivalsMobile900,
  },
  materials: { desktop: materialsDesktop1600, mobile: materialsMobile900 },
  'selected-offers': {
    desktop: selectedOffersDesktop1600,
    mobile: selectedOffersMobile900,
  },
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
