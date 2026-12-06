import { Suspense, lazy, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { LumexImage } from '../../components/common/LumexImage';
import { PriceBlock } from '../../components/common/PriceBlock';
import { Section } from '../../components/common/Section';
import { Skeleton } from '../../components/ui/skeleton';
import {
  useContentTranslator,
  useHeroContent,
  useMediaUrl,
  useSeoDefaults,
  useSiteBrand,
  useSiteInfo,
} from '../../hooks/useContent';
import { useProducts } from '../../hooks/useProducts';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  usePageSeo,
} from '../../lib/seo';
import { STUDIO_HERO_IMAGE } from '../../lib/studioImages';
import { cn, getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const HomeBelowFold = lazy(() =>
  import('../../components/home/HomeBelowFold').then((m) => ({
    default: m.HomeBelowFold,
  })),
);

/** Hero CTA: internal paths use the router, absolute URLs open as-is. */
function HeroCta({
  to,
  className,
  children,
}: {
  to: string;
  className: string;
  children: ReactNode;
}) {
  if (/^https?:\/\//i.test(to)) {
    return (
      <a href={to} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className={className}>
      {children}
    </Link>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();
  const { hero, isLoading: heroLoading } = useHeroContent();
  const { siteInfo } = useSiteInfo();
  const { seo: seoDefaults } = useSeoDefaults();
  const { brandName } = useSiteBrand();
  const tr = useContentTranslator();
  const dealQuery = useProducts({
    page: 1,
    pageSize: 1,
    discounted: true,
    inStock: true,
    sort: 'featured',
  });

  // Hero copy comes from the CMS with the seed/i18n text as the fallback chain.
  const showHero = heroLoading || Boolean(hero);
  const heroEyebrow = tr(hero?.eyebrow, t('home.banner.eyebrow'));
  const heroHeadline = tr(hero?.headline, t('home.banner.title'));
  const heroSubtext = tr(hero?.subtext, t('home.banner.subtitle'));
  const heroPrimaryLabel = tr(hero?.primaryCta.label, t('home.hero.ctaCatalog'));
  const heroPrimaryUrl = hero?.primaryCta.url?.trim() || '/catalog';
  const heroSecondaryLabel = tr(hero?.secondaryCta?.label, t('home.banner.cta'));
  const heroSecondaryUrl =
    hero?.secondaryCta?.url?.trim() || '/catalog?discounted=true';

  const heroMediaUrl = useMediaUrl(hero?.imageMediaId);
  const seoOgMediaUrl = useMediaUrl(
    seoDefaults?.ogImageMediaId || siteInfo?.ogImageMediaId,
  );
  const resolvedHeroImg = heroMediaUrl || STUDIO_HERO_IMAGE;
  const resolvedOgImg = seoOgMediaUrl || resolvedHeroImg;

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

  const dealProduct = dealQuery.data?.items[0];
  const dealDiscountPct =
    dealProduct?.originalPrice && dealProduct.originalPrice > dealProduct.price
      ? Math.round(
          ((dealProduct.originalPrice - dealProduct.price) /
            dealProduct.originalPrice) *
            100,
        )
      : 0;

  return (
    <div className="w-full bg-bg-page">
      {/* 1. Pro Marketplace 9+3 Vitrine Hero Banner */}
      <section className="lumex-container pt-4 pb-4 sm:pt-6">
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
          {/* Primary Wide Marketplace Campaign Banner */}
          {showHero && (
            <div className="relative overflow-hidden rounded-hero bg-gradient-to-br from-emerald-900 via-emerald-800 to-emerald-700 text-white shadow-3 lg:col-span-8 xl:col-span-9">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-lumex-emerald-glow"
              />
              <div className="relative grid h-full min-h-[320px] grid-cols-1 items-stretch sm:min-h-[384px] sm:grid-cols-12 lg:min-h-[440px]">
                <div className="relative z-10 flex flex-col justify-between gap-6 p-6 sm:col-span-7 sm:p-8 lg:p-12">
                  <div className="space-y-4">
                    <p className="text-overline uppercase text-emerald-200">
                      {heroEyebrow}
                    </p>

                    <h1 className="max-w-[28ch] font-heading text-h1 text-balance text-white">
                      {heroHeadline}
                    </h1>

                    <p className="max-w-md text-small leading-relaxed text-emerald-50 sm:text-lead">
                      {heroSubtext}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <HeroCta
                      to={heroPrimaryUrl}
                      className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-control bg-surface px-7 text-small font-bold text-emerald-900 shadow-2 transition-all duration-200 hover:-translate-y-0.5 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-800 sm:w-auto"
                    >
                      <span>{heroPrimaryLabel}</span>
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </HeroCta>
                    <HeroCta
                      to={heroSecondaryUrl}
                      className="inline-flex h-12 w-full items-center justify-center rounded-control border border-white/30 bg-white/10 px-6 text-small font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:w-auto"
                    >
                      {heroSecondaryLabel}
                    </HeroCta>
                  </div>
                </div>

                <div className="relative hidden min-h-[260px] overflow-hidden sm:col-span-5 sm:block">
                  <LumexImage
                    src={resolvedHeroImg}
                    alt={t('home.hero.imageAlt')}
                    width={720}
                    height={480}
                    sizes="(max-width: 1024px) 42vw, 480px"
                    priority
                    className="h-full w-full"
                    imgClassName="h-full w-full object-cover"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-r from-emerald-800 via-emerald-800/55 to-emerald-800/0"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-emerald-800/80 to-transparent"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Right Marketplace Deal Spotlight Card */}
          <div className={cn(showHero ? 'lg:col-span-4 xl:col-span-3' : 'lg:col-span-12')}>
            {dealQuery.isLoading ? (
              <div className="flex h-full min-h-[248px] flex-col justify-between rounded-hero border border-border-subtle bg-surface p-5 shadow-1">
                <Skeleton className="h-4 w-28 lumex-shimmer" />
                <Skeleton className="my-3 h-36 w-full rounded-card lumex-shimmer" />
                <Skeleton className="h-5 w-3/4 lumex-shimmer" />
                <Skeleton className="mt-2 h-6 w-1/2 lumex-shimmer" />
              </div>
            ) : dealProduct ? (
              <Link
                to={`/product/${dealProduct.slug}`}
                className="group flex h-full flex-col justify-between gap-4 rounded-hero border border-border-subtle bg-surface p-5 shadow-1 transition-all duration-200 hover:-translate-y-1 hover:border-border-strong hover:shadow-3 sm:flex-row sm:items-center lg:flex-col lg:items-stretch lg:gap-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <div className="flex items-center justify-between gap-2 sm:hidden lg:flex">
                  <span className="font-sans text-overline text-emerald-800 uppercase">
                    {t('home.banner.dealTitle')}
                  </span>
                  {dealDiscountPct > 0 && (
                    <span className="rounded-full bg-status-danger px-2 py-1 font-sans text-micro font-bold leading-none text-white tabular-nums">
                      -{dealDiscountPct}%
                    </span>
                  )}
                </div>

                <div className="aspect-[4/3] max-h-44 w-full shrink-0 overflow-hidden rounded-card border border-border-subtle bg-surface-muted/40 sm:w-44 lg:my-4 lg:max-h-none lg:w-full lg:flex-1">
                  <LumexImage
                    src={dealProduct.images[0] ?? ''}
                    alt={getLocalized(dealProduct.name, lang)}
                    fit="contain"
                    priority
                    sizes="(max-width: 1024px) 180px, 300px"
                    width={480}
                    height={360}
                    className="h-full w-full"
                    imgClassName="transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2 border-t border-border-subtle pt-3 sm:border-t-0 sm:pt-0 lg:flex-none lg:border-t lg:pt-3">
                  <div className="hidden items-center justify-between gap-2 sm:flex lg:hidden">
                    <span className="font-sans text-overline text-emerald-800 uppercase">
                      {t('home.banner.dealTitle')}
                    </span>
                    {dealDiscountPct > 0 && (
                      <span className="rounded-full bg-status-danger px-2 py-1 font-sans text-micro font-bold leading-none text-white tabular-nums">
                        -{dealDiscountPct}%
                      </span>
                    )}
                  </div>

                  <h2 className="line-clamp-2 font-heading text-h4 leading-snug font-bold text-ink transition-colors group-hover:text-emerald-800">
                    {getLocalized(dealProduct.name, lang)}
                  </h2>

                  <div className="flex items-center justify-between gap-2">
                    <PriceBlock
                      price={dealProduct.price}
                      originalPrice={dealProduct.originalPrice}
                    />
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-800 transition-colors group-hover:bg-emerald-700 group-hover:text-white">
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </Link>
            ) : (
              <Link
                to="/catalog?discounted=true"
                className="flex h-full flex-col justify-between rounded-hero border border-border-subtle bg-surface p-5 shadow-1 transition-all hover:border-border-strong hover:shadow-2"
              >
                <span className="text-overline uppercase text-emerald-800">
                  {t('home.banner.dealTitle')}
                </span>
                <p className="font-heading text-h4 font-bold text-ink">
                  {t('home.banner.cta')}
                </p>
                <span className="inline-flex items-center gap-2 text-small font-semibold text-emerald-800">
                  <span>{t('common.viewAll')}</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </span>
              </Link>
            )}
          </div>
        </div>
      </section>

      <Suspense
        fallback={
          <Section>
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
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
