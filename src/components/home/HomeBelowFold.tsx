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
import { ErrorState } from '../common/ErrorState';
import { LumexImage } from '../common/LumexImage';
import { StaggerItem, StaggerList } from '../common/StaggerList';
import { ProductGrid } from '../product/ProductGrid';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useProducts } from '../../hooks/useProducts';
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
  const featuredQuery = useProducts({ page: 1, pageSize: 8, sort: 'new' });
  const brandsQuery = useBrands();

  const categories = (categoriesQuery.data ?? []).slice(0, 8);
  const brands = brandsQuery.data ?? [];
  const brandsById: Record<string, Brand> = {};
  for (const b of brands) {
    brandsById[b.id] = b;
  }

  const whyItems = [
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
      {/* 2. Categories */}
      <section className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6">
        <div className="mb-8 flex items-end justify-between gap-4">
          <h2 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h2">
            {t('home.categories.title')}
          </h2>
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-amber underline-offset-4 transition-colors hover:text-lumex-stone whitespace-nowrap shrink-0"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {categoriesQuery.isError ? (
          <ErrorState onRetry={() => void categoriesQuery.refetch()} />
        ) : categoriesQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-lg border border-lumex-mist bg-white p-3 space-y-3"
              >
                <Skeleton className="aspect-[4/3] w-full rounded-md" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ))}
          </div>
        ) : (
          <StaggerList className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
            {categories.map((cat) => {
              const catName = getLocalized(cat.name, lang);
              return (
                <StaggerItem key={cat.id}>
                  <Link
                    to={`/category/${cat.slug}`}
                    className="group/cat block h-full overflow-hidden rounded-lg border border-lumex-mist bg-white shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-amber motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden bg-lumex-sand">
                      <LumexImage
                        src={`https://picsum.photos/seed/${cat.slug}/600/450`}
                        alt={catName}
                        width={600}
                        height={450}
                        className="h-full w-full"
                        imgClassName="transition-transform duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:scale-105 motion-reduce:transition-none motion-reduce:group-hover/cat:scale-100"
                      />
                    </div>
                    <div className="p-3.5 sm:p-4">
                      <h3 className="font-heading text-sm font-semibold text-lumex-graphite transition-colors sm:text-base line-clamp-2">
                        {catName}
                      </h3>
                    </div>
                  </Link>
                </StaggerItem>
              );
            })}
          </StaggerList>
        )}
      </section>

      {/* 3. Featured Products */}
      <section className="mx-auto max-w-[1280px] border-t border-lumex-mist px-4 py-16 sm:px-6">
        <div className="mb-8 flex items-end justify-between gap-4">
          <h2 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h2">
            {t('home.featured.title')}
          </h2>
          <Link
            to="/catalog?sort=new"
            className="inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-amber underline-offset-4 transition-colors hover:text-lumex-stone whitespace-nowrap shrink-0"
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
      </section>

      {/* 4. Brands Strip */}
      <section className="mx-auto max-w-[1280px] border-t border-lumex-mist px-4 py-16 sm:px-6">
        <div className="mb-6 flex items-end justify-between gap-4">
          <h2 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h2">
            {t('home.brands.title')}
          </h2>
          <Link
            to="/brands"
            className="inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-amber underline-offset-4 transition-colors hover:text-lumex-stone whitespace-nowrap shrink-0"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {brandsQuery.isLoading ? (
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-16 w-40 shrink-0 rounded-md" />
            ))}
          </div>
        ) : (
          <div
            ref={brandsStripRef}
            onMouseDown={handleStripMouseDown}
            onMouseMove={handleStripMouseMove}
            onMouseUp={stopStripDrag}
            onMouseLeave={stopStripDrag}
            className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 select-none cursor-grab active:cursor-grabbing"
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
                className="group/brand flex min-w-[152px] shrink-0 snap-start items-center justify-center rounded-lg border border-lumex-mist bg-white px-5 py-4 shadow-soft transition-colors hover:border-lumex-amber focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-amber"
              >
                <span className="relative font-heading text-base font-bold tracking-tight text-lumex-graphite whitespace-nowrap">
                  {brand.name}
                  <span className="pointer-events-none absolute inset-x-0 -bottom-1 h-0.5 w-0 rounded-pill bg-lumex-amber transition-all duration-200 group-hover/brand:w-full motion-reduce:transition-none" />
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 5. Why LUMEX */}
      <section className="mx-auto max-w-[1280px] border-t border-lumex-mist px-4 py-16 sm:px-6">
        <h2 className="mb-8 font-heading text-2xl font-bold text-lumex-graphite sm:text-h2">
          {t('home.why.title')}
        </h2>

        <StaggerList className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {whyItems.map((item) => {
            const Icon = item.icon;
            return (
              <StaggerItem key={item.key}>
                <div className="flex h-full flex-col gap-4 rounded-lg border border-lumex-mist bg-white p-6 shadow-card">
                  <div className="flex size-12 items-center justify-center rounded-pill bg-lumex-amber-soft text-lumex-graphite">
                    <Icon className="size-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="font-heading text-lg font-semibold text-lumex-graphite">
                      {item.title}
                    </h3>
                    <p className="text-small text-lumex-stone">{item.desc}</p>
                  </div>
                </div>
              </StaggerItem>
            );
          })}
        </StaggerList>
      </section>

      {/* 6. CTA Banner */}
      <section className="w-full bg-lumex-graphite text-white">
        <div className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6">
          <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
            <div className="max-w-xl space-y-2">
              <h2 className="font-heading text-2xl font-bold text-white sm:text-h2">
                {t('home.ctaBanner.title')}
              </h2>
              <p className="text-body text-lumex-silver">
                {t('home.ctaBanner.subtitle')}
              </p>
            </div>

            <form
              onSubmit={handleBannerSubmit}
              className="flex w-full max-w-lg flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-lumex-stone"
                  aria-hidden="true"
                />
                <Input
                  value={bannerQuery}
                  onChange={(e) => setBannerQuery(e.target.value)}
                  placeholder={t('home.ctaBanner.placeholder')}
                  aria-label={t('home.ctaBanner.button')}
                  className="h-11 border-transparent bg-white pl-10 text-lumex-graphite"
                />
              </div>
              <Button type="submit" size="lg" className="shrink-0">
                {t('home.ctaBanner.button')}
              </Button>
            </form>
          </div>
        </div>
      </section>
    </>
  );
}
