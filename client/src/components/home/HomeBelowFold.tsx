import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Headset,
  HelpCircle,
  PackageCheck,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  Wrench,
  Drill,
  Hammer,
  Ruler,
  Zap,
  Wind,
  Droplets,
  Disc,
  Scissors,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { EditorialHeader } from '../common/EditorialHeader';
import { ErrorState } from '../common/ErrorState';
import { LumexImage } from '../common/LumexImage';
import { ViewportReveal } from '../common/MotionPrimitives';
import { RichText } from '../common/RichText';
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
import {
  useBanners,
  useBenefits,
  useContentTranslator,
  useCta,
  useFaq,
  useMediaMap,
  useSections,
} from '../../hooks/useContent';
import { useBestSellers, useProducts, useProductsByIds } from '../../hooks/useProducts';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { planRail } from '../../lib/merchandising';
import { resolveCatalogPricing } from '../../lib/pricing';
import { invalidateDomain } from '../../lib/queryKeys';
import { isExternalUrl, resolveLocalizedRichText, safeUrl } from '../../lib/richText';
import { getCategoryStudioImage, resolveStudioImageSrc } from '../../lib/studioImages';
import { cn, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type {
  Banner,
  Brand,
  HeroBlock,
  HomeBlock,
  Locale,
  ProductRailBlock,
} from '../../services/types';
import { useRecentlyViewedStore } from '../../store/recentlyViewedStore';
import { useUiStore } from '../../store/uiStore';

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

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  'drills-drivers': Drill, 'hammer-drills': Hammer, 'cordless-screwdrivers': Drill,
  'angle-grinders': Disc, 'circular-saws': Disc, jigsaws: Scissors,
  'measuring-laser': Ruler, 'welding-equipment': Zap, generators: Zap,
  'air-compressors': Wind, 'pressure-washers': Droplets,
  'sanders-polishers': Disc, 'routers-planers': Wrench,
};

type RenderUnit =
  | { kind: 'railGroup'; key: string; rails: ProductRailBlock[] }
  | { kind: 'single'; key: string; block: HomeBlock };

function groupHomeSections(sections: HomeBlock[]): RenderUnit[] {
  const nonHero = sections.filter((b): b is Exclude<HomeBlock, HeroBlock> => b.kind !== 'hero');
  const units: RenderUnit[] = [];
  for (const block of nonHero) {
    if (block.kind === 'productRail') {
      const prev = units[units.length - 1];
      if (prev && prev.kind === 'railGroup') {
        prev.rails.push(block);
      } else {
        units.push({ kind: 'railGroup', key: `rails-${block.id}`, rails: [block] });
      }
    } else {
      units.push({ kind: 'single', key: block.id, block });
    }
  }
  return units;
}

function BannerLink({
  href,
  className,
  children,
}: {
  href?: string;
  className: string;
  children: React.ReactNode;
}) {
  const clean = href?.trim();
  if (!clean) {
    return <div className={className}>{children}</div>;
  }
  const safe = safeUrl(clean);
  if (isExternalUrl(safe)) {
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link to={safe} className={className}>
      {children}
    </Link>
  );
}

