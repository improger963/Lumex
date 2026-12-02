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
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useProducts } from '../../hooks/useProducts';
import { getCategoryStudioImage } from '../../lib/studioImages';
import { getLocalized } from '../../lib/utils';
import type { Brand, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function HomeBelowFold() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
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
      {/* 2. Curated Categories Showcase */}
      <Section id="home-categories" className="scroll-mt-24">
        <div className="mb-12 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.categories.eyebrow')}
            title={t('home.categories.title')}
            subtitle={t('home.categories.subtitle')}
          />
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-mint underline-offset-4 transition-colors hover:text-lumex-mint-deep whitespace-nowrap shrink-0"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {categoriesQuery.isError ? (
          <ErrorState onRetry={() => void categoriesQuery.refetch()} />
        ) : categoriesQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-xl border border-lumex-mist bg-white p-3 space-y-3 shadow-card"
              >
                <Skeleton className="aspect-[4/5] w-full rounded-lg lumex-shimmer" />
                <Skeleton className="h-5 w-3/4 lumex-shimmer" />
              </div>
            ))}
          </div>
        ) : (
          <StaggerList className="grid grid-cols-2 gap-5 sm:grid-cols-4 lg:gap-6">
            {categories.map((cat, idx) => {
              const catName = getLocalized(cat.name, lang);
              const studioSrc = getCategoryStudioImage(cat.slug);
              return (
                <StaggerItem key={cat.id}>
                  <Link
                    to={`/category/${cat.slug}`}
                    className="group/cat relative block h-full overflow-hidden rounded-xl border border-lumex-mist/90 bg-white p-1.5 shadow-card transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-lumex-silver hover:shadow-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                  >
                    <div className="relative aspect-[4/5] w-full overflow-hidden rounded-lg bg-lumex-sand">
                      <LumexImage
                        src={studioSrc}
                        alt={catName}
                        width={600}
                        height={750}
                        className="h-full w-full"
                        imgClassName="transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:scale-105 motion-reduce:transition-none motion-reduce:group-hover/cat:scale-100"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-lumex-graphite/90 via-lumex-graphite/30 to-transparent transition-opacity duration-300" />
                      <span
                        aria-hidden="true"
                        className="absolute top-3.5 left-4 font-mono text-[11px] font-medium tracking-[0.14em] text-white/75"
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="absolute inset-x-0 bottom-0 z-20 p-4 sm:p-5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover/cat:translate-y-0">
                        <h3 className="font-serif text-lg leading-snug font-semibold text-white sm:text-xl">
                          {catName}
                        </h3>
                        <p className="mt-1.5 flex items-center gap-1.5 text-[12px] tracking-[0.04em] text-lumex-mint opacity-85 transition-opacity duration-300 group-hover/cat:opacity-100">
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
      <Section className="border-t border-lumex-mist bg-lumex-sand/55">
        <div className="mb-12 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.featured.eyebrow')}
            title={t('home.featured.title')}
          />
          <Link
            to="/catalog?sort=new"
            className="inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-mint underline-offset-4 transition-colors hover:text-lumex-mint-deep whitespace-nowrap shrink-0"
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

      {/* 4. Authorized Houses / Brands Strip */}
      <Section className="border-t border-lumex-mist">
        <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <EditorialHeader
            eyebrow={t('home.brands.eyebrow')}
            title={t('home.brands.title')}
          />
          <Link
            to="/brands"
            className="inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-mint underline-offset-4 transition-colors hover:text-lumex-mint-deep whitespace-nowrap shrink-0"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {brandsQuery.isLoading ? (
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-16 w-44 shrink-0 rounded-lg lumex-shimmer" />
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
                className="group/brand flex min-w-[184px] shrink-0 snap-start items-center justify-center rounded-lg border border-lumex-mist/90 bg-white px-7 py-5 lumex-specular transition-all duration-200 hover:border-lumex-graphite/35 hover:shadow-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep"
              >
                <span className="relative font-heading text-sm font-bold tracking-[0.12em] uppercase text-lumex-graphite whitespace-nowrap">
                  {brand.name}
                  <span className="pointer-events-none absolute inset-x-0 -bottom-1.5 h-px w-0 bg-lumex-mint-deep transition-all duration-200 group-hover/brand:w-full motion-reduce:transition-none" />
                </span>
              </Link>
            ))}
          </div>
        )}
      </Section>

      {/* 5. Atelier Standards (Architectural Hairline Pillars) */}
      <Section className="border-t border-lumex-mist bg-lumex-sand/50">
        <div className="mb-12">
          <EditorialHeader
            eyebrow={t('home.why.eyebrow')}
            title={t('home.why.title')}
          />
        </div>

        <div className="overflow-hidden rounded-xl border border-lumex-mist/90 bg-white lumex-specular">
          <StaggerList className="grid grid-cols-1 divide-y divide-lumex-mist md:grid-cols-3 md:divide-x md:divide-y-0">
            {whyItems.map((item) => {
              const Icon = item.icon;
              return (
                <StaggerItem key={item.key}>
                  <div className="flex h-full flex-col justify-between p-8 lg:p-10 transition-colors duration-200 hover:bg-lumex-sand/35">
                    <div className="flex items-center justify-between">
                      <div className="flex size-11 items-center justify-center rounded-md border border-lumex-mint/30 bg-lumex-mint-soft/75 text-lumex-mint-deep">
                        <Icon className="size-5" aria-hidden="true" />
                      </div>
                      <span className="font-serif text-3xl italic font-semibold text-lumex-mint-deep/55">
                        {item.num}
                      </span>
                    </div>
                    <div className="mt-8 space-y-2.5">
                      <h3 className="font-serif text-2xl font-semibold text-lumex-graphite">
                        {item.title}
                      </h3>
                      <p className="text-body leading-relaxed text-lumex-stone">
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

      {/* 6. Obsidian Architectural Concierge Search Banner */}
      <Section className="bg-lumex-white py-16 md:py-24">
        <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-lumex-dark-grad p-8 sm:p-12 lg:p-16 text-white shadow-float">
          <GrainOverlay opacity={0.045} />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-lumex-brass/60 to-transparent"
          />
          <div className="relative z-20 flex flex-col justify-between gap-10 lg:flex-row lg:items-center">
            <div className="max-w-xl space-y-3.5">
              <div className="flex items-center gap-2.5 text-lumex-mint">
                <Spark size={14} />
                <span className="text-eyebrow uppercase text-lumex-mint">
                  {t('home.ctaBanner.eyebrow')}
                </span>
              </div>
              <h2 className="font-serif text-3xl font-semibold tracking-tight text-white sm:text-5xl">
                {t('home.ctaBanner.title')}
              </h2>
              <p className="text-lead text-lumex-silver">
                {t('home.ctaBanner.subtitle')}
              </p>
            </div>

            <form
              onSubmit={handleBannerSubmit}
              className="flex w-full max-w-lg flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-lumex-stone"
                  aria-hidden="true"
                />
                <Input
                  value={bannerQuery}
                  onChange={(e) => setBannerQuery(e.target.value)}
                  placeholder={t('home.ctaBanner.placeholder')}
                  aria-label={t('home.ctaBanner.button')}
                  className="h-12 border-transparent bg-white pl-11 text-base text-lumex-graphite focus-visible:ring-lumex-mint"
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
