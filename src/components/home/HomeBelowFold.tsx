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
import {
  ArrowRight,
  Award,
  BadgeCheck,
  Clock,
  Headset,
  HelpCircle,
  PackageCheck,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { EditorialHeader } from '../common/EditorialHeader';
import { ErrorState } from '../common/ErrorState';
import { LumexImage } from '../common/LumexImage';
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
import { useProducts, useProductsByIds } from '../../hooks/useProducts';
import { invalidateDomain } from '../../lib/queryKeys';
import { isExternalUrl, resolveLocalizedRichText, safeUrl } from '../../lib/richText';
import { getCategoryStudioImage } from '../../lib/studioImages';
import { getLocalized } from '../../lib/utils';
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

export function HomeBelowFold() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const lang = useUiStore((s) => s.lang) as Locale;
  const recentViewedIds = useRecentlyViewedStore((s) => s.ids);
  const [bannerQuery, setBannerQuery] = useState('');
  const [activeRailId, setActiveRailId] = useState<string>('');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubmitting, setNewsletterSubmitting] = useState(false);

  const { sections } = useSections();
  const { banners } = useBanners('home');
  const { benefits } = useBenefits();
  const { cta } = useCta();
  const { faq } = useFaq();
  const mediaMap = useMediaMap();
  const tr = useContentTranslator();

  const brandsStripRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  const renderUnits = useMemo(() => groupHomeSections(sections), [sections]);
  const allProductRails = useMemo(
    () => sections.filter((b): b is ProductRailBlock => b.kind === 'productRail'),
    [sections],
  );

  useEffect(() => {
    if (allProductRails.length === 0) return;
    if (!activeRailId || !allProductRails.some((r) => r.id === activeRailId)) {
      setActiveRailId(allProductRails[0].id);
    }
  }, [allProductRails, activeRailId]);

  const activeRail =
    allProductRails.find((r) => r.id === activeRailId) ?? allProductRails[0];

  const categoriesQuery = useCategories();
  const allProductsCountQuery = useProducts({
    page: 1,
    pageSize: 500,
    activeOnly: true,
  });

  const isManualRail = activeRail?.source === 'manual';
  const featuredQuery = useProducts(
    {
      page: 1,
      pageSize: 8,
      sort:
        activeRail?.source === 'popular' || activeRail?.source === 'discounted'
          ? 'featured'
          : 'new',
      discounted: activeRail?.source === 'discounted' ? true : undefined,
    },
    Boolean(activeRail && !isManualRail),
  );
  const manualRailQuery = useProductsByIds(
    isManualRail ? activeRail?.productIds ?? [] : [],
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
      <Section key={keyPrefix} className="bg-bg-page pt-2 pb-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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
                className="group relative flex min-h-[140px] items-center justify-between gap-4 overflow-hidden rounded-card border border-border-subtle bg-surface p-5 shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-600/40 hover:shadow-2"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-heading text-h4 font-bold text-ink group-hover:text-emerald-800">
                    {title}
                  </p>
                  {subtitle && (
                    <p className="line-clamp-2 text-small text-ink-muted">
                      {subtitle}
                    </p>
                  )}
                  {banner.link && (
                    <span className="inline-flex items-center gap-1.5 pt-1 text-caption font-semibold text-emerald-700">
                      <span>{t('common.viewAll')}</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </span>
                  )}
                </div>
                {mediaUrl && (
                  <div className="size-24 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface-muted">
                    <LumexImage
                      src={mediaUrl}
                      alt={title}
                      fit="cover"
                      className="size-full"
                    />
                  </div>
                )}
              </BannerLink>
            );
          })}
        </div>
      </Section>
    );
  };

  const renderUnit = (unit: RenderUnit) => {
    if (unit.kind === 'railGroup') {
      const rails = unit.rails;
      const selectedRail =
        rails.find((r) => r.id === activeRailId) ?? rails[0];
      const railViewAllUrl =
        selectedRail.source === 'discounted'
          ? '/catalog?discounted=true'
          : selectedRail.source === 'popular'
            ? '/catalog?sort=featured'
            : selectedRail.source === 'new'
              ? '/catalog?sort=new'
              : '/catalog';
      const railProducts =
        selectedRail.source === 'manual'
          ? manualRailQuery.data ?? []
          : featuredQuery.data?.items ?? [];
      const railLoading =
        selectedRail.source === 'manual'
          ? manualRailQuery.isLoading
          : featuredQuery.isLoading;
      const railError =
        selectedRail.source === 'manual'
          ? manualRailQuery.isError
          : featuredQuery.isError;

      return (
        <Section key={unit.key} className="border-t border-border-subtle bg-surface">
          <div className="mb-6 flex flex-col gap-5 lg:mb-7 lg:flex-row lg:items-end lg:justify-between">
            <EditorialHeader
              eyebrow={t('home.featured.eyebrow')}
              title={t('home.featured.title')}
            />

            <div className="flex flex-wrap items-center gap-3">
              {rails.length > 1 && (
                <Tabs
                  value={selectedRail.id}
                  onValueChange={(val) => setActiveRailId(val)}
                >
                  <TabsList>
                    {rails.map((rail) => {
                      const defaultLabel =
                        rail.source === 'new'
                          ? t('home.featured.tabNew')
                          : rail.source === 'popular'
                            ? t('home.featured.tabPopular')
                            : rail.source === 'discounted'
                              ? t('home.featured.tabDiscounts')
                              : t('home.featured.title');
                      return (
                        <TabsTrigger key={rail.id} value={rail.id}>
                          {tr(rail.title, defaultLabel)}
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>
                </Tabs>
              )}

              <Link
                to={railViewAllUrl}
                className="inline-flex shrink-0 items-center gap-2 rounded-control border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-1 transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800 whitespace-nowrap"
              >
                <span>{t('home.featured.viewAll')}</span>
                <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {railError ? (
            <ErrorState
              onRetry={() =>
                void (selectedRail.source === 'manual'
                  ? manualRailQuery.refetch()
                  : featuredQuery.refetch())
              }
            />
          ) : (
            <ProductGrid
              products={railProducts}
              loading={railLoading}
              skeletonCount={8}
              cols={4}
              brandsById={brandsById}
              staggerKey={selectedRail.id}
            />
          )}
        </Section>
      );
    }

    const block = unit.block;
    switch (block.kind) {
      case 'categoryTiles': {
        const categories =
          block.categoryIds && block.categoryIds.length > 0
            ? allCategories.filter((c) => block.categoryIds!.includes(c.id))
            : rootCategories.slice(0, 8);
        return (
          <Section
            key={unit.key}
            id="home-categories"
            className="scroll-mt-24 bg-bg-page pt-8 pb-8 md:pt-10 md:pb-10 lg:pt-12 lg:pb-12"
          >
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between lg:mb-7">
              <EditorialHeader
                eyebrow={t('home.categories.eyebrow')}
                title={tr(block.title, t('home.categories.title'))}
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
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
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
              <StaggerList className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {categories.map((cat, idx) => {
                  const catName = getLocalized(cat.name, lang);
                  const studioSrc = cat.image || getCategoryStudioImage(cat.slug);
                  const count = categoryCounts[cat.id];
                  return (
                    <StaggerItem key={cat.id}>
                      <Link
                        to={`/catalog?category=${cat.slug}`}
                        className="group/cat relative flex h-full flex-col overflow-hidden rounded-card border border-border-subtle bg-surface-muted shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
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
                            imgClassName="transition-transform duration-200 ease-out group-hover/cat:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/cat:scale-100"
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
        );
      }

      case 'brandsRow':
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-bg-page">
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between lg:mb-7">
              <EditorialHeader
                eyebrow={t('home.brands.eyebrow')}
                title={tr(block.title, t('home.brands.title'))}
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
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between lg:mb-7">
              <EditorialHeader
                eyebrow={t('trust.faqNav')}
                title={tr(block.title, t('trust.faqTitle'))}
              />
              <Link
                to="/faq"
                className="inline-flex shrink-0 items-center gap-2 rounded-control border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-1 transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800 whitespace-nowrap"
              >
                <span>{t('common.viewAll')}</span>
                <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {preview.map((item) => (
                <div
                  key={item.id}
                  className="rounded-card border border-border-subtle bg-bg-page p-5 shadow-1"
                >
                  <p className="flex items-start gap-2.5 font-heading text-h4 font-bold text-ink">
                    <HelpCircle className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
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
            <div className="flex flex-col justify-between gap-6 rounded-card border border-border-subtle bg-surface p-6 shadow-1 sm:flex-row sm:items-center sm:p-8">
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
                className="flex w-full max-w-md flex-col gap-2 sm:flex-row"
              >
                <Input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder={t('trust.newsletterPlaceholder')}
                  className="h-11"
                />
                <Button type="submit" loading={newsletterSubmitting} className="h-11 shrink-0">
                  {t('trust.newsletterBtn')}
                </Button>
              </form>
            </div>
          </Section>
        );

      case 'callback':
        return (
          <Section key={unit.key} className="border-t border-border-subtle bg-surface">
            <div className="flex flex-col justify-between gap-4 rounded-card border border-border-subtle bg-bg-page p-6 shadow-1 sm:flex-row sm:items-center sm:p-8">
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
                <RecentlyViewedStrip />
              </Section>
            )}

            <Section className="space-y-8 bg-bg-page py-12 md:py-14">
              <div className="relative overflow-hidden rounded-hero bg-lumex-dark-cta p-8 text-white shadow-3 sm:p-12 lg:p-14">
                <div className="relative z-10 flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
                  <div className="max-w-xl space-y-4">
                    <p className="inline-flex items-center gap-2 text-overline uppercase text-emerald-400">
                      <Spark size={12} className="text-emerald-400" />
                      <span>{t('home.ctaBanner.eyebrow')}</span>
                    </p>
                    <h2 className="font-heading text-h2 font-bold tracking-[-0.02em] text-white">
                      {ctaTitle}
                    </h2>
                    <p className="text-lead text-ink-subtle">{ctaText}</p>
                  </div>

                  {ctaUrl === '/catalog' ? (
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
                          aria-label={ctaBtnLabel}
                          className="h-12 rounded-control border-transparent bg-surface pl-11 text-body text-ink focus-visible:ring-emerald-500"
                        />
                      </div>
                      <Button
                        type="submit"
                        size="lg"
                        className="h-12 shrink-0 px-8 font-semibold"
                      >
                        {ctaBtnLabel}
                      </Button>
                    </form>
                  ) : (
                    <BannerLink
                      href={ctaUrl}
                      className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-control bg-emerald-600 px-8 text-small font-semibold text-white transition-colors hover:bg-emerald-500"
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
          <RecentlyViewedStrip />
        </Section>
      )}
    </>
  );
}
