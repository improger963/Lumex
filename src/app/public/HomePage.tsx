import { Suspense, lazy, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Section } from '../../components/common/Section';
import { Skeleton } from '../../components/ui/skeleton';
import { DailyOfferCard } from '../../components/home/DailyOfferCard';
import {
  HeroCarousel,
  HeroCarouselFallback,
} from '../../components/home/HeroCarousel';
import {
  useContentTranslator,
  useDailyOffer,
  useHeroContent,
  useHeroSlides,
  useMediaUrl,
  useSeoDefaults,
  useSiteBrand,
  useSiteInfo,
} from '../../hooks/useContent';
import { useProducts, useProductsByIds } from '../../hooks/useProducts';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  usePageSeo,
} from '../../lib/seo';
import { STUDIO_HERO_IMAGE } from '../../lib/studioImages';
import { AUTO_OFFER_PARAMS } from '../../lib/offerSource';
import { cn } from '../../lib/utils';

const HomeBelowFold = lazy(() =>
  import('../../components/home/HomeBelowFold').then((m) => ({
    default: m.HomeBelowFold,
  })),
);

/** Hero CTA: internal paths use the router, absolute URLs open as-is. */

export function HomePage() {
  const { t } = useTranslation();
  const { data: settings } = useStoreSettings();
  const {
    config: carouselConfig,
    slides,
    isLoading: slidesLoading,
  } = useHeroSlides();
  const { hero } = useHeroContent();
  const { offer } = useDailyOffer();
  const { siteInfo } = useSiteInfo();
  const { seo: seoDefaults } = useSeoDefaults();
  const { brandName } = useSiteBrand();
  const tr = useContentTranslator();

  // Daily offer resolution. A manually selected product wins; when it was
  // deleted/unpublished the card falls back to the strongest automatic
  // discount, and when nothing qualifies the section hides entirely so the
  // carousel can take the full width.
  const manualIds = useMemo(
    () => (offer?.mode === 'manual' && offer.productId ? [offer.productId] : []),
    [offer?.mode, offer?.productId],
  );
  const manualQuery = useProductsByIds(manualIds, true);
  const manualProduct = manualQuery.data?.[0] ?? null;
  const autoQuery = useProducts(
    AUTO_OFFER_PARAMS,
    Boolean(offer) &&
      (offer?.mode === 'auto' ||
        (offer?.mode === 'manual' &&
          manualQuery.isSuccess &&
          !manualProduct)),
  );
  const autoProduct = autoQuery.data?.items[0] ?? null;
  const offerProduct =
    offer?.mode === 'manual' ? manualProduct ?? autoProduct : autoProduct;
  const offerLoading =
    Boolean(offer) &&
    (offer?.mode === 'manual' ? manualQuery.isLoading : autoQuery.isLoading);
  const showOffer = Boolean(offer) && (offerLoading || Boolean(offerProduct));
  const showCarousel = carouselConfig.enabled && slides.length > 0;

  // Fallback copy when no campaign slide is live (legacy hero block → i18n).
  const fallbackEyebrow = tr(hero?.eyebrow, t('home.banner.eyebrow'));
  const fallbackHeadline = tr(hero?.headline, t('home.banner.title'));
  const fallbackSubtext = tr(hero?.subtext, t('home.banner.subtitle'));
  const fallbackPrimaryLabel = tr(hero?.primaryCta.label, t('home.hero.ctaCatalog'));
  const fallbackPrimaryUrl = hero?.primaryCta.url?.trim() || '/catalog';
  const fallbackSecondaryLabel = tr(hero?.secondaryCta?.label, t('home.banner.cta'));
  const fallbackSecondaryUrl =
    hero?.secondaryCta?.url?.trim() || '/catalog?discounted=true';

  const seoOgMediaUrl = useMediaUrl(
    seoDefaults?.ogImageMediaId || siteInfo?.ogImageMediaId,
  );
  const resolvedOgImg = seoOgMediaUrl || STUDIO_HERO_IMAGE;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/`;

  const jsonLd = useMemo(() => {
    const sameAs = [
      settings?.socialLinks?.facebook,
      settings?.socialLinks?.instagram,
      settings?.socialLinks?.telegram,
    ].filter((u): u is string => Boolean(u && u.trim().length > 0));

    return [
      buildOrganizationJsonLd({
        name: brandName,
        url: canonical,
        logo: `${origin}/favicon.svg`,
        telephone: settings?.contactPhone,
        email: settings?.contactEmail,
        sameAs,
      }),
      buildWebSiteJsonLd({
        name: brandName,
        url: canonical,
        searchUrlTemplate: `${origin}/catalog?q={search_term_string}`,
      }),
    ];
  }, [brandName, canonical, origin, settings]);

  usePageSeo({
    title: t('pages.homeSeoTitle'),
    description: tr(
      siteInfo?.description,
      tr(seoDefaults?.defaultDescription, t('pages.homeSeoDesc')),
    ),
    canonical,
    siteName: brandName,
    ogImage: resolvedOgImg,
    jsonLd,
  });

  return (
    <div className="w-full bg-bg-page">
      {/* 1. Campaign carousel + daily offer */}
      <section className="lumex-container pt-3 sm:pt-4">
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12 lg:gap-5">
          <div
            className={cn(
              'min-w-0',
              showOffer ? 'lg:col-span-9' : 'lg:col-span-12',
            )}
          >
            {showCarousel ? (
              <HeroCarousel
                config={carouselConfig}
                slides={slides}
                className="h-[420px] sm:h-[430px] lg:h-[440px]"
              />
            ) : slidesLoading ? (
              <div
                aria-hidden="true"
                className="lumex-shimmer h-[420px] w-full rounded-hero bg-surface-muted sm:h-[430px] lg:h-[440px]"
              />
            ) : (
              <HeroCarouselFallback
                eyebrow={fallbackEyebrow}
                heading={fallbackHeadline}
                subtext={fallbackSubtext}
                primaryLabel={fallbackPrimaryLabel}
                primaryUrl={fallbackPrimaryUrl}
                secondaryLabel={fallbackSecondaryLabel}
                secondaryUrl={fallbackSecondaryUrl}
              />
            )}
          </div>

          {showOffer && offer && (
            <div className="min-w-0 lg:col-span-3 lg:h-[440px]">
              <DailyOfferCard
                offer={offer}
                product={offerProduct}
                loading={offerLoading}
              />
            </div>
          )}
        </div>
      </section>

      <Suspense
        fallback={
          <Section>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, idx) => (
                <Skeleton key={idx} className="aspect-[4/3] w-full rounded-card lumex-shimmer" />
              ))}
            </div>
          </Section>
        }
      >
        <HomeBelowFold />
      </Suspense>
    </div>
  );
}
