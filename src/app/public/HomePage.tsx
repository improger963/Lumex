import { Suspense, lazy, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';
import { Section } from '../../components/common/Section';
import { Skeleton } from '../../components/ui/skeleton';
import { useProducts } from '../../hooks/useProducts';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  usePageSeo,
} from '../../lib/seo';
import { STUDIO_HERO_IMAGE } from '../../lib/studioImages';
import { getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const HomeBelowFold = lazy(() =>
  import('../../components/home/HomeBelowFold').then((m) => ({
    default: m.HomeBelowFold,
  })),
);

export function HomePage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();
  const dealQuery = useProducts({
    page: 1,
    pageSize: 1,
    discounted: true,
    inStock: true,
    sort: 'featured',
  });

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
        name: 'LUMEX',
        url: canonical,
        logo: `${origin}/favicon.svg`,
        telephone: settings?.contactPhone,
        email: settings?.contactEmail,
        sameAs,
      }),
      buildWebSiteJsonLd({
        name: 'LUMEX',
        url: canonical,
        searchUrlTemplate: `${origin}/catalog?q={search_term_string}`,
      }),
    ];
  }, [canonical, origin, settings]);

  usePageSeo({
    title: t('pages.homeSeoTitle'),
    description: t('pages.homeSeoDesc'),
    canonical,
    ogImage: STUDIO_HERO_IMAGE,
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
      <section className="mx-auto max-w-[1320px] px-4 pt-4 pb-4 sm:px-6 sm:pt-6">
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
          {/* Primary Wide Marketplace Campaign Banner */}
          <div className="relative overflow-hidden rounded-hero bg-gradient-to-r from-emerald-800 via-emerald-700 to-emerald-700 text-white shadow-2 lg:col-span-8 xl:col-span-9">
            <div className="grid h-full grid-cols-1 items-stretch sm:grid-cols-12">
              <div className="relative z-10 flex flex-col justify-between gap-5 p-6 sm:col-span-7 sm:p-8 lg:p-10">
                <div className="space-y-3">
                  <p className="text-caption font-semibold tracking-wide text-emerald-100">
                    {t('home.banner.eyebrow')}
                  </p>

                  <h1 className="font-heading text-[26px] leading-[1.12] font-extrabold tracking-[-0.02em] text-white sm:text-[32px] lg:text-[38px]">
                    {t('home.banner.title')}
                  </h1>

                  <p className="max-w-lg text-small leading-relaxed text-emerald-50/90 sm:text-body">
                    {t('home.banner.subtitle')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to="/catalog"
                    className="inline-flex h-11 items-center gap-2 rounded-control bg-surface px-6 text-small font-bold text-emerald-800 shadow-1 transition-all duration-200 hover:-translate-y-px hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <span>{t('home.hero.ctaCatalog')}</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/catalog?discounted=true"
                    className="inline-flex h-11 items-center rounded-control border border-white/25 bg-white/10 px-5 text-small font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {t('home.banner.cta')}
                  </Link>
                </div>
              </div>

              <div className="relative hidden min-h-[240px] overflow-hidden sm:col-span-5 sm:block">
                <LumexImage
                  src={STUDIO_HERO_IMAGE}
                  alt={t('home.hero.imageAlt')}
                  width={720}
                  height={480}
                  priority
                  className="h-full w-full"
                  imgClassName="h-full w-full object-cover transition-transform duration-700 hover:scale-[1.03]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-emerald-700 via-emerald-700/25 to-transparent"
                />
              </div>
            </div>
          </div>

          {/* Right Marketplace Deal Spotlight Card */}
          <div className="lg:col-span-4 xl:col-span-3">
            {dealQuery.isLoading ? (
              <div className="flex h-full flex-col justify-between rounded-hero border border-border-subtle bg-surface p-5 shadow-1">
                <Skeleton className="h-4 w-28 lumex-shimmer" />
                <Skeleton className="my-3 h-36 w-full rounded-card lumex-shimmer" />
                <Skeleton className="h-5 w-3/4 lumex-shimmer" />
                <Skeleton className="mt-2 h-6 w-1/2 lumex-shimmer" />
              </div>
            ) : dealProduct ? (
              <Link
                to={`/product/${dealProduct.slug}`}
                className="group flex h-full flex-col justify-between gap-3 rounded-hero border border-border-subtle bg-surface p-4 shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-2 sm:flex-row sm:items-center sm:gap-5 sm:p-5 lg:flex-col lg:items-stretch lg:gap-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <div className="flex items-center justify-between gap-2 sm:hidden lg:flex">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    {t('home.banner.dealTitle')}
                  </span>
                  {dealDiscountPct > 0 && (
                    <span className="rounded-full bg-status-danger px-2.5 py-0.5 font-sans text-xs font-bold text-white tabular-nums">
                      -{dealDiscountPct}%
                    </span>
                  )}
                </div>

                <div className="aspect-[16/10] max-h-44 w-full shrink-0 overflow-hidden rounded-card bg-surface-muted sm:aspect-[4/3] sm:w-44 lg:my-3 lg:aspect-[16/10] lg:max-h-none lg:w-full">
                  <LumexImage
                    src={dealProduct.images[0] ?? ''}
                    alt={getLocalized(dealProduct.name, lang)}
                    width={480}
                    height={300}
                    className="h-full w-full"
                    imgClassName="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2 lg:flex-none">
                  <div className="hidden items-center justify-between gap-2 sm:flex lg:hidden">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                      {t('home.banner.dealTitle')}
                    </span>
                    {dealDiscountPct > 0 && (
                      <span className="rounded-full bg-status-danger px-2.5 py-0.5 font-sans text-xs font-bold text-white tabular-nums">
                        -{dealDiscountPct}%
                      </span>
                    )}
                  </div>

                  <h2 className="line-clamp-1 font-heading text-small font-bold text-ink transition-colors group-hover:text-emerald-700">
                    {getLocalized(dealProduct.name, lang)}
                  </h2>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <Money
                        amount={dealProduct.price}
                        className="text-price font-extrabold text-ink tabular-nums"
                      />
                      {dealProduct.originalPrice &&
                        dealProduct.originalPrice > dealProduct.price && (
                          <Money
                            amount={dealProduct.originalPrice}
                            className="text-caption text-ink-subtle line-through tabular-nums"
                          />
                        )}
                    </div>
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white">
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
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  {t('home.banner.dealTitle')}
                </span>
                <p className="font-heading text-h4 font-bold text-ink">
                  {t('home.banner.cta')}
                </p>
                <span className="inline-flex items-center gap-1.5 text-small font-semibold text-emerald-700">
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
