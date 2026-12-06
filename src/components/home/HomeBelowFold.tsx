import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Award,
  BadgeCheck,
  Clock,
  Headset,
  PackageCheck,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { EditorialHeader } from '../common/EditorialHeader';
import { ErrorState } from '../common/ErrorState';
import { LumexImage } from '../common/LumexImage';
import { Section } from '../common/Section';
import { Spark } from '../common/Spark';
import { StaggerItem, StaggerList } from '../common/StaggerList';
import { ProductGrid } from '../product/ProductGrid';
import { RecentlyViewedStrip } from '../product/RecentlyViewedStrip';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useBenefits, useContentTranslator } from '../../hooks/useContent';
import { useProducts } from '../../hooks/useProducts';
import { getCategoryStudioImage } from '../../lib/studioImages';
import { getLocalized } from '../../lib/utils';
import type { Brand, Locale } from '../../services/types';
import { useRecentlyViewedStore } from '../../store/recentlyViewedStore';
import { useUiStore } from '../../store/uiStore';

type FeaturedTab = 'new' | 'featured' | 'discounts';

/** Lucide icon allowlist for CMS benefit items (mirrors contentSeed). */
const BENEFIT_ICONS: Record<string, LucideIcon> = {
  ShieldCheck,
  Truck,
  Headset,
  BadgeCheck,
  Sparkles,
  PackageCheck,
  Clock,
  Award,
};

