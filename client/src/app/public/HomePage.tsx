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
import { useDailyOfferProduct } from '../../hooks/useProducts';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  buildOrganizationJsonLd,
  buildWebPageJsonLd,
  buildWebSiteJsonLd,
  resolveCanonicalUrl,
  usePageSeo,
} from '../../lib/seo';
import { PRODUCTION_ORIGIN } from '../../lib/seoConfig';
import { STUDIO_HERO_IMAGE } from '../../lib/studioImages';
import { cn } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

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
  const { brandName, logoUrl } = useSiteBrand();
  const tr = useContentTranslator();
  const lang = useUiStore((s) => s.lang) as Locale;

  // Manual selection falls back to the administrator's replacement, then an
  // automatic discount. Auto mode prefers a live discount before the replacement.
  // With no eligible product, the carousel takes the full width.
  const { product: offerProduct, loading: offerLoading, displayOffer } = useDailyOfferProduct(offer);
  const fallbackImage = useMediaUrl(hero?.imageMediaId) ?? (hero && hero.bundledImageEnabled !== false ? STUDIO_HERO_IMAGE : '');
  const showOffer = Boolean(offer) && (offerLoading || Boolean(offerProduct));
  const showCarousel = carouselConfig.enabled && slides.length > 0;

  // Fallback copy when no campaign slide is live (legacy hero block → i18n).
  const fallbackEyebrow = tr(hero?.eyebrow, t('home.banner.eyebrow'));
  const fallbackHeadline = tr(hero?.headline, t('home.banner.title'));
  const fallbackSubtext = tr(hero?.subtext, t('home.banner.subtitle'));
  const fallbackPrimaryLabel = tr(hero?.primaryCta.label, t('home.hero.ctaCatalog'));
  const fallbackPrimaryUrl = hero?.primaryCta.url?.trim() ?? '';
  const fallbackSecondaryLabel = tr(hero?.secondaryCta?.label, t('home.banner.cta'));
  const fallbackSecondaryUrl =
    hero?.secondaryCta?.url?.trim() ?? '';

  const seoOgMediaUrl = useMediaUrl(
    seoDefaults?.ogImageMediaId ?? siteInfo?.ogImageMediaId,
  );
  const resolvedOgImg = seoOgMediaUrl ?? '';

  const canonical = resolveCanonicalUrl('/', lang);
  const siteUrl = `${PRODUCTION_ORIGIN}/`;

  const jsonLd = useMemo(() => {
    const sameAs = [
      settings?.socialLinks?.facebook,
      settings?.socialLinks?.instagram,
      settings?.socialLinks?.telegram,
    ].filter((u): u is string => Boolean(u && u.trim().length > 0));

    return [
      buildOrganizationJsonLd({
        name: brandName,
        url: siteUrl,
        logo: logoUrl ?? '',
        telephone: settings?.contactPhone,
        email: settings?.contactEmail,
        sameAs,
      }),
      buildWebSiteJsonLd({
        name: brandName,
        url: siteUrl,
        searchUrlTemplate: `${siteUrl}catalog?q={search_term_string}`,
        inLanguage: lang,
      }),
      buildWebPageJsonLd({
        name: t('pages.homeSeoTitle'),
        url: canonical ?? siteUrl,
        siteUrl,
        siteName: brandName,
        inLanguage: lang,
        primaryImage: resolvedOgImg,
      }),
    ];
  }, [brandName, logoUrl, canonical, siteUrl, settings, lang, t, resolvedOgImg]);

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
      <section className="lumex-container pt-4 sm:pt-6">
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12 lg:gap-6">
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
                headingLevel={1}
              />
            ) : slidesLoading ? (
              // The hero is the page's `h1`, so the loading branch keeps the
              // heading (with the fallback copy) instead of leaving the
              // document without one while campaign slides resolve.
              <>
                <h1 className="sr-only">{fallbackHeadline}</h1>
                <div
                  aria-hidden="true"
                  className="lumex-shimmer h-[380px] w-full rounded-hero bg-surface-soft lg:h-[460px]"
                />
              </>
            ) : hero ? (
              <HeroCarouselFallback
                imageSrc={fallbackImage}
                eyebrow={fallbackEyebrow}
                heading={fallbackHeadline}
                headingLevel={1}
                subtext={fallbackSubtext}
                primaryLabel={fallbackPrimaryLabel}
                primaryUrl={fallbackPrimaryUrl}
                secondaryLabel={fallbackSecondaryLabel}
                secondaryUrl={fallbackSecondaryUrl}
              />
            ) : <h1 className="sr-only">{t('pages.homeSeoTitle')}</h1>}
          </div>

          {showOffer && displayOffer && (
            <div className="min-w-0 lg:col-span-3">
              <DailyOfferCard
                offer={displayOffer}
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
