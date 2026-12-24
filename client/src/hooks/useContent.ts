import { useCallback, useContext, useEffect, useMemo } from 'react';
import {
  QueryClient,
  QueryClientContext,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { DEFAULT_BRAND_NAME, DEFAULT_TITLE_TEMPLATE, formatBrandTitle } from '../lib/brand';
import { resolveLocalized, resolveLocalizedRichText } from '../lib/richText';
import { api } from '../services/apiClient';
import { useUiStore } from '../store/uiStore';
import type {
  AnnouncementContent,
  Banner,
  BannerPlacement,
  BenefitsContent,
  ConsentContent,
  ContentKind,
  ContentPayload,
  CtaContent,
  DailyOfferContent,
  FaqContent,
  HeroBlock,
  HeroSlidesContent,
  HomeBlock,
  HomeContent,
  Locale,
  LocalizedString,
  MediaAsset,
  NavigationContent,
  PageContent,
  SeoDefaultsContent,
  SiteInfoContent,
} from '../services/types';

/**
 * CMS read/write hooks (see docs/CONTENT.md).
 *
 * The storefront reads through ONE aggregated public query (`useSiteContent`)
 * so every section shares a single fetch + cache entry; the derived
 * hooks below are cheap `useMemo` selectors over that aggregate. Admin screens
 * use the record/list/version queries and the mutation hooks, which invalidate
 * the central `contentChanged` domain so every open tab (storefront + admin)
 * stays in sync without a reload.
 */

const PUBLIC_CONTENT_STALE_MS = 120_000;
const ADMIN_CONTENT_STALE_MS = 30_000;

// ---------------------------------------------------------- language helpers

/** Current UI locale, the `lang` half of the content fallback chain. */
export function useContentLang(): Locale {
  return useUiStore((s) => s.lang);
}

/**
 * Resolves the requested locale, then the other locale. Technical defaults apply
 * only to missing values; explicitly empty authored copy stays empty.
 */
export function useContentTranslator() {
  const lang = useContentLang();
  return useCallback(
    (value: LocalizedString | undefined | null, seedDefault?: string): string =>
      resolveLocalized(value, lang, value == null ? seedDefault : ''),
    [lang],
  );
}

// ------------------------------------------------------- storefront: public

/**
 * Refetch the aggregate exactly when the next publish/unpublish boundary
 * passes, so scheduled content appears or expires without a manual reload.
 * Multiple consumers share one cache entry, so each timer invalidates the same
 * query key at the same instant (cheap, idempotent).
 */
function usePublicContentScheduleRefresh(
  client: QueryClient,
  nextChangeAt: number | undefined,
): void {
  useEffect(() => {
    if (!nextChangeAt) return;
    const delay = Math.min(
      Math.max(0, nextChangeAt - Date.now()) + 250,
      2_147_000_000,
    );
    const timer = window.setTimeout(() => {
      void client.invalidateQueries({ queryKey: queryKeys.content.public });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [client, nextChangeAt]);
}

/** The single aggregated public read of all published content. */
export function useSiteContent() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.content.public,
    queryFn: () => api.getPublicSiteContent(),
    staleTime: PUBLIC_CONTENT_STALE_MS,
    refetchOnMount: false,
  });
  usePublicContentScheduleRefresh(queryClient, query.data?.nextScheduleChangeAt);
  return query;
}

export function useSiteInfo() {
  const { data, isLoading } = useSiteContent();
  const siteInfo = useMemo<SiteInfoContent | null>(
    () => data?.siteInfo ?? null,
    [data],
  );
  return { siteInfo, isLoading };
}

export function useNavigation() {
  const { data, isLoading } = useSiteContent();
  const navigation = useMemo<NavigationContent | null>(
    () => data?.navigation ?? null,
    [data],
  );
  return { navigation, isLoading };
}

export function useHomeContent() {
  const { data, isLoading } = useSiteContent();
  const home = useMemo<HomeContent | null>(() => data?.home ?? null, [data]);
  return { home, isLoading };
}

/** Enabled home-builder blocks, ordered — what the storefront renders. */
export function useSections() {
  const { data, isLoading } = useSiteContent();
  const sections = useMemo<HomeBlock[]>(() => {
    const blocks = data?.home.blocks ?? [];
    return blocks
      .filter((block) => block.enabled)
      .sort((a, b) => a.order - b.order);
  }, [data]);
  return { sections, isLoading };
}

/** The first enabled hero block, or null when the hero is turned off. */
export function useHeroContent() {
  const { data, isLoading } = useSiteContent();
  const hero = useMemo<HeroBlock | null>(() => {
    const blocks = data?.home.blocks ?? [];
    const found = [...blocks].sort((a, b) => a.order - b.order).find((block) => block.kind === 'hero' && block.enabled);
    return found && found.kind === 'hero' ? found : null;
  }, [data]);
  return { hero, isLoading };
}

export function useBenefits() {
  const { data, isLoading } = useSiteContent();
  const benefits = useMemo<BenefitsContent | null>(
    () => data?.benefits ?? null,
    [data],
  );
  return { benefits, isLoading };
}

/**
 * Hero carousel configuration with only the slides that are live right now
 * (enabled + inside their own start/end window, ordered). The aggregate already
 * filters, this hook only supplies a typed, memoized shape plus the "no slides"
 * signal the storefront uses to fall back gracefully.
 */
export function useHeroSlides() {
  const { data, isLoading } = useSiteContent();
  const config = useMemo<HeroSlidesContent>(() => {
    return (
      data?.heroSlides ?? {
        enabled: false,
        autoplayMs: 6000,
        transition: 'fade',
        slides: [],
      }
    );
  }, [data]);
  return { config, slides: config.slides, isLoading };
}

/** The live daily-offer merchandising record (null when hidden/off). */
export function useDailyOffer() {
  const { data, isLoading } = useSiteContent();
  const offer = useMemo<DailyOfferContent | null>(
    () => data?.dailyOffer ?? null,
    [data],
  );
  return { offer, isLoading };
}

export function useFaq() {
  const { data, isLoading } = useSiteContent();
  const faq = useMemo<FaqContent | null>(() => data?.faq ?? null, [data]);
  return { faq, isLoading };
}

export function useCta() {
  const { data, isLoading } = useSiteContent();
  const cta = useMemo<CtaContent | null>(() => data?.cta ?? null, [data]);
  return { cta, isLoading };
}

export function useAnnouncement() {
  const { data, isLoading } = useSiteContent();
  const announcement = useMemo<AnnouncementContent | null>(
    () => data?.announcement ?? null,
    [data],
  );
  return { announcement, isLoading };
}

export function useConsent() {
  const { data, isLoading } = useSiteContent();
  const consent = useMemo<ConsentContent | null>(
    () => data?.consent ?? null,
    [data],
  );
  return { consent, isLoading };
}

export function useSeoDefaults() {
  const { data, isLoading } = useSiteContent();
  const seo = useMemo<SeoDefaultsContent | null>(() => data?.seo ?? null, [data]);
  return { seo, isLoading };
}

/**
 * Enabled banners for a placement, already window-filtered and priority-sorted
 * by the aggregate. Omit `placement` to get every live banner.
 */
export function useBanners(placement?: BannerPlacement) {
  const { data, isLoading } = useSiteContent();
  const banners = useMemo<Banner[]>(() => {
    const all = data?.banners ?? [];
    return placement ? all.filter((banner) => banner.placement === placement) : all;
  }, [data, placement]);
  return { banners, isLoading };
}

/** A single published page by slug (about/contact/delivery/privacy/…). */
export function usePage(slug: string | undefined) {
  const { data, isLoading } = useSiteContent();
  const page = useMemo<PageContent | null>(() => {
    if (!slug) return null;
    return data?.pages[slug] ?? null;
  }, [data, slug]);
  return { page, isLoading };
}

export function useMediaMap(): Record<string, MediaAsset> {
  const { data } = useSiteContent();
  return useMemo(() => data?.mediaUrls ?? {}, [data]);
}

export function useMediaUrl(mediaId: string | undefined): string | null {
  const mediaMap = useMediaMap();
  if (!mediaId) return null;
  return mediaMap[mediaId]?.url ?? null;
}

const FALLBACK_NOOP_QUERY_CLIENT = new QueryClient();

/**
 * Provider-safe dynamic brand/SEO hook for Logo, RouteErrorFallback, and all pages.
 * Falls back gracefully when rendered inside an isolated test without QueryClientProvider.
 */
export function useSiteBrand() {
  const ctxClient = useContext(QueryClientContext);
  const client = ctxClient ?? FALLBACK_NOOP_QUERY_CLIENT;
  const lang = useContentLang();

  const contentQuery = useQuery(
    {
      queryKey: queryKeys.content.public,
      queryFn: () => api.getPublicSiteContent(),
      staleTime: PUBLIC_CONTENT_STALE_MS,
      refetchOnMount: false,
      enabled: Boolean(ctxClient),
    },
    client,
  );
  const settingsQuery = useQuery(
    {
      queryKey: queryKeys.storeSettings,
      queryFn: () => api.getPublicSettings(),
      staleTime: 1000 * 60 * 5,
      refetchOnMount: false,
      enabled: Boolean(ctxClient),
    },
    client,
  );

  usePublicContentScheduleRefresh(
    client,
    contentQuery.data?.nextScheduleChangeAt,
  );

  const siteInfo = contentQuery.data?.siteInfo;
  const seo = contentQuery.data?.seo;
  const mediaUrls = contentQuery.data?.mediaUrls;
  const settings = settingsQuery.data;

  const settingsName = resolveLocalized(settings?.storeName, lang, '');
  const brandName = siteInfo?.brandNameSource === 'cms'
    ? resolveLocalized(siteInfo.brandName, lang, '')
    : resolveLocalized(siteInfo?.brandName, lang, settingsName || DEFAULT_BRAND_NAME);
  const tagline = siteInfo?.taglineSource === 'cms'
    ? resolveLocalized(siteInfo.tagline, lang, '')
    : resolveLocalized(settings?.tagline, lang, '');
  const legalName = resolveLocalized(siteInfo?.legalName, lang, brandName);
  const logoUrl = siteInfo?.logoMediaId
    ? mediaUrls?.[siteInfo.logoMediaId]?.url ?? null
    : null;
  const titleTemplate = seo?.titleTemplate ?? DEFAULT_TITLE_TEMPLATE;

  const formatTitle = useCallback(
    (pageTitle: string) =>
      formatBrandTitle(pageTitle, titleTemplate, brandName),
    [titleTemplate, brandName],
  );

  return {
    brandName,
    tagline,
    legalName,
    taxId: siteInfo?.taxId?.trim() || '',
    logoUrl,
    titleTemplate,
    seoDefaults: seo,
    defaultOgImageUrl: (() => {
      // An explicit empty SEO id clears the image; legacy Site Info is fallback-only.
      const id = seo?.ogImageMediaId ?? siteInfo?.ogImageMediaId;
      return id === undefined ? undefined : (mediaUrls?.[id]?.url ?? '');
    })(),
    formatTitle,
  };
}

/**
 * Legal/informational page override.
 *
 * Returns the published CMS title + resolved rich-text body when a page record
 * carries content. Only a missing published record — or a record that was never
 * authored — permits the caller's bundled legal fallback.
 *
 * A published record can still be an empty authoring slot (a seeded page with
 * no title and no body yet). Such a record must not blank out the content the
 * page would otherwise render: `hasBody` tells the caller whether the CMS copy
 * is actually there, and a completely empty record resolves to `null` so it
 * cannot present itself as a page either.
 */
export function useCmsPageOverride(slug: string) {
  const { page, isLoading } = usePage(slug);
  const lang = useContentLang();
  const tr = useContentTranslator();
  return useMemo(() => {
    if (!page) return null;
    const nodes = resolveLocalizedRichText(page.body, lang);
    const title = tr(page.title, '');
    const hasBody = nodes.length > 0;

    if (!hasBody && !title.trim()) return null;

    return { title, nodes, lang, page, hasBody };
  }, [page, lang, tr, isLoading]);
}

// ------------------------------------------------------------ admin: reads

export function useContentList(kind?: ContentKind) {
  return useQuery({
    queryKey: queryKeys.content.list(kind),
    queryFn: () => api.listContentRecords(kind),
    staleTime: ADMIN_CONTENT_STALE_MS,
  });
}

export function useContentRecord(key: string | undefined) {
  return useQuery({
    queryKey: queryKeys.content.record(key),
    queryFn: () => api.getContentRecord(key as string),
    enabled: Boolean(key),
    staleTime: ADMIN_CONTENT_STALE_MS,
  });
}

export function useContentVersions(key: string | undefined) {
  return useQuery({
    queryKey: queryKeys.content.versions(key),
    queryFn: () => api.listContentVersions(key as string),
    enabled: Boolean(key),
  });
}

export function useContentCompleteness() {
  return useQuery({
    queryKey: queryKeys.content.completeness,
    queryFn: () => api.checkContentCompleteness(),
    staleTime: ADMIN_CONTENT_STALE_MS,
  });
}

/** Staff-only preview aggregate (includes drafts) for the admin Preview pane. */
export function usePreviewSiteContent(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.content.public, 'preview'] as const,
    queryFn: () => api.previewSiteContent(),
    enabled,
    staleTime: ADMIN_CONTENT_STALE_MS,
  });
}