export function HomeBelowFold() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const recentViewedIds = useRecentlyViewedStore((s) => s.ids);
  const [bannerQuery, setBannerQuery] = useState('');
  const [featuredTab, setFeaturedTab] = useState<FeaturedTab>('new');
  const { benefits } = useBenefits();
  const tr = useContentTranslator();

  const brandsStripRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  const categoriesQuery = useCategories();
  const allProductsCountQuery = useProducts({
    page: 1,
    pageSize: 500,
    activeOnly: true,
  });
  const featuredQuery = useProducts({
    page: 1,
    pageSize: 8,
    sort: featuredTab === 'discounts' ? 'featured' : featuredTab,
    discounted: featuredTab === 'discounts' ? true : undefined,
  });
  const brandsQuery = useBrands();

  const allCategories = categoriesQuery.data ?? [];
  const categories = useMemo(
    () => allCategories.filter((c) => !c.parentId).slice(0, 8),
    [allCategories],
  );
  const brands = brandsQuery.data ?? [];
  const brandsById: Record<string, Brand> = {};
  for (const b of brands) {
    brandsById[b.id] = b;
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of allProductsCountQuery.data?.items ?? []) {
      counts[p.categoryId] = (counts[p.categoryId] ?? 0) + 1;
    }
    for (const cat of allCategories) {
      if (cat.parentId) {
        counts[cat.parentId] = (counts[cat.parentId] ?? 0) + (counts[cat.id] ?? 0);
      }
    }
    return counts;
  }, [allProductsCountQuery.data?.items, allCategories]);

  const whyItems = useMemo(() => {
    const fromCms = (benefits?.items ?? [])
      .filter((item) => item.enabled)
      .map((item) => ({
        key: item.id,
        icon: BENEFIT_ICONS[item.icon] ?? ShieldCheck,
        title: tr(item.title),
        desc: tr(item.text),
      }))
      .filter((item) => item.title.length > 0 || item.desc.length > 0);
    if (fromCms.length > 0) return fromCms;
    return [
      {
        key: 'genuine',
        icon: ShieldCheck,
        title: t('home.why.items.genuine.title'),
        desc: t('home.why.items.genuine.desc'),
      },
      {
        key: 'delivery',
        icon: Truck,
        title: t('home.why.items.delivery.title'),
        desc: t('home.why.items.delivery.desc'),
      },
      {
        key: 'warranty',
        icon: Award,
        title: t('home.why.items.warranty.title'),
        desc: t('home.why.items.warranty.desc'),
      },
      {
        key: 'support',
        icon: Headset,
        title: t('home.why.items.support.title'),
        desc: t('home.why.items.support.desc'),
      },
    ];
  }, [benefits, tr, t]);

  const benefitsTitle = tr(benefits?.title, t('home.why.title'));

  const handleBannerSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = bannerQuery.trim();
    navigate(trimmed ? `/catalog?q=${encodeURIComponent(trimmed)}` : '/catalog');
  };

  const handleStripMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    const el = brandsStripRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.pageX - el.offsetLeft,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handleStripMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = brandsStripRef.current;
    if (!el || !dragStateRef.current.active) return;
    const x = e.pageX - el.offsetLeft;
    const delta = x - dragStateRef.current.startX;
    if (Math.abs(delta) > 6) {
      dragStateRef.current.moved = true;
    }
    el.scrollLeft = dragStateRef.current.scrollLeft - delta;
  };

  const stopStripDrag = () => {
    dragStateRef.current.active = false;
  };

  return (
    <>
      {/* 2. Category Tiles Grid (direct link to /catalog?category=...) */}
      <Section id="home-categories" className="scroll-mt-24 bg-bg-page">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.categories.eyebrow')}
            title={t('home.categories.title')}
            subtitle={t('home.categories.subtitle')}
          />
          <Link
            to="/catalog"
            className="inline-flex shrink-0 items-center gap-2 rounded-control border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-1 transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800 whitespace-nowrap"
          >
            <span>{t('nav.allProducts')}</span>
            <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
          </Link>
        </div>

        {categoriesQuery.isError ? (
          <ErrorState onRetry={() => void categoriesQuery.refetch()} />
        ) : categoriesQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-5">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="relative aspect-[4/3] w-full overflow-hidden rounded-card border border-border-subtle bg-surface-muted shadow-1"
              >
                <div className="absolute inset-0 lumex-shimmer" />
              </div>
            ))}
          </div>
        ) : (
          <StaggerList className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-5">
            {categories.map((cat, idx) => {
              const catName = getLocalized(cat.name, lang);
              const studioSrc = getCategoryStudioImage(cat.slug);
              const count = categoryCounts[cat.id];
              return (
                <StaggerItem key={cat.id}>
                  <Link
                    to={`/catalog?category=${cat.slug}`}
                    className="group/cat relative flex h-full flex-col overflow-hidden rounded-card border border-border-subtle bg-surface-muted shadow-1 transition-all duration-200 hover:-translate-y-1 hover:border-border-strong hover:shadow-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden">
                      <LumexImage
                        src={studioSrc}
                        alt={catName}
                        priority={idx < 4}
                        sizes="(max-width: 640px) 50vw, 280px"
                        width={600}
                        height={450}
                        className="h-full w-full"
                        imgClassName="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:scale-105 motion-reduce:transition-none motion-reduce:group-hover/cat:scale-100"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-obsidian-900/90 via-obsidian-900/35 to-obsidian-900/0"
                      />
                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-4">
                        <div className="min-w-0">
                          <h3 className="line-clamp-2 font-heading text-small leading-tight font-bold break-words text-white sm:text-h4">
                            {catName}
                          </h3>
                          {typeof count === 'number' && count > 0 && (
                            <p className="mt-1 text-micro font-medium text-white/85 tabular-nums">
                              {t('home.categories.productsCount', { count })}
                            </p>
                          )}
                        </div>
                        <span className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors group-hover/cat:bg-white group-hover/cat:text-obsidian-900 sm:inline-flex">
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </Link>
                </StaggerItem>
              );
            })}
          </StaggerList>
        )}
      </Section>

      {/* 3. Featured Products Vitrine (8 items with New / Popular / Discounts tabs) */}
      <Section className="border-t border-border-subtle bg-surface">
        <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <EditorialHeader
            eyebrow={t('home.featured.eyebrow')}
            title={t('home.featured.title')}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Tabs
              value={featuredTab}
              onValueChange={(val) => setFeaturedTab(val as FeaturedTab)}
            >
              <TabsList>
                <TabsTrigger value="new">{t('home.featured.tabNew')}</TabsTrigger>
                <TabsTrigger value="featured">{t('home.featured.tabPopular')}</TabsTrigger>
                <TabsTrigger value="discounts">{t('home.featured.tabDiscounts')}</TabsTrigger>
              </TabsList>
            </Tabs>

            <Link
              to={
                featuredTab === 'discounts'
                  ? '/catalog?discounted=true'
                  : `/catalog?sort=${featuredTab}`
              }
              className="inline-flex shrink-0 items-center gap-2 rounded-control border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-1 transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800 whitespace-nowrap"
            >
              <span>{t('home.featured.viewAll')}</span>
              <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {featuredQuery.isError ? (
          <ErrorState onRetry={() => void featuredQuery.refetch()} />
        ) : (
          <ProductGrid
            products={featuredQuery.data?.items ?? []}
            loading={featuredQuery.isLoading}
            skeletonCount={8}
            cols={4}
            brandsById={brandsById}
            staggerKey={featuredTab}
          />
        )}
      </Section>

      {/* 4. Brands Strip */}
      <Section className="border-t border-border-subtle bg-bg-page">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.brands.eyebrow')}
            title={t('home.brands.title')}
          />
          <Link
            to="/brands"
            className="inline-flex shrink-0 items-center gap-2 rounded-control border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-1 transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800 whitespace-nowrap"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
          </Link>
        </div>

        {brandsQuery.isLoading ? (
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-14 w-44 shrink-0 rounded-control lumex-shimmer" />
            ))}
          </div>
        ) : (
          <div
            ref={brandsStripRef}
            onMouseDown={handleStripMouseDown}
            onMouseMove={handleStripMouseMove}
            onMouseUp={stopStripDrag}
            onMouseLeave={stopStripDrag}
            className="lumex-no-scrollbar flex touch-pan-x snap-x snap-mandatory gap-3 overflow-x-auto pb-2 select-none cursor-grab active:cursor-grabbing"
          >
            {brands.map((brand) => (
              <Link
                key={brand.id}
                to={`/catalog?brand=${brand.slug}`}
                onClick={(e) => {
                  if (dragStateRef.current.moved) {
                    e.preventDefault();
                  }
                }}
                draggable={false}
                className="group/brand flex min-w-[168px] shrink-0 snap-start items-center justify-center rounded-control border border-border-subtle bg-surface px-6 py-4 shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-600/40 hover:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <span className="font-heading text-small font-extrabold tracking-[0.06em] uppercase text-ink transition-colors group-hover/brand:text-emerald-800 whitespace-nowrap">
                  {brand.name}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Section>

      {/* 5. 4-Up Benefits Grid */}
      <Section className="border-t border-border-subtle bg-surface">
        <div className="mb-8">
          <EditorialHeader
            eyebrow={t('home.why.eyebrow')}
            title={benefitsTitle}
          />
        </div>

        <StaggerList className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {whyItems.map((item) => {
            const Icon = item.icon;
            return (
              <StaggerItem key={item.key}>
                <div className="flex h-full flex-col justify-between rounded-card border border-border-subtle bg-bg-page p-6 shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:bg-surface hover:shadow-2">
                  <div className="flex size-12 items-center justify-center rounded-control bg-emerald-50 text-emerald-800">
                    <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className="mt-6 space-y-2">
                    <h3 className="font-heading text-h4 font-bold text-ink">
                      {item.title}
                    </h3>
                    <p className="text-small leading-relaxed text-ink-muted">
                      {item.desc}
                    </p>
                  </div>
                </div>
              </StaggerItem>
            );
          })}
        </StaggerList>
      </Section>

      {recentViewedIds.length > 0 && (
        <Section className="border-t border-border-subtle bg-bg-page">
          <RecentlyViewedStrip />
        </Section>
      )}

      {/* 6. ONE Dark Obsidian-900 28px Rounded CTA Band + Closing Full Catalog CTA */}
      <Section className="space-y-8 bg-bg-page py-12 md:py-14">
        <div className="relative overflow-hidden rounded-hero bg-lumex-dark-cta p-8 text-white shadow-3 sm:p-12 lg:p-14">
          <div className="relative z-10 flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
            <div className="max-w-xl space-y-4">
              <p className="inline-flex items-center gap-2 text-overline uppercase text-emerald-400">
                <Spark size={12} className="text-emerald-400" />
                <span>{t('home.ctaBanner.eyebrow')}</span>
              </p>
              <h2 className="font-heading text-h2 font-bold tracking-[-0.02em] text-white">
                {t('home.ctaBanner.title')}
              </h2>
              <p className="text-lead text-ink-subtle">
                {t('home.ctaBanner.subtitle')}
              </p>
            </div>

            <form
              onSubmit={handleBannerSubmit}
              className="flex w-full max-w-lg flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <Input
                  value={bannerQuery}
                  onChange={(e) => setBannerQuery(e.target.value)}
                  placeholder={t('home.ctaBanner.placeholder')}
                  aria-label={t('home.ctaBanner.button')}
                  className="h-12 rounded-control border-transparent bg-surface pl-11 text-body text-ink focus-visible:ring-emerald-500"
                />
              </div>
              <Button
                type="submit"
                size="lg"
                className="h-12 shrink-0 px-8 font-semibold"
              >
                {t('home.ctaBanner.button')}
              </Button>
            </form>
          </div>
        </div>

      </Section>
    </>
  );
}
