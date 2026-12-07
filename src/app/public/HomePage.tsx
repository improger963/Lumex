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
      {/* 1. Hero campaign banner with integrated photography */}
      <section className="lumex-container pt-3 pb-2 sm:pt-5">
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12 lg:gap-5">
          {showHero && (
            <div className="relative overflow-hidden rounded-hero bg-emerald-900 text-white shadow-3 lg:col-span-9">
              <div aria-hidden="true" className="absolute inset-0">
                <LumexImage
                  src={resolvedHeroImg}
                  alt=""
                  width={1200}
                  height={800}
                  sizes="(max-width: 1024px) 100vw, 960px"
                  priority
                  className="h-full w-full"
                  imgClassName="h-full w-full object-cover object-[68%_center] sm:object-[62%_center]"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-emerald-900 via-emerald-900/80 to-emerald-900/35 md:hidden" />
                <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-emerald-900 from-25% via-emerald-900/70 via-55% to-emerald-900/10 md:block" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-20 bg-gradient-to-t from-emerald-900/55 to-transparent md:block" />
              </div>

              <div className="relative z-10 flex h-full flex-col justify-between gap-6 p-6 sm:min-h-[340px] sm:p-8 md:max-w-[64%] lg:min-h-[380px] lg:max-w-[62%] lg:p-10">
                <div className="space-y-3">
                  <p className="text-overline uppercase text-emerald-200">
                    {heroEyebrow}
                  </p>

                  <h1 className="max-w-[24ch] font-heading text-h1 text-balance text-white">
                    {heroHeadline}
                  </h1>

                  <p className="max-w-[44ch] text-small leading-relaxed text-emerald-50 sm:text-body lg:text-lead">
                    {heroSubtext}
                  </p>
                </div>

                <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                  <HeroCta
                    to={heroPrimaryUrl}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-control bg-surface px-6 text-small font-bold text-emerald-900 shadow-2 transition-all duration-200 hover:-translate-y-0.5 hover:bg-white active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-900 sm:w-auto"
                  >
                    <span>{heroPrimaryLabel}</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </HeroCta>
                  <HeroCta
                    to={heroSecondaryUrl}
                    className="inline-flex h-12 w-full items-center justify-center rounded-control border border-white/35 bg-white/5 px-6 text-small font-semibold text-white backdrop-blur-sm transition-colors duration-200 hover:border-white/60 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:w-auto"
                  >
                    {heroSecondaryLabel}
                  </HeroCta>
                </div>
              </div>
            </div>
          )}

          {/* Daily offer product card */}
          <div className={cn(showHero ? 'lg:col-span-3' : 'lg:col-span-12')}>
            {dealQuery.isLoading ? (
              <div className="flex h-full min-h-[288px] flex-col gap-3 rounded-hero border border-border-subtle bg-surface p-4 shadow-1">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3.5 w-24 lumex-shimmer" />
                  <Skeleton className="h-5 w-10 rounded-full lumex-shimmer" />
                </div>
                <Skeleton className="flex-1 rounded-card lumex-shimmer" />
                <Skeleton className="h-4 w-4/5 lumex-shimmer" />
                <Skeleton className="h-6 w-1/2 lumex-shimmer" />
              </div>
            ) : dealProduct ? (
              <Link
                to={`/product/${dealProduct.slug}`}
                className="group flex h-full flex-col overflow-hidden rounded-hero border border-border-subtle bg-surface shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:flex-row sm:items-stretch sm:gap-4 sm:p-4 lg:flex-col lg:gap-0 lg:p-0"
              >
                <div className="relative aspect-[16/10] w-full min-h-0 shrink-0 overflow-hidden bg-surface-muted/70 sm:aspect-auto sm:w-40 sm:self-stretch lg:aspect-[4/3] lg:w-full">
                  <LumexImage
                    src={dealProduct.images[0] ?? ''}
                    alt={getLocalized(dealProduct.name, lang)}
                    fit="contain"
                    priority
                    sizes="(max-width: 640px) 88vw, (max-width: 1024px) 160px, 320px"
                    width={480}
                    height={360}
                    className="h-full w-full"
                    imgClassName="p-2 transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                  />
                  {dealDiscountPct > 0 && (
                    <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center rounded-full bg-status-danger px-2 py-1 font-sans text-micro font-bold leading-none text-white tabular-nums shadow-1">
                      -{dealDiscountPct}%
                    </span>
                  )}
                </div>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5 p-4 sm:p-0 lg:p-5">
                  <span className="text-overline uppercase text-emerald-800">
                    {t('home.banner.dealTitle')}
                  </span>

                  <h2 className="line-clamp-2 font-heading text-body leading-snug font-bold text-ink transition-colors group-hover:text-emerald-800">
                    {getLocalized(dealProduct.name, lang)}
                  </h2>

                  <div className="mt-auto flex items-end justify-between gap-2 pt-1">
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
                className="flex h-full min-h-[248px] flex-col justify-between rounded-hero border border-border-subtle bg-surface p-5 shadow-1 transition-all hover:border-border-strong hover:shadow-2"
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