// ------------------------------------------------------- admin: mutations

export function useSaveContentDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, payload }: { key: string; payload: ContentPayload }) =>
      api.saveContentDraft(key, payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

export function usePublishContent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      expectedVersion,
    }: {
      key: string;
      expectedVersion?: number;
    }) => api.publishContentRecord(key, expectedVersion),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

export function useUnpublishContent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      expectedVersion,
    }: {
      key: string;
      expectedVersion?: number;
    }) => api.unpublishContentRecord(key, expectedVersion),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

export function useScheduleContent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      publishAt,
      unpublishAt,
      expectedVersion,
    }: {
      key: string;
      publishAt: string;
      unpublishAt?: string;
      expectedVersion?: number;
    }) => api.scheduleContentRecord(key, publishAt, unpublishAt, expectedVersion),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

export function useRevertContent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, version }: { key: string; version: number }) =>
      api.revertContentToVersion(key, version),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

/**
 * A new custom CMS page. The server derives the record key from the slug and
 * answers 409 CONTENT_EXISTS for a duplicate, so the list refresh is the only
 * client-side bookkeeping needed.
 */
export function useCreateContentPage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (document: Parameters<typeof api.createContentPage>[0]) =>
      api.createContentPage(document),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

/** Deletes a page by slug. Singletons and published pages are refused server-side. */
export function useDeleteContentPage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => api.deleteContentPage(slug),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

