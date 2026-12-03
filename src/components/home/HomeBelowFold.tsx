import {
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
  Headset,
  Search,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { EditorialHeader } from '../common/EditorialHeader';
import { ErrorState } from '../common/ErrorState';
import { GrainOverlay } from '../common/GrainOverlay';
import { LumexImage } from '../common/LumexImage';
import { Section } from '../common/Section';
import { Spark } from '../common/Spark';
import { StaggerItem, StaggerList } from '../common/StaggerList';
import { ProductGrid } from '../product/ProductGrid';
import { RecentlyViewedStrip } from '../product/RecentlyViewedStrip';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useProducts } from '../../hooks/useProducts';
import { getCategoryStudioImage } from '../../lib/studioImages';
import { getLocalized } from '../../lib/utils';
import type { Brand, Locale } from '../../services/types';
import { useRecentlyViewedStore } from '../../store/recentlyViewedStore';
import { useUiStore } from '../../store/uiStore';

export function HomeBelowFold() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const recentViewedIds = useRecentlyViewedStore((s) => s.ids);
  const [bannerQuery, setBannerQuery] = useState('');

  const brandsStripRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  const categoriesQuery = useCategories();
  const featuredQuery = useProducts({ page: 1, pageSize: 8, sort: 'featured' });
  const brandsQuery = useBrands();

  const categories = (categoriesQuery.data ?? []).slice(0, 8);
  const brands = brandsQuery.data ?? [];
  const brandsById: Record<string, Brand> = {};
  for (const b of brands) {
    brandsById[b.id] = b;
  }

  const whyItems = [
    {
      num: '01',
      key: 'genuine',
      icon: ShieldCheck,
      title: t('home.why.items.genuine.title'),
      desc: t('home.why.items.genuine.desc'),
    },
    {
      num: '02',
      key: 'delivery',
      icon: Truck,
      title: t('home.why.items.delivery.title'),
      desc: t('home.why.items.delivery.desc'),
    },
    {
      num: '03',
      key: 'warranty',
      icon: Award,
      title: t('home.why.items.warranty.title'),
      desc: t('home.why.items.warranty.desc'),
    },
    {
      num: '04',
      key: 'support',
      icon: Headset,
      title: t('home.why.items.support.title'),
      desc: t('home.why.items.support.desc'),
    },
  ];

  const handleBannerSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = bannerQuery.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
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
      {/* 2. Curated Categories Showcase (01–08) */}
      <Section id="home-categories" className="scroll-mt-24 bg-alabaster-50">
        <div className="mb-12 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.categories.eyebrow')}
            title={t('home.categories.title')}
            subtitle={t('home.categories.subtitle')}
          />
          <Link
            to="/catalog"
            className="inline-flex shrink-0 items-center gap-1.5 text-small font-semibold text-ink underline decoration-emerald-600 underline-offset-4 transition-colors hover:text-emerald-700 whitespace-nowrap"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {categoriesQuery.isError ? (
          <ErrorState onRetry={() => void categoriesQuery.refetch()} />
        ) : categoriesQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="space-y-3 overflow-hidden rounded-md border border-alabaster-200 bg-alabaster-50 p-3 shadow-1"
              >
                <Skeleton className="aspect-[4/5] w-full rounded-xs lumex-shimmer" />
                <Skeleton className="h-5 w-3/4 lumex-shimmer" />
              </div>
            ))}
          </div>
        ) : (
          <StaggerList className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            {categories.map((cat, idx) => {
              const catName = getLocalized(cat.name, lang);
              const studioSrc = getCategoryStudioImage(cat.slug);
              return (
                <StaggerItem key={cat.id}>
                  <Link
                    to={`/category/${cat.slug}`}
                    className="group/cat relative block h-full overflow-hidden rounded-md border border-alabaster-200 bg-alabaster-50 shadow-1 transition-[transform,box-shadow,border-color] duration-250 hover:-translate-y-0.5 hover:border-alabaster-300 hover:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                  >
                    <div className="relative aspect-[4/5] w-full overflow-hidden bg-alabaster-100">
                      <LumexImage
                        src={studioSrc}
                        alt={catName}
                        width={600}
                        height={750}
                        className="h-full w-full"
                        imgClassName="transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:scale-105 motion-reduce:transition-none motion-reduce:group-hover/cat:scale-100"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-obsidian-950/92 via-obsidian-950/35 to-transparent transition-opacity duration-300" />
                      <span
                        aria-hidden="true"
                        className="absolute top-3.5 left-4 font-mono text-[11px] font-semibold tracking-[0.14em] text-accent-brass"
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="absolute inset-x-0 bottom-0 z-20 p-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:-translate-y-1 sm:p-5 motion-reduce:transition-none motion-reduce:group-hover/cat:translate-y-0">
                        <h3 className="font-serif text-lg leading-snug font-medium text-alabaster-50 sm:text-xl">
                          {catName}
                        </h3>
                        <p className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-emerald-500 transition-colors group-hover/cat:text-alabaster-50">
                          <span>{t('common.viewAll')}</span>
                          <ArrowRight className="size-3.5 transition-transform duration-200 group-hover/cat:translate-x-0.5" />
                        </p>
                      </div>
                    </div>
                  </Link>
                </StaggerItem>
              );
            })}
          </StaggerList>
        )}
      </Section>

      {/* 3. Featured Collection */}
      <Section className="border-t border-alabaster-200 bg-alabaster-100">
        <div className="mb-12 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.featured.eyebrow')}
            title={t('home.featured.title')}
          />
          <Link
            to="/catalog?sort=new"
            className="inline-flex shrink-0 items-center gap-1.5 text-small font-semibold text-ink underline decoration-emerald-600 underline-offset-4 transition-colors hover:text-emerald-700 whitespace-nowrap"
          >
            <span>{t('home.featured.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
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
          />
        )}
      </Section>

      {/* 4. Authorized Houses / Brands Strip (Grayscale -> Color) */}
      <Section className="border-t border-alabaster-200 bg-alabaster-50">
        <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.brands.eyebrow')}
            title={t('home.brands.title')}
          />
          <Link
            to="/brands"
            className="inline-flex shrink-0 items-center gap-1.5 text-small font-semibold text-ink underline decoration-emerald-600 underline-offset-4 transition-colors hover:text-emerald-700 whitespace-nowrap"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {brandsQuery.isLoading ? (
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-16 w-44 shrink-0 rounded-md lumex-shimmer" />
            ))}
          </div>
        ) : (
          <div
            ref={brandsStripRef}
            onMouseDown={handleStripMouseDown}
            onMouseMove={handleStripMouseMove}
            onMouseUp={stopStripDrag}
            onMouseLeave={stopStripDrag}
            className="lumex-no-scrollbar flex touch-pan-x snap-x snap-mandatory gap-4 overflow-x-auto pb-4 select-none cursor-grab active:cursor-grabbing"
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
                className="group/brand flex min-w-[184px] shrink-0 snap-start items-center justify-center rounded-md border border-alabaster-200 bg-alabaster-50 px-7 py-5 opacity-75 grayscale transition-all duration-200 hover:border-obsidian-950 hover:opacity-100 hover:grayscale-0 hover:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <span className="relative font-heading text-sm font-bold tracking-[0.12em] uppercase text-ink whitespace-nowrap">
                  {brand.name}
                  <span className="pointer-events-none absolute inset-x-0 -bottom-1.5 h-px w-0 bg-emerald-600 transition-all duration-200 group-hover/brand:w-full motion-reduce:transition-none" />
                </span>
              </Link>
            ))}
          </div>
        )}
      </Section>

      {/* 5. 4-Item Thin-Line Trust Strip */}
      <Section className="border-t border-alabaster-200 bg-alabaster-100">
        <div className="mb-12">
          <EditorialHeader
            eyebrow={t('home.why.eyebrow')}
            title={t('home.why.title')}
          />
        </div>

        <div className="overflow-hidden rounded-md border border-alabaster-200 bg-alabaster-50 shadow-1">
          <StaggerList className="grid grid-cols-1 divide-y divide-alabaster-200 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            {whyItems.map((item) => {
              const Icon = item.icon;
              return (
                <StaggerItem key={item.key}>
                  <div className="flex h-full flex-col justify-between p-7 transition-colors duration-200 hover:bg-alabaster-100/60 lg:p-8">
                    <div className="flex items-center justify-between">
                      <div className="flex size-11 items-center justify-center rounded-md border border-alabaster-200 bg-emerald-50 text-emerald-700">
                        <Icon className="size-5" strokeWidth={1.5} aria-hidden="true" />
                      </div>
                      <span className="font-mono text-caption font-semibold text-accent-brass">
                        {item.num}
                      </span>
                    </div>
                    <div className="mt-7 space-y-2">
                      <h3 className="font-serif text-h4 font-medium text-ink">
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
        </div>
      </Section>

      {recentViewedIds.length > 0 && (
        <Section className="border-t border-alabaster-200 bg-alabaster-50">
          <RecentlyViewedStrip />
        </Section>
      )}

      {/* 6. Obsidian Architectural Concierge Search Band */}
      <Section className="border-t border-alabaster-200 bg-alabaster-50 py-14 md:py-24">
        <div className="relative overflow-hidden rounded-lg border border-obsidian-800 bg-obsidian-950 p-8 text-alabaster-50 shadow-3 sm:p-12 lg:p-16">
          <GrainOverlay opacity={0.045} />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-lumex-emerald-glow"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent-brass/65 to-transparent"
          />
          <div className="relative z-20 flex flex-col justify-between gap-10 lg:flex-row lg:items-center">
            <div className="max-w-xl space-y-3.5">
              <div className="flex items-center gap-2.5">
                <Spark size={14} className="text-emerald-500" />
                <span className="text-overline uppercase text-accent-brass">
                  {t('home.ctaBanner.eyebrow')}
                </span>
              </div>
              <h2 className="font-serif text-3xl font-medium tracking-tight text-alabaster-50 sm:text-h2">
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
                  className="h-12 border-transparent bg-alabaster-50 pl-11 text-body text-ink focus-visible:ring-emerald-500"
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