function HomeProductRails({ rails, brandsById }: { rails: ProductRailBlock[]; brandsById: Record<string, Brand> }) {
  const { t } = useTranslation();
  const tr = useContentTranslator();
  const prefersReduced = useLumexReducedMotion();
  const [activeRailId, setActiveRailId] = useState(rails[0]?.id ?? '');

  // Verified sales are the only source of a "popular" claim, so the feed runs
  // once for the whole tab set and every rail plans against the same answer.
  // Until it resolves the best-seller rail stays hidden rather than flashing a
  // skeleton over a claim it may not be allowed to make.
  const offersBestSellers = useMemo(
    () => rails.some((rail) => rail.source === 'popular'),
    [rails],
  );
  const bestSellerQuery = useBestSellers(8, offersBestSellers);
  const hasObservedSales = bestSellerQuery.isSuccess && bestSellerQuery.data?.basis === 'orders';

  const plans = useMemo(
    () => rails.map((rail) => ({ rail, plan: planRail(rail, { hasObservedSales }) })),
    [rails, hasObservedSales],
  );
  const visible = plans.filter((entry) => !entry.plan.hide);
  const selected = visible.find((entry) => entry.rail.id === activeRailId) ?? visible[0];

  // Both selectors are declared unconditionally; the inactive one never fires.
  const curatedQuery = useProductsByIds(selected?.plan.ids ?? []);
  const railQuery = useProducts(selected?.plan.params ?? {}, Boolean(selected?.plan.params));

  if (!selected) return null;

  const { rail, plan } = selected;
  const query = plan.ids ? curatedQuery : plan.params ? railQuery : bestSellerQuery;
  const products = plan.ids
    ? curatedQuery.data ?? []
    : plan.params
      ? railQuery.data?.items ?? []
      : bestSellerQuery.data?.products ?? [];

  if (visible.length === 1 && query.isSuccess && products.length === 0) return null;

  const railTitle = (entry: (typeof plans)[number]) => (
    entry.plan.titleOverridden
      ? t(entry.plan.labelKey)
      : tr(entry.rail.title, t(entry.plan.labelKey))
  );

  return (
    <Section className="bg-bg-page">
      <ViewportReveal>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-6">
          <div className="min-w-0">
            <EditorialHeader size="compact" title={railTitle(selected)} />
            {plan.badgeKey && (
              <p className="mt-1 text-micro uppercase text-ink-muted">{t(plan.badgeKey)}</p>
            )}
          </div>
          <Link to={plan.href} className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-small font-semibold text-lime-700 transition-colors duration-(--motion-button) hover:bg-lime-50 motion-reduce:transition-none">
            <span>{t('home.featured.viewAll')}</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
        {visible.length > 1 && (
          <Tabs value={rail.id} onValueChange={setActiveRailId} className="mb-5 min-w-0">
            <TabsList variant="line" className="h-auto max-w-full flex-wrap justify-start gap-3">
              {visible.map((entry) => (
                <TabsTrigger key={entry.rail.id} value={entry.rail.id} className="min-h-11 whitespace-normal px-4 py-2">{railTitle(entry)}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        {query.isError ? (
          <ErrorState onRetry={() => void query.refetch()} />
        ) : (
          <motion.div
            key={rail.id}
            initial={prefersReduced ? false : { opacity: 0.72, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: prefersReduced ? 0 : MOTION_DURATION.standard,
              ease: LUMEX_EASE,
            }}
          >
            <ProductGrid
              products={products}
              loading={query.isLoading}
              skeletonCount={8}
              cols={4}
              mobileScrollSnap
              brandsById={brandsById}
            />
          </motion.div>
        )}
      </ViewportReveal>
    </Section>
  );
}

/**
 * Live discount badge for a banner linked to a centralized promotion. The
 * percentage is derived from the resolved catalog price, never from banner copy,
 * so an expired campaign disappears on its own.
 */
function BannerPromotionBadge({ productId }: { productId: string }) {
  const wholesaleTier = useWholesaleTier();
  const query = useProductsByIds([productId], true);
  const product = query.data?.[0];
  const resolved = product ? resolveCatalogPricing(product, Date.now(), wholesaleTier) : null;
  const endsAt = resolved?.pricing.endsAt;
  const [, setExpiryTick] = useState(0);

  useEffect(() => {
    if (!endsAt) return;
    const remaining = Date.parse(endsAt) - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(
      () => setExpiryTick((tick) => tick + 1),
      Math.min(remaining + 1_000, 2_147_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [endsAt]);

  if (!resolved || resolved.discountStatus !== 'active') return null;
  if (resolved.pricing.basePrice <= resolved.price) return null;
  return (
    <span className="inline-flex w-fit items-center rounded-small bg-lime-100 px-2.5 py-1 font-sans text-caption font-bold text-ink tabular-nums">
      -{Math.round(resolved.discountPercent)}%
    </span>
  );
}

export function HomeBelowFold() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const lang = useUiStore((s) => s.lang) as Locale;
  const recentViewedIds = useRecentlyViewedStore((s) => s.ids);
  const [bannerQuery, setBannerQuery] = useState('');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubmitting, setNewsletterSubmitting] = useState(false);

  const { sections } = useSections();
  const { banners } = useBanners('home');
  const { benefits } = useBenefits();
  const { cta } = useCta();
  const { faq } = useFaq();
  const mediaMap = useMediaMap();
  const tr = useContentTranslator();
  const prefersReduced = useLumexReducedMotion();

  const brandsStripRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  const scrollBrandsBy = (delta: number) => {
    const el = brandsStripRef.current;
    if (!el) return;
    el.scrollBy({
      left: delta,
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  };

  const renderUnits = useMemo(() => groupHomeSections(sections), [sections]);
  const categoriesQuery = useCategories();
  // Category badges are a slow-moving snapshot; keep the bulk count walk cached
  // longer so navigating the storefront does not re-scan the catalog each time.
  const allProductsCountQuery = useProducts(
    { page: 1, pageSize: 500, activeOnly: true },
    true,
    5 * 60_000,
  );

  const brandsQuery = useBrands();

  const allCategories = categoriesQuery.data ?? [];
  const rootCategories = useMemo(
    () => allCategories.filter((c) => !c.parentId),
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

  const faqPreviewItems = useMemo(
    () =>
      [...(faq?.items ?? [])]
        .filter((item) => item.enabled)
        .sort((a, b) => a.order - b.order)
        .map((item) => ({
          id: item.id,
          q: tr(item.question),
          nodes: resolveLocalizedRichText(item.answer, lang),
        }))
        .filter((item) => item.q.length > 0),
    [faq, lang, tr],
  );

  const handleBannerSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = bannerQuery.trim();
    navigate(trimmed ? `/catalog?q=${encodeURIComponent(trimmed)}` : '/catalog');
  };

  const handleInlineNewsletter = async (e: FormEvent) => {
    e.preventDefault();
    const email = newsletterEmail.trim();
    if (!email || newsletterSubmitting) return;
    setNewsletterSubmitting(true);
    try {
      await api.subscribeNewsletter(email, lang);
      invalidateDomain(queryClient, 'moderationChanged');
      setNewsletterEmail('');
      toast.success(t('trust.newsletterSuccess'));
    } catch {
      toast.error(t('common.errorDescription'));
    } finally {
      setNewsletterSubmitting(false);
    }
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

  const hasExplicitBannerBlock = sections.some((b) => b.kind === 'bannerStrip');

  const renderBannerStrip = (bannerList: Banner[], keyPrefix: string) => {
    if (bannerList.length === 0) return null;
    return (
      <Section key={keyPrefix} className="bg-bg-page">
        <div className={cn('grid grid-cols-1 gap-5', bannerList.length > 1 && 'md:grid-cols-2')}>
          {bannerList.map((banner) => {
            const mediaUrl = banner.imageMediaId
              ? mediaMap[banner.imageMediaId]?.url
              : undefined;
            const title = tr(banner.title);
            const subtitle = tr(banner.text);
            return (
              <BannerLink
                key={banner.id}
                href={banner.link}
                className="group relative isolate flex min-h-64 items-end overflow-hidden rounded-hero bg-surface-dark p-6 text-white sm:min-h-80 sm:p-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600"
              >
                {mediaUrl && <div aria-hidden="true" className="absolute inset-0 -z-10">
                  <LumexImage src={mediaUrl} alt="" width={2400} height={800} sizes="(max-width: 767px) 100vw, 1280px" className="h-full w-full" imgClassName="transition-transform duration-(--motion-image) group-hover:scale-[1.03] motion-reduce:transform-none" />
                  {(title || subtitle) && <div className="absolute inset-0 bg-gradient-to-r from-surface-dark/90 via-surface-dark/50 to-transparent" />}
                </div>}
                <div className="max-w-lg space-y-3">
                  {banner.promotionProductId && (
                    <BannerPromotionBadge productId={banner.promotionProductId} />
                  )}
                  <p className="text-balance font-heading text-section font-bold text-white">
                    {title}
                  </p>
                  {subtitle && (
                    <p className="text-pretty text-body text-ink-inverse-secondary">
                      {subtitle}
                    </p>
                  )}
                  {banner.link && (
                    <span className="inline-flex min-h-11 items-center gap-2 border-b border-lime-300 pt-1 text-small font-semibold text-white">
                      <span>{t('common.viewAll')}</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </span>
                  )}
                </div>
              </BannerLink>
            );
          })}
        </div>
      </Section>
    );
  };

  const renderUnit = (unit: RenderUnit) => {
    if (unit.kind === 'railGroup') {
      return <HomeProductRails key={unit.key} rails={unit.rails} brandsById={brandsById} />;
    }

    const block = unit.block;
    switch (block.kind) {
      case 'categoryTiles': {
        const categories =
          block.categoryIds && block.categoryIds.length > 0
            ? allCategories.filter((c) => block.categoryIds!.includes(c.id))
            : rootCategories.slice(0, 8);
        if (!categoriesQuery.isLoading && !categoriesQuery.isError && categories.length === 0) return null;
        return (
          <Section
            key={unit.key}
            id="home-categories"
            className="scroll-mt-[calc(var(--lumex-header-offset,96px)+0.75rem)] bg-bg-page py-8 md:py-10 lg:pt-10 lg:pb-12"
          >
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-6">
              <EditorialHeader
                size="compact"
                title={tr(block.title, t('home.categories.title'))}
              />
              <Link
                to="/catalog"
                className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-small font-semibold text-lime-700 transition-colors duration-(--motion-button) hover:bg-lime-50 motion-reduce:transition-none"
              >
                <span>{t('nav.allProducts')}</span>
                <ArrowRight className="size-4 text-lime-700" aria-hidden="true" />
              </Link>
            </div>

            {categoriesQuery.isError ? (
              <ErrorState onRetry={() => void categoriesQuery.refetch()} />
            ) : categoriesQuery.isLoading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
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
              <StaggerList immediate className="grid grid-cols-2 gap-3 md:gap-5 lg:grid-cols-4">
                {categories.map((cat, idx) => {
                  const catName = getLocalized(cat.name, lang);
                  const studioSrc = resolveStudioImageSrc(cat.image ?? '') || getCategoryStudioImage(cat.slug);
                  const CategoryIcon = CATEGORY_ICONS[cat.slug] ?? Wrench;
                  const featured = categories.length >= 6 && idx < 2;
                  const count = categoryCounts[cat.id];
                  return (
                    <StaggerItem key={cat.id} immediate className={cn(featured && 'lg:col-span-2')}>
                      <Link
                        to={`/catalog?category=${cat.slug}`}
                        className="group/cat relative flex h-full flex-col overflow-hidden rounded-category bg-surface-muted shadow-1 transition-[transform,box-shadow] duration-(--motion-hover) hover:-translate-y-0.5 hover:shadow-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600 motion-reduce:transform-none"
                      >
                        <div className={cn('relative aspect-[4/3] w-full overflow-hidden', featured && 'lg:aspect-[2/1]')}>
                          {studioSrc ? (
                            <LumexImage
                              src={studioSrc}
                              alt={catName}
                              missingKind="category"
                              sizes={featured ? '(max-width: 767px) 50vw, 640px' : '(max-width: 767px) 50vw, 320px'}
                              width={600}
                              height={450}
                              className="h-full w-full"
                              fallbackIcon={CategoryIcon}
                              imgClassName="transition-transform duration-(--motion-image) ease-out group-hover/cat:scale-[1.03] motion-reduce:transform-none"
                            />
                          ) : (
                            <div className="flex h-full w-full items-start justify-center bg-surface-muted pt-6 text-ink-muted sm:pt-10">
                              <CategoryIcon className="size-12 sm:size-16" strokeWidth={1.25} aria-hidden="true" />
                            </div>
                          )}
                          {studioSrc && <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface-dark/90 via-surface-dark/15 to-transparent"
                          />}
                          <div className={cn('absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3 sm:p-5', studioSrc ? 'text-white' : 'text-ink')}>
                            <div className="min-w-0">
                              <h3 className="font-heading text-small font-semibold leading-snug sm:text-body md:text-h4">
                                {catName}
                              </h3>
                              {typeof count === 'number' && count > 0 && (
                                <p className="mt-1 text-caption font-medium opacity-85 tabular-nums">
                                  {t('home.categories.productsCount', { count })}
                                </p>
                              )}
                            </div>
                            <span className="hidden size-9 shrink-0 items-center justify-center rounded-full border border-current/30 transition-transform duration-(--motion-hover) group-hover/cat:translate-x-0.5 motion-reduce:transform-none sm:inline-flex">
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
        );
      }

      case 'brandsRow':
        if (!brandsQuery.isLoading && !brandsQuery.isError && brands.length === 0) return null;
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-bg-page">
            <ViewportReveal>
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-6">
                <EditorialHeader
                  size="compact"
                  title={tr(block.title, t('home.brands.title'))}
                />
                <div className="flex items-center gap-2">
                  <div className="hidden items-center gap-1 sm:flex">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={() => scrollBrandsBy(-320)}
                      aria-label={t('home.carousel.previous')}
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={() => scrollBrandsBy(320)}
                      aria-label={t('home.carousel.next')}
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <Link
                    to="/brands"
                    className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-small font-semibold text-lime-700 transition-colors duration-(--motion-button) hover:bg-lime-50 motion-reduce:transition-none"
                  >
                    <span>{t('common.viewAll')}</span>
                    <ArrowRight className="size-4 text-lime-700" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {brandsQuery.isError ? (
                <ErrorState onRetry={() => void brandsQuery.refetch()} />
              ) : brandsQuery.isLoading ? (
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
                  tabIndex={0}
                  role="region"
                  aria-label={tr(block.title, t('home.brands.title'))}
                  className="flex min-w-0 touch-pan-x snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain rounded-control pb-3 select-none cursor-grab focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 active:cursor-grabbing"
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
                      className="group/brand flex min-h-20 min-w-40 shrink-0 snap-start items-center justify-center border-r border-border-default px-8 py-4 transition-colors duration-(--motion-hover) hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600"
                    >
                      <span className="whitespace-nowrap font-heading text-h3 font-bold text-ink-secondary transition-colors group-hover/brand:text-ink">
                        {brand.name}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </ViewportReveal>
          </Section>
        );

      case 'benefits': {
        const sourceItems =
          block.items && block.items.length > 0
            ? block.items
            : benefits?.items ?? [];
        const whyItems = sourceItems
          .filter((item) => item.enabled)
          .map((item) => ({
            key: item.id,
            icon: BENEFIT_ICONS[item.icon] ?? ShieldCheck,
            title: tr(item.title),
            desc: tr(item.text),
          }))
          .filter((item) => item.title.length > 0 || item.desc.length > 0);
        if (whyItems.length === 0) return null;
        const benefitsTitle = tr(
          block.title,
          tr(benefits?.title, t('home.why.title')),
        );
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-surface">
            <div className="mb-6 lg:mb-7">
              <EditorialHeader
                size="compact"
                title={benefitsTitle}
              />
            </div>

            <StaggerList className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {whyItems.map((item) => {
                const Icon = item.icon;
                return (
                  <StaggerItem key={item.key}>
                    <div className="flex h-full flex-col gap-4 border-t border-border-default py-5">
                      <div className="text-ink">
                        <Icon className="size-7" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <div className="space-y-2">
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
        );
      }

      case 'bannerStrip': {
        const chosen =
          block.bannerIds.length > 0
            ? banners.filter((b) => block.bannerIds.includes(b.id))
            : banners;
        return renderBannerStrip(chosen, unit.key);
      }

      case 'faqTeaser': {
        if (faqPreviewItems.length === 0) return null;
        const count = block.count && block.count > 0 ? block.count : 5;
        const preview = faqPreviewItems.slice(0, count);
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-surface">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-6">
              <EditorialHeader
                size="compact"
                title={tr(block.title, t('trust.faqTitle'))}
              />
              <Link
                to="/faq"
                className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-small font-semibold text-lime-700 transition-colors duration-(--motion-button) hover:bg-lime-50 motion-reduce:transition-none"
              >
                <span>{t('common.viewAll')}</span>
                <ArrowRight className="size-4 text-lime-700" aria-hidden="true" />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {preview.map((item) => (
                <div
                  key={item.id}
                  className="border-t border-border-default py-5"
                >
                  <p className="flex items-start gap-2.5 font-heading text-h4 font-bold text-ink">
                    <HelpCircle className="mt-0.5 size-4 shrink-0 text-lime-700" aria-hidden="true" />
                    <span>{item.q}</span>
                  </p>
                  <div className="mt-2 pl-6.5 text-small text-ink-muted">
                    <RichText
                      nodes={item.nodes}
                      lang={lang}
                      resolveMedia={(id) => mediaMap[id] ?? null}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Section>
        );
      }

      case 'richText': {
        const nodes = resolveLocalizedRichText(block.body, lang);
        if (nodes.length === 0) return null;
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-surface">
            <RichText
              nodes={nodes}
              lang={lang}
              resolveMedia={(id) => mediaMap[id] ?? null}
              className="mx-auto max-w-3xl space-y-3"
            />
          </Section>
        );
      }

      case 'newsletter':
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-bg-page">
            <div className="flex flex-col justify-between gap-5 rounded-hero bg-surface-muted p-5 sm:p-8 lg:flex-row lg:items-center">
              <div className="max-w-xl space-y-1.5">
                <h2 className="font-heading text-h3 font-bold text-ink">
                  {tr(block.title, t('trust.newsletterTitle'))}
                </h2>
                <p className="text-small text-ink-muted">
                  {tr(block.text, t('trust.newsletterDesc'))}
                </p>
              </div>
              <form
                onSubmit={(e) => void handleInlineNewsletter(e)}
                className="flex w-full min-w-0 max-w-lg flex-wrap gap-2"
              >
                <Input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder={t('trust.newsletterPlaceholder')}
                  aria-label={t('trust.newsletterPlaceholder')}
                  autoComplete="email"
                  className="h-12 min-w-0 flex-1 basis-48 text-base md:text-base"
                />
                <Button type="submit" loading={newsletterSubmitting} className="h-12 shrink-0">
                  {t('trust.newsletterBtn')}
                </Button>
              </form>
            </div>
          </Section>
        );

      case 'callback':
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-surface">
            <div className="flex flex-col justify-between gap-4 rounded-hero bg-surface-muted p-5 sm:p-8 md:flex-row md:items-center">
              <div className="max-w-xl space-y-1.5">
                <h2 className="font-heading text-h3 font-bold text-ink">
                  {tr(block.title, t('trust.callbackTitle'))}
                </h2>
                <p className="text-small text-ink-muted">
                  {tr(block.text, t('trust.callbackDesc'))}
                </p>
              </div>
              <Button nativeButton={false} render={<Link to="/contact" />} className="shrink-0">
                <span>{t('nav.contact')}</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </Section>
        );

      case 'darkCta': {
        if (!cta) return null;
        const ctaTitle = tr(block.title, tr(cta.title, t('home.ctaBanner.title')));
        const ctaText = tr(block.text, tr(cta.text, t('home.ctaBanner.subtitle')));
        const ctaBtnLabel = tr(
          block.button?.label,
          tr(cta.button.label, t('home.ctaBanner.button')),
        );
        const ctaUrl =
          block.button?.url?.trim() || cta.button.url?.trim() || '/catalog';

        return (
          <div key={unit.key}>
            {recentViewedIds.length > 0 && (
              <Section className="border-t border-border-subtle bg-bg-page">
                <RecentlyViewedStrip embedded />
              </Section>
            )}

            <Section className="bg-bg-page py-6 md:py-8">
              <div className="rounded-hero bg-surface-dark px-5 py-6 sm:px-7 sm:py-7 lg:px-9 lg:py-8">
                <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-8">
                  <div className="max-w-2xl space-y-3">
                    <p className="inline-flex items-center gap-2 text-overline uppercase text-action">
                      <Spark size={12} aria-hidden="true" />
                      <span>{t('home.ctaBanner.eyebrow')}</span>
                    </p>
                    <h2 className="text-balance font-heading text-section font-bold text-ink-inverse">
                      {ctaTitle}
                    </h2>
                    <p className="max-w-prose text-pretty text-body text-ink-inverse-secondary">
                      {ctaText}
                    </p>
                  </div>

                  {ctaUrl === '/catalog' ? (
                    <form
                      onSubmit={handleBannerSubmit}
                      className="flex w-full flex-col gap-3 sm:flex-row sm:items-center"
                    >
                      <div className="relative min-w-0 flex-1">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-muted"
                          aria-hidden="true"
                        />
                        <Input
                          value={bannerQuery}
                          onChange={(e) => setBannerQuery(e.target.value)}
                          placeholder={t('home.ctaBanner.placeholder')}
                          aria-label={t('home.ctaBanner.button')}
                          enterKeyHint="search"
                          className="h-12 rounded-control border-transparent bg-surface pl-10 text-base text-ink placeholder:text-ink-muted focus-visible:border-action focus-visible:ring-2 focus-visible:ring-action/40"
                        />
                      </div>
                      <Button
                        type="submit"
                        size="lg"
                        className="h-12 w-full shrink-0 px-5 focus-visible:ring-action focus-visible:ring-offset-surface-dark sm:w-auto"
                      >
                        {ctaBtnLabel}
                      </Button>
                    </form>
                  ) : (
                    <BannerLink
                      href={ctaUrl}
                      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-control bg-action px-6 text-small font-semibold text-action-foreground transition-[background-color,transform] duration-(--motion-button) hover:bg-action-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action focus-visible:ring-offset-2 focus-visible:ring-offset-surface-dark active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 sm:w-auto"
                    >
                      <span>{ctaBtnLabel}</span>
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </BannerLink>
                  )}
                </div>
              </div>
            </Section>
          </div>
        );
      }

      default:
        return null;
    }
  };

  const hasDarkCtaRendered = renderUnits.some(
    (u) => u.kind === 'single' && u.block.kind === 'darkCta' && Boolean(cta),
  );

  return (
    <>
      {!hasExplicitBannerBlock &&
        banners.length > 0 &&
        renderBannerStrip(banners, 'home-auto-banners')}
      {renderUnits.map(renderUnit)}
      {!hasDarkCtaRendered && recentViewedIds.length > 0 && (
        <Section className="border-t border-border-subtle bg-bg-page">
          <RecentlyViewedStrip embedded />
        </Section>
      )}
    </>
  );
}