// ------------------------------------------------------------- admin: media

/**
 * Media library read. Filters are sent to the server (`q`, `folder`,
 * `visibility`) so the library and the picker page the same truth, and each
 * filter combination keeps its own cache entry under the `media` prefix that
 * `contentChanged` invalidates.
 */
export function useMediaAssets(
  params?: Parameters<typeof api.listMediaAssets>[0],
) {
  return useQuery({
    queryKey: [...queryKeys.media.all, 'list', params ?? {}] as const,
    queryFn: () => api.listMediaAssets(params),
    staleTime: ADMIN_CONTENT_STALE_MS,
  });
}

export function useMediaUsage(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.media.usage(id),
    queryFn: () => api.getMediaAssetUsage(id as string),
    enabled: Boolean(id),
  });
}

export function useCreateMediaAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.createMediaAsset>[0]) =>
      api.createMediaAsset(input),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

export function useUpdateMediaAlt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      alt,
      folder,
    }: {
      id: string;
      alt: LocalizedString;
      folder?: string;
    }) => api.updateMediaAssetAlt(id, alt, folder),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

/**
 * Swaps the bytes behind an existing asset. The id survives, so every record
 * referencing the image keeps rendering — the safe way to correct artwork
 * without hunting down each usage.
 */
export function useReplaceMediaAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) =>
      api.replaceMediaAsset(id, file),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}

export function useDeleteMediaAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteMediaAsset(id),
    onSuccess: () => {
      invalidateDomain(queryClient, 'contentChanged');
    },
  });
}
