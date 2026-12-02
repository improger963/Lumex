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
      {/* 2. Categories */}
      <Section>
        <div className="mb-12 flex items-end justify-between gap-4">
          <EditorialHeader
            eyebrow="Կատեգորիաներ"
            title="Ընտրիր քո ուղղությունը"
            subtitle="Պրոֆեսիոնալ գործիքներ ցանկացած շինարարական և վերանորոգման աշխատանքի համար"
          />
          <Link
            to="/catalog"
            className="hidden sm:inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-mint underline-offset-4 transition-colors hover:text-lumex-stone whitespace-nowrap shrink-0"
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
                className="overflow-hidden rounded-2xl border border-lumex-mist bg-white p-4 space-y-4 shadow-card"
              >
                <Skeleton className="aspect-[4/3] w-full rounded-2xl lumex-shimmer" />
                <Skeleton className="h-5 w-3/4 lumex-shimmer" />
              </div>
            ))}
          </div>
        ) : (
          <StaggerList className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            {categories.map((cat) => {
              const catName = getLocalized(cat.name, lang);
              return (
                <StaggerItem key={cat.id}>
                  <Link
                    to={`/category/${cat.slug}`}
                    className="group/cat relative block h-full overflow-hidden lumex-mask border border-lumex-mist bg-white shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                  >
                    <div className="aspect-[4/5] w-full overflow-hidden bg-lumex-sand relative">
                      <LumexImage
                        src={`https://picsum.photos/seed/${cat.slug}/600/750`}
                        alt={catName}
                        width={600}
                        height={750}
                        className="h-full w-full"
                        imgClassName="transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:scale-105 motion-reduce:transition-none motion-reduce:group-hover/cat:scale-100"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-lumex-graphite/80 via-lumex-graphite/20 to-transparent transition-opacity duration-300 group-hover/cat:opacity-90" />
                      <div className="absolute inset-0 bg-lumex-graphite/15 opacity-0 transition-opacity duration-300 group-hover/cat:opacity-100 motion-reduce:transition-none" />
                      <div className="absolute inset-x-0 bottom-0 p-5 z-20 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/cat:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover/cat:translate-y-0">
                        <h3 className="font-heading text-lg font-bold text-white transition-colors sm:text-xl">
                          {catName}
                        </h3>
                        <p className="mt-1 text-caption text-lumex-silver flex items-center gap-1 opacity-0 transition-opacity duration-300 group-hover/cat:opacity-100 motion-reduce:opacity-100">
                          <span>{t('common.viewAll')}</span>
                          <ArrowRight className="size-3.5" />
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

      {/* 3. Featured Products */}
      <Section className="border-t border-lumex-mist bg-lumex-sand/40">
        <div className="mb-12 flex items-end justify-between gap-4">
          <EditorialHeader
            eyebrow="Առաջարկվող"
            title="Լավագույն ընտրությունը վարպետների համար"
          />
          <Link
            to="/catalog?sort=new"
            className="hidden sm:inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-mint underline-offset-4 transition-colors hover:text-lumex-stone whitespace-nowrap shrink-0"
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

      {/* 4. Brands Strip */}
      <Section className="border-t border-lumex-mist">
        <div className="mb-10 flex items-end justify-between gap-4">
          <EditorialHeader
            eyebrow="Բրենդեր"
            title="Վստահելի ապրանքանիշեր ամբողջ աշխարհից"
          />
          <Link
            to="/brands"
            className="hidden sm:inline-flex items-center gap-1.5 text-small font-semibold text-lumex-graphite underline decoration-lumex-mint underline-offset-4 transition-colors hover:text-lumex-stone whitespace-nowrap shrink-0"
          >
            <span>{t('common.viewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {brandsQuery.isLoading ? (
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-16 w-40 shrink-0 rounded-xl lumex-shimmer" />
            ))}
          </div>
        ) : (
          <div
            ref={brandsStripRef}
            onMouseDown={handleStripMouseDown}
            onMouseMove={handleStripMouseMove}
            onMouseUp={stopStripDrag}
            onMouseLeave={stopStripDrag}
            className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4 select-none cursor-grab active:cursor-grabbing"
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
                className="group/brand flex min-w-[172px] shrink-0 snap-start items-center justify-center rounded-xl border border-lumex-mist bg-white px-6 py-5 shadow-card transition-all duration-200 hover:border-lumex-mint hover:shadow-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
              >
                <span className="relative font-heading text-base font-bold tracking-tight text-lumex-graphite whitespace-nowrap">
                  {brand.name}
                  <span className="pointer-events-none absolute inset-x-0 -bottom-1 h-0.5 w-0 rounded-pill bg-lumex-mint transition-all duration-200 group-hover/brand:w-full motion-reduce:transition-none" />
                </span>
              </Link>
            ))}
          </div>
        )}
      </Section>

      {/* 5. Why LUMEX */}
      <Section className="border-t border-lumex-mist bg-lumex-sand/40">
        <div className="mb-12">
          <EditorialHeader
            eyebrow="Ինչու LUMEX"
            title="Որակ, որ զգացվում է յուրաքանչյուր շրջադարձում"
          />
        </div>

        <StaggerList className="grid grid-cols-1 gap-8 md:grid-cols-3">
          {whyItems.map((item) => {
            const Icon = item.icon;
            return (
              <StaggerItem key={item.key}>
                <div className="flex h-full flex-col justify-between rounded-2xl border border-lumex-mist bg-white p-8 shadow-card transition-all duration-250 hover:shadow-hover">
                  <div className="flex items-center justify-between">
                    <div className="flex size-14 items-center justify-center rounded-pill bg-lumex-mint-soft text-lumex-mint-deep">
                      <Icon className="size-7" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xl font-bold text-lumex-mint-deep/60">
                      {item.num}
                    </span>
                  </div>
                  <div className="mt-6 space-y-2">
                    <h3 className="font-heading text-xl font-bold text-lumex-graphite">
                      {item.title}
                    </h3>
                    <p className="text-body text-lumex-stone">{item.desc}</p>
                  </div>
                </div>
              </StaggerItem>
            );
          })}
        </StaggerList>
      </Section>

      {/* 6. CTA Banner */}
      <Section className="bg-lumex-white py-16 md:py-24">
        <div className="relative overflow-hidden rounded-3xl bg-lumex-dark-grad p-8 sm:p-12 lg:p-16 text-white shadow-float">
          <GrainOverlay opacity={0.04} />
          <div className="relative z-20 flex flex-col justify-between gap-10 lg:flex-row lg:items-center">
            <div className="max-w-xl space-y-3">
              <div className="flex items-center gap-2 text-lumex-mint">
                <Spark size={16} />
                <span className="text-eyebrow uppercase tracking-widest text-lumex-mint font-semibold">
                  Արագ որոնում
                </span>
              </div>
              <h2 className="font-heading text-3xl font-bold text-white sm:text-h1">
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
                  className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-lumex-stone"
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
                className="h-12 bg-lumex-mint-grad text-lumex-graphite font-heading font-bold hover:shadow-card shrink-0 px-8"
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
