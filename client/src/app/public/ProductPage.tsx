import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  GitCompareArrows,
  Heart,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Star,
  Store,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { StatusPill } from '../../components/admin/StatusPill';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EditorialHeader } from '../../components/common/EditorialHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';
import { CollapseRegion, PresenceFade, StateFeedbackSwap } from '../../components/common/MotionPrimitives';
import { PriceBlock } from '../../components/common/PriceBlock';
import { QuantityStepper } from '../../components/common/QuantityStepper';
import { StockBadge } from '../../components/common/StockBadge';
import { MessengerLinks } from '../../components/communication/MessengerLinks';
import { ProductGallery } from '../../components/product/ProductGallery';
import { ProductGrid } from '../../components/product/ProductGrid';
import { QuickOrderModal } from '../../components/product/QuickOrderModal';
import { RecentlyViewedStrip } from '../../components/product/RecentlyViewedStrip';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { Textarea } from '../../components/ui/textarea';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import {
  useCreateProductReview,
  useProductReviews,
  useWishlist,
} from '../../hooks/useCommerce';
import { useFrequentlyBoughtTogether, useProduct, useRelatedProducts } from '../../hooks/useProduct';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import {
  overlayAuthoritativePrice,
  useAuthoritativePriceCard,
} from '../../hooks/usePricing';
import {
  useDeliveryRangeLabel,
  useProductDeliveryEstimate,
} from '../../hooks/useDelivery';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { usePromotionExpiryTick } from '../../hooks/usePromotionExpiry';
import {
  resolveDeliverySettings,
  resolveShippingMethodConfig,
} from '../../lib/delivery';
import {
  getWebPushPermission,
  requestWebPushPermission,
} from '../../lib/notifications';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { resolveCatalogPricing } from '../../lib/pricing';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';
import type { BackendPriceCard } from '../../services/http/pricing';
import {
  buildBreadcrumbJsonLd,
  buildProductGroupJsonLd,
  buildProductJsonLd,
  resolveCanonicalUrl,
  usePageSeo,
} from '../../lib/seo';
import { buildCanonicalUrl } from '../../lib/seoConfig';
import { catalogKeyFor, cn, formatShortDate, getLocalized } from '../../lib/utils';
import {
  backInStockSchema,
  reviewFormSchema,
  type BackInStockFormValues,
  type ReviewFormValues,
} from '../../lib/validation';
import { api } from '../../services/apiClient';
import { ApiError, type Brand, type Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useRecentlyViewedStore } from '../../store/recentlyViewedStore';
import { useUiStore } from '../../store/uiStore';
import { NotFoundPage } from './NotFoundPage';

export function ProductPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { slug = '' } = useParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const addToCart = useCartStore((s) => s.add);
  const pushRecentlyViewed = useRecentlyViewedStore((s) => s.push);
  const { isWishlisted, toggle: toggleWishlist } = useWishlist();
  const compareIds = useCompareStore((s) => s.ids);
  const toggleCompare = useCompareStore((s) => s.toggle);

  const prefersReduced = useLumexReducedMotion();
  const [qty, setQty] = useState(1);
  const [wishlistPending, setWishlistPending] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const justAddedTimerRef = useRef<number | null>(null);
  const reviewsRef = useRef<HTMLDivElement | null>(null);
  const [descOpen, setDescOpen] = useState(true);
  const [specsOpen, setSpecsOpen] = useState(false);
  const [shippingOpen, setShippingOpen] = useState(false);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);
  const quickOrderTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [bundleCheckedIds, setBundleCheckedIds] = useState<string[]>([]);
  const [backInStockSubmitted, setBackInStockSubmitted] = useState(false);
  const [pushPermission, setPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getWebPushPermission());
  const keyboardOpen = useVirtualKeyboardOpen();
  const [loadedSnapshotSlug, setLoadedSnapshotSlug] = useState<string | null>(
    null,
  );
  const [liveUpdated, setLiveUpdated] = useState(false);
  const liveSnapshotRef = useRef<{ id: string; price: number; stock: number } | null>(
    null,
  );
  const setContactContext = useUiStore((s) => s.setContactContext);

  useEffect(() => {
    return () => {
      if (justAddedTimerRef.current !== null) {
        window.clearTimeout(justAddedTimerRef.current);
      }
    };
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((state) => state.role);
  const permissions = useAuthStore((state) => state.permissions);
  const preview = searchParams.get('preview') === '1'
    && Boolean(user) && (role === 'admin' || role === 'manager')
    && (permissions === null || permissions.includes('products'));
  const productQuery = useProduct(slug, preview);
  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const { data: settings } = useStoreSettings();
  const wholesaleTier = useWholesaleTier();

  const product = productQuery.data;
  const deliveryEstimate = useProductDeliveryEstimate(product, Math.max(1, qty));
  const deliveryRangeLabel = useDeliveryRangeLabel(deliveryEstimate);
  // Public-only endpoints cannot resolve an inactive staff preview.
  const publicProductId = product?.active ? product.id : undefined;
  const relatedQuery = useRelatedProducts(publicProductId ?? '', 4);
  const coPurchaseQuery = useFrequentlyBoughtTogether(publicProductId ?? '', 3);
  const reviewsQuery = useProductReviews(publicProductId ?? '');
  const createReviewMutation = useCreateProductReview(product?.id ?? '');

  // The selected variant lives in the URL (`?variant=`), never in local state.
  // This is the single source of truth so a direct link, a browser back/forward
  // and a hard refresh all restore the exact configuration the shopper was
  // viewing (BUG-022). 'base' (or an absent/unknown value) resolves to the main
  // product itself, which is always a valid, selectable default option.
  const requestedVariantParam = searchParams.get('variant');
  const selectedVariant = useMemo(() => {
    if (!product?.variants || !requestedVariantParam || requestedVariantParam === 'base') {
      return undefined;
    }
    return product.variants.find((v) => v.id === requestedVariantParam);
  }, [product?.variants, requestedVariantParam]);
  const catalogKey = product
    ? selectedVariant
      ? `variant:${selectedVariant.id}`
      : `product:${product.id}`
    : '';
  const activeSpecs = selectedVariant
    ? selectedVariant.specs ?? []
    : product?.specs ?? [];

  useEffect(() => {
    if (!product || product.slug !== slug || !requestedVariantParam || requestedVariantParam === 'base') {
      return;
    }
    if (product.variants?.some((variant) => variant.id === requestedVariantParam)) return;
    setSearchParams((prev) => {
      if (prev.get('variant') !== requestedVariantParam) return prev;
      const next = new URLSearchParams(prev);
      next.delete('variant');
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [product, slug, requestedVariantParam, setSearchParams]);

  const selectVariant = useCallback(
    (id?: string) => {
      setSearchParams(
        (prev) => {
          if ((!prev.get('variant') || prev.get('variant') === 'base') && (!id || id === 'base')) {
            return prev;
          }
          const next = new URLSearchParams(prev);
          if (!id || id === 'base') next.delete('variant');
          else next.set('variant', id);
          return next;
        },
        { preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  // This reset belongs to a product change only. `setSearchParams` is recreated by
  // react-router whenever `location.search` moves, so selecting a variant used to
  // re-run this effect and delete the `?variant=` it had just written: the variant
  // price card was fetched but immediately thrown away and the base price stayed on
  // screen. Seeding the ref with the mount slug also keeps a direct `?variant=` link
  // working (BUG-022: a direct link must restore the exact configuration viewed);
  // every value this effect resets already holds that same default on mount.
  const lastResetSlugRef = useRef<string | null>(slug);

  useEffect(() => {
    if (lastResetSlugRef.current === slug) return;
    lastResetSlugRef.current = slug;
    setQty(1);
    setBackInStockSubmitted(false);
    setLoadedSnapshotSlug(null);
    setLiveUpdated(false);
    setJustAdded(false);
    setDescOpen(true);
    setSpecsOpen(false);
    setShippingOpen(false);
    setReviewsOpen(false);
    liveSnapshotRef.current = null;
  }, [slug]);

  useEffect(() => {
    if (product?.id && product.slug === slug) {
      setLoadedSnapshotSlug(slug);
      if (product.active) pushRecentlyViewed(catalogKey);
    }
  }, [product?.id, product?.slug, product?.active, catalogKey, slug, pushRecentlyViewed]);

  // The active gallery: variant-specific media when a variant resolves real
  // images, otherwise the shared product gallery. This is what makes clicking a
  // swatch actually switch the shown product instead of only relabelling it.
  const activeImages = useMemo(() => {
    if (selectedVariant?.images && selectedVariant.images.length > 0) {
      return selectedVariant.images;
    }
    return product?.images ?? [];
  }, [selectedVariant?.images, product?.images]);

  // V5 §38: fetch the authoritative card for the exact sellable being shown. When
  // a variant is selected the server prices that variant directly (no client-side
  // delta math); otherwise the product card is used. Dormant in demo mode (null).
  const { data: variantPriceCard } = useAuthoritativePriceCard(
    'variant',
    publicProductId ? selectedVariant?.id : undefined,
  );
  const { data: productPriceCard } = useAuthoritativePriceCard(
    'product',
    selectedVariant?.id ? undefined : publicProductId,
  );
  const priceCard = selectedVariant?.id ? variantPriceCard : productPriceCard;

  const availableStock = product
    ? selectedVariant
      ? selectedVariant.stock ?? 0
      : product.stock
    : 0;
  const selectedVariantStock =
    selectedVariant && typeof selectedVariant.stock === 'number'
      ? selectedVariant.stock
      : null;

  useEffect(() => {
    if (!product) return;
    const prev = liveSnapshotRef.current;
    if (
      prev &&
      prev.id === `${product.id}:${selectedVariant?.id ?? 'base'}` &&
      (prev.price !== (priceCard?.effectivePrice ?? product.price) || prev.stock !== availableStock)
    ) {
      setLiveUpdated(true);
      const timer = window.setTimeout(() => setLiveUpdated(false), 4500);
      liveSnapshotRef.current = {
        id: `${product.id}:${selectedVariant?.id ?? 'base'}`,
        price: priceCard?.effectivePrice ?? product.price,
        stock: availableStock,
      };
      return () => window.clearTimeout(timer);
    }
    liveSnapshotRef.current = {
      id: `${product.id}:${selectedVariant?.id ?? 'base'}`,
      price: priceCard?.effectivePrice ?? product.price,
      stock: availableStock,
    };
  }, [product?.id, product?.price, priceCard?.effectivePrice, selectedVariant?.id, availableStock]);

  useEffect(() => {
    if (product) {
      setQty((prev) => Math.min(prev, Math.max(1, availableStock)));
    }
  }, [product, availableStock]);

  // A tab left open across the campaign's end must stop advertising the
  // discount: re-render once at the deadline so the engine re-evaluates it.
  usePromotionExpiryTick(product?.pricing?.endsAt);

  // The bundle used to be fed by the related-products rail, which made the
  // "frequently bought together" heading a claim the data could not support.
  // It now reads genuine co-purchases; `basis` decides whether that heading (or
  // the neutral "complete your set" one) is truthful.
  const bundleBasis = coPurchaseQuery.data?.basis ?? 'category';
  const bundleProducts = useMemo(() => {
    return (coPurchaseQuery.data?.products ?? [])
      .filter((p) => p.active && p.stock > 0 && p.id !== product?.id)
      .slice(0, 3);
  }, [coPurchaseQuery.data, product?.id]);

  // Authoritative promotional prices for the "frequently bought together" set.
  // This is a batch of the very same single-source price cards the product grid
  // uses, keyed under the ['price-card'] prefix so a promotion change busts it with
  // every other price (pricingChanged). Without it the bundle rows and their
  // displayed total would show base prices while the card actually charges a
  // category/brand/global campaign — the storefront must never disagree with the
  // engine, and no discount is recomputed here (§38).
  const bundleIdsKey = bundleProducts.map((p) => p.id).join(',');
  const bundleCardsQuery = useQuery<Map<string, BackendPriceCard | null>>({
    queryKey: queryKeys.priceCardBundle(bundleIdsKey),
    // One batched read for the whole set instead of one request per bundle row:
    // same engine, same cards, a fraction of the rate-budget (§28).
    queryFn: async () => {
      const prices = await api.pricingApi.getPriceCards(
        bundleProducts.map((p) => `product:${p.id}`),
      );
      return new Map(bundleProducts.map((p) => [p.id, prices[`product:${p.id}`] ?? null]));
    },
    enabled: bundleProducts.length > 0,
    staleTime: 30_000,
    retry: 0,
  });
  const bundleCardMap = bundleCardsQuery.data;
  const bundleEffectivePrice = (rel: (typeof bundleProducts)[number]): number => {
    const resolved = resolveCatalogPricing(rel);
    return overlayAuthoritativePrice(
      {
        price: resolved.price,
        basePrice: resolved.pricing.basePrice,
        discountPercent: resolved.discountPercent,
        discountStatus: resolved.discountStatus,
      },
      bundleCardMap?.get(rel.id) ?? null,
    ).price;
  };

  useEffect(() => {
    setBundleCheckedIds(bundleProducts.map((p) => p.id));
  }, [bundleProducts]);

  // The bundle and the related rail draw from overlapping pools; showing the
  // same card twice on one page only weakens both surfaces.
  const relatedProducts = useMemo(() => {
    const bundleIds = new Set(bundleProducts.map((p) => p.id));
    return (relatedQuery.data ?? []).filter((p) => !bundleIds.has(p.id));
  }, [relatedQuery.data, bundleProducts]);

  const backInStockForm = useForm<BackInStockFormValues>({
    resolver: zodResolver(backInStockSchema),
    defaultValues: { email: user?.email ?? '', phone: user?.phone ?? '' },
  });

  const reviewForm = useForm<ReviewFormValues>({
    resolver: zodResolver(reviewFormSchema),
    defaultValues: { rating: 5, title: '', comment: '' },
  });

  const categories = categoriesQuery.data ?? [];
  const brands = brandsQuery.data ?? [];

  const category = product
    ? categories.find((c) => c.id === product.categoryId)
    : undefined;
  const brand = product
    ? brands.find((b) => b.id === product.brandId)
    : undefined;

  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brands) map[b.id] = b;
    return map;
  }, [brands]);

  const productName = product ? getLocalized(product.name, lang) : '';
  const selectedVariantLabel = selectedVariant
    ? getLocalized(selectedVariant.label, lang)
    : '';
  const displayName = selectedVariantLabel &&
    !productName.toLocaleLowerCase().includes(selectedVariantLabel.toLocaleLowerCase())
    ? `${productName} — ${selectedVariantLabel}`
    : productName;
  const displaySku = selectedVariant?.sku ?? `${product?.sku ?? ''}${selectedVariant?.skuSuffix ?? ''}`;
  const productDescription = product
    ? getLocalized(product.description, lang)
    : '';
  // Administrator-authored SEO overrides win over generated copy; every
  // fallback still derives from published product content.
  const seoTitle = product?.seo?.title
    ? getLocalized(product.seo.title, lang)
    : '';
  const seoDescription = product?.seo?.description
    ? getLocalized(product.seo.description, lang)
    : '';

  // Every selectable configuration resolves to real data: the base option is the
  // main product itself, the rest are the product's active variant rows. The list
  // always carries the base first so the original product can be re-selected and
  // is the default (BUG-022 §11).
  type VariantOption = {
    id: string;
    variantId?: string;
    label: string;
    colorHex: string | null;
    stock: number;
  };
  const variantOptions = useMemo<VariantOption[]>(() => {
    if (!product) return [];
    const opts: VariantOption[] = [{
      id: 'base',
      variantId: undefined,
      label: product.defaultVariant
        ? getLocalized(product.defaultVariant.label, lang)
        : productName,
      colorHex: product.defaultVariant?.colorHex ?? null,
      stock: product.stock,
    }];
    for (const v of product.variants ?? []) {
      opts.push({
        id: v.id,
        variantId: v.id,
        label: getLocalized(v.label, lang),
        colorHex: v.colorHex ?? null,
        stock: v.stock ?? 0,
      });
    }
    return opts;
  }, [product, productName, lang]);

  const selectedOption =
    variantOptions.find((o) => o.id === (selectedVariant?.id ?? 'base')) ?? variantOptions[0];

  const canonical = product
    ? resolveCanonicalUrl(`/product/${product.slug}`, lang)
    : null;
  // Structured data uses the same exact authoritative card as the offer UI;
  // it never reconstructs a variant price by adding a browser-side delta.
  const schemaPrice = priceCard?.effectivePrice;

  const variantPriceIdsKey = (product?.variants ?? [])
    .map((variant) => `variant:${variant.id}`)
    .sort()
    .join(',');
  const variantPriceCardsQuery = useQuery<Map<string, BackendPriceCard | null>>({
    queryKey: queryKeys.priceCardBundle(`pdp-variants:${variantPriceIdsKey}`),
    queryFn: async () => {
      const tokens = variantPriceIdsKey.split(',').filter(Boolean);
      const prices = await api.pricingApi.getPriceCards(tokens);
      return new Map(tokens.map((token) => [token, prices[token] ?? null]));
    },
    enabled: Boolean(product?.variants?.length),
    staleTime: 30_000,
    retry: 0,
  });
  const variantPriceCards = variantPriceCardsQuery.data;

  useEffect(() => {
    if (!product) {
      setContactContext({ type: 'generic' });
      return;
    }
    const skuText = displaySku;
    setContactContext({
      type: 'product',
      productName: displayName,
      sku: skuText,
      url: canonical ?? undefined,
    });
    return () => {
      setContactContext({ type: 'generic' });
    };
  }, [product, selectedVariant?.skuSuffix, displayName, displaySku, canonical, setContactContext]);

  const jsonLd = useMemo(() => {
    if (!product || !canonical || schemaPrice === undefined) return undefined;
    const deliverySettings = resolveDeliverySettings(settings);
    const yerevanMethod = resolveShippingMethodConfig('yerevan_courier', settings);
    const handlingMin = Math.max(
      0,
      Math.round(product.handlingDays ?? deliverySettings.handlingDaysInStock.min),
    );
    const handlingMax = Math.max(
      handlingMin,
      Math.round(
        product.handlingDays ??
          Math.max(
            deliverySettings.handlingDaysInStock.min,
            deliverySettings.handlingDaysInStock.max,
          ),
      ),
    );
    const schemaShipping = {
      handlingMinDays: handlingMin,
      handlingMaxDays: handlingMax,
      transitMinDays: Math.max(0, Math.round(yerevanMethod.transitDays?.min ?? 0)),
      transitMaxDays: Math.max(0, Math.round(yerevanMethod.transitDays?.max ?? 1)),
    };
    const schemaAvailability = !deliveryEstimate
      ? availableStock > 0
        ? 'InStock'
        : 'OutOfStock'
      : deliveryEstimate.mode === 'discontinued'
        ? 'Discontinued'
        : !deliveryEstimate.available
          ? 'OutOfStock'
          : deliveryEstimate.mode === 'on_order' ||
              deliveryEstimate.mode === 'out_of_stock'
            ? 'PreOrder'
            : 'InStock';
    const breadcrumbItems = [
      { name: t('common.breadcrumbHome'), url: buildCanonicalUrl('/', '', lang) },
      { name: t('nav.catalog'), url: buildCanonicalUrl('/catalog', '', lang) },
      ...(category
        ? [
            {
              name: getLocalized(category.name, lang),
              url: buildCanonicalUrl(`/category/${category.slug}`, '', lang),
            },
          ]
        : []),
      { name: productName, url: canonical },
    ];
    const allowOnOrder = settings?.delivery?.allowOnOrderPurchases ?? true;
    const variants = product.variants ?? [];
    const allVariantPricesResolved = variants.length > 0 && variants.every((variant) =>
      Boolean(variantPriceCards?.get(`variant:${variant.id}`)),
    );
    return [
      buildProductJsonLd({
        name: displayName,
        description: productDescription,
        images: activeImages,
        sku: displaySku,
        brandName: brand?.name,
        price: schemaPrice,
        priceCurrency: 'AMD',
        inStock: availableStock > 0,
        availability: schemaAvailability,
        shippingDetails: schemaShipping,
        url: canonical,
        ratingValue: product.ratingAvg,
        reviewCount: product.reviewCount,
      }),
      ...(allVariantPricesResolved
        ? [
            buildProductGroupJsonLd({
              name: productName,
              url: canonical,
              productGroupID: product.id,
              description: productDescription,
              images: product.images,
              brandName: brand?.name,
              variants: variants.map((variant) => {
                const stock = variant.stock ?? 0;
                const card = variantPriceCards?.get(`variant:${variant.id}`);
                return {
                  name: `${productName} — ${getLocalized(variant.label, lang)}`,
                  sku: variant.sku ?? `${product.sku}${variant.skuSuffix ?? ''}`,
                  url: `${canonical}?variant=${encodeURIComponent(variant.id)}`,
                  price: card?.effectivePrice ?? 0,
                  priceCurrency: 'AMD',
                  inStock: stock > 0,
                  availability:
                    stock > 0
                      ? 'InStock'
                      : allowOnOrder
                        ? 'PreOrder'
                        : 'OutOfStock',
                  image: variant.images?.[0] ?? product.images[0],
                };
              }),
            }),
          ]
        : []),
      buildBreadcrumbJsonLd(breadcrumbItems),
    ];
  }, [
    product,
    canonical,
    schemaPrice,
    productName,
    displayName,
    productDescription,
    brand,
    category,
    lang,
    t,
    deliveryEstimate,
    settings,
    selectedVariant,
    availableStock,
    activeImages,
    displaySku,
    variantPriceCards,
  ]);

  usePageSeo({
    title: seoTitle || displayName || t('pages.productTitle'),
    description:
      seoDescription || productDescription || t('catalog.seoDescription'),
    canonical,
    ogType: product ? 'product' : 'website',
    ogImage: activeImages[0],
    productPriceAmount: schemaPrice,
    productPriceCurrency: 'AMD',
    robots:
      searchParams.get('preview') === '1' || productQuery.isError &&
      productQuery.error instanceof ApiError &&
      productQuery.error.status === 404
        ? 'noindex,nofollow'
        : 'index,follow',
    jsonLd,
  });

  if (productQuery.isError) {
    if (
      productQuery.error instanceof ApiError &&
      productQuery.error.status === 404
    ) {
      if (loadedSnapshotSlug === slug) {
        return (
          <div
            data-testid="product-unavailable-live"
            className="mx-auto max-w-xl rounded-hero border border-status-warning/35 bg-surface p-8 text-center shadow-2"
          >
            <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-status-warning/15 text-lumex-warning-text">
              <AlertTriangle className="size-6" aria-hidden="true" />
            </div>
            <h1 className="font-heading text-h3 font-bold text-ink">
              {t('productExtra.unavailableLiveTitle')}
            </h1>
            <p className="mt-2 text-body text-ink-muted">
              {t('productExtra.unavailableLiveDesc')}
            </p>
            <div className="mt-6">
              <Button
                nativeButton={false}
                render={<Link to="/catalog" />}
              >
                {t('productExtra.backToCatalog')}
              </Button>
            </div>
          </div>
        );
      }
      return <NotFoundPage />;
    }
    return <ErrorState error={productQuery.error} onRetry={() => void productQuery.refetch()} />;
  }

  if (productQuery.isLoading || !product) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-4 w-2/3 max-w-72" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-8">
          <Skeleton className="aspect-square w-full rounded-card max-lg:max-h-[60dvh]" />
          <div className="space-y-5 rounded-card border border-border-subtle bg-surface p-4 sm:p-6">
            <Skeleton className="h-6 w-28 rounded-full" />
            <Skeleton className="h-12 w-3/4" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-10 w-44" />
            <Skeleton className="h-12 w-full rounded-control" />
            <Skeleton className="h-32 w-full rounded-card" />
          </div>
        </div>
      </div>
    );
  }

  const maxStock = Math.max(1, availableStock);
  // Backorders: an on-order item stays buyable while the store allows it, even
  // with zero stock on hand. Variant stock is narrower than product stock, so a
  // variant that is on hand is always sellable and a short variant follows the
  // same store-wide backorder rule the order API applies.
  const requestedQty = Math.max(1, qty);
  const allowOnOrder = settings?.delivery?.allowOnOrderPurchases ?? true;
  const discontinued =
    product.availabilityType === 'discontinued' ||
    deliveryEstimate?.mode === 'discontinued';
  const purchasable = !product.active || discontinued
    ? false
    : selectedVariantStock !== null
      ? selectedVariantStock >= requestedQty || allowOnOrder
      : deliveryEstimate
        ? deliveryEstimate.available
        : availableStock > 0;
  const isOutOfStock = !purchasable;
  const needsBackInStock = availableStock <= 0;
  const resolvedPricing = resolveCatalogPricing(product, Date.now(), wholesaleTier);
  const wholesaleApplied = resolvedPricing.wholesaleApplied;
  const wholesaleLabel =
    wholesaleApplied?.group === 'vip'
      ? t('product.vipPriceLabel')
      : wholesaleApplied
        ? t('product.wholesalePriceLabel')
        : '';
  const delta = selectedVariant?.priceDelta ?? 0;
  // V5 §38: overlay the authoritative server card when backend mode is live. In
  // demo mode `priceCard` is null and every figure below is byte-for-byte the
  // previous `resolvedPricing` + delta behavior. When a variant is selected the
  // server already prices that variant, so no client-side delta is re-applied.
  const display = overlayAuthoritativePrice(
    {
      price: resolvedPricing.price + delta,
      basePrice: resolvedPricing.pricing.basePrice + delta,
      discountPercent: resolvedPricing.discountPercent,
      discountStatus: resolvedPricing.discountStatus,
    },
    priceCard,
  );
  const unitPrice = Math.max(10, display.price);
  // Run D: quantity-ladder hint shown only to wholesale/vip-tagged viewers.
  const volumeLadder = (settings?.volumeTiers ?? [])
    .filter(
      (v) =>
        v &&
        Number.isInteger(v.minQty) &&
        v.minQty >= 2 &&
        Number.isInteger(v.percent) &&
        v.percent >= 1 &&
        v.percent <= 100,
    )
    .sort((a, b) => a.minQty - b.minQty);
  const originalUnitPrice =
    display.discountStatus === 'active'
      ? Math.max(10, display.basePrice)
      : undefined;
  const hasActiveDiscount =
    originalUnitPrice !== undefined && originalUnitPrice > unitPrice;
  const discountPercent = hasActiveDiscount ? display.discountPercent : 0;
  const wishlisted = isWishlisted(catalogKey);
  const compared = compareIds.includes(catalogKey);
  const reviews = reviewsQuery.data ?? [];
  const reviewCount = product.reviewCount ?? reviews.length;
  const ratingAvg = product.ratingAvg ?? 0;

  const handleAddToCart = () => {
    if (!purchasable) return;
    addToCart(product.id, qty, {
      variantId: selectedVariant?.id,
      expectedPrice: unitPrice,
    });
    setJustAdded(true);
    if (justAddedTimerRef.current !== null) {
      window.clearTimeout(justAddedTimerRef.current);
    }
    justAddedTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
    }, 1500);
    toast.success(t('toast.addedToCart'), {
      action: {
        label: t('toast.open'),
        onClick: () => useUiStore.getState().setCartOpen(true),
      },
    });
  };

  const handleToggleWishlist = () => {
    if (wishlistPending) return;
    setWishlistPending(true);
    void toggleWishlist(catalogKey)
      .then((added) => {
        toast.success(added ? t('wishlist.addedToast') : t('wishlist.removedToast'));
      })
      .catch(() => toast.error(t('common.errorDescription')))
      .finally(() => setWishlistPending(false));
  };

  const handleToggleCompare = () => {
    const res = toggleCompare(catalogKey);
    if (res.limitReached) {
      toast.error(t('compare.limitReached'));
      return;
    }
    if (res.added) {
      toast.success(t('compare.title'), {
        action: {
          label: t('toast.open'),
          onClick: () => {
            navigate('/compare');
          },
        },
      });
    }
  };

  const handleShare = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(window.location.href);
        toast.success(t('productExtra.shareCopied'));
      }
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleAddBundle = () => {
    let added = 0;
    if (!isOutOfStock) {
      addToCart(product.id, 1, {
        variantId: selectedVariant?.id,
        expectedPrice: unitPrice,
      });
      added += 1;
    }
    for (const rel of bundleProducts) {
      if (bundleCheckedIds.includes(rel.id)) {
        addToCart(rel.id, 1, { expectedPrice: bundleEffectivePrice(rel) });
        added += 1;
      }
    }
    if (added > 0) {
      toast.success(t('toast.addedToCart'), {
        action: {
          label: t('toast.open'),
          onClick: () => useUiStore.getState().setCartOpen(true),
        },
      });
    }
  };

  const handleBackInStockSubmit = async (values: BackInStockFormValues) => {
    try {
      await api.subscribeBackInStock({
        productId: product.id,
        email: values.email,
        phone: values.phone || undefined,
      });
      setBackInStockSubmitted(true);
      setPushPermission(getWebPushPermission());
      toast.success(t('productExtra.notifyMeSuccess'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleEnableWebPush = async () => {
    const res = await requestWebPushPermission();
    setPushPermission(res);
  };

  const handleReviewSubmit = async (values: ReviewFormValues) => {
    try {
      await createReviewMutation.mutateAsync({
        productId: product.id,
        rating: values.rating as 1 | 2 | 3 | 4 | 5,
        title: values.title || undefined,
        comment: values.comment,
      });
      reviewForm.reset({ rating: 5, title: '', comment: '' });
      toast.success(t('productExtra.reviewSubmitted'));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REVIEW_EXISTS') {
        toast.error(t('productExtra.reviewAlreadyLeft'));
        return;
      }
      toast.error(t('common.errorDescription'));
    }
  };

  const breadcrumbItems = [
    { label: t('common.breadcrumbHome'), to: '/' },
    { label: t('nav.catalog'), to: '/catalog' },
    ...(category
      ? [
          {
            label: getLocalized(category.name, lang),
            to: `/category/${category.slug}`,
          },
        ]
      : []),
    { label: productName },
  ];

  const bundleTotal =
    (isOutOfStock ? 0 : unitPrice) +
    bundleProducts
      .filter((p) => bundleCheckedIds.includes(p.id))
      .reduce((sum, p) => sum + bundleEffectivePrice(p), 0);

  return (
    <div className={cn('space-y-8 md:space-y-10 lg:space-y-12', !isOutOfStock && 'pb-20 lg:pb-0')}>
      <div>
        <Breadcrumbs items={breadcrumbItems} className="mb-4" />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-8">
          <div className="min-w-0 lg:sticky lg:top-[calc(var(--lumex-header-offset,96px)+0.5rem)] lg:self-start">
            <ProductGallery
              key={`${product.id}:${selectedVariant?.id ?? 'base'}`}
              images={activeImages}
              productName={productName}
            />
          </div>

          <div className="min-w-0">
            {/* Product information and purchase actions share one editorial column. */}
            <div className="space-y-5 py-2 lg:pl-3 xl:pl-5">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {brand ? (
                    <Link
                      to={`/brand/${brand.slug}`}
                      className="text-caption font-semibold text-ink-secondary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                    >
                      {brand.name}
                    </Link>
                  ) : (
                    <span />
                  )}

                  <p className="break-all font-mono text-caption text-ink-muted">
                    {t('product.sku')}: {displaySku}
                  </p>
                </div>

                <h1 className="break-words font-heading text-h1 font-bold text-ink">
                  {displayName}
                </h1>

                {reviewCount > 0 && (
                  <Link
                    to="#product-reviews"
                    onClick={() => {
                      setReviewsOpen(true);
                      reviewsRef.current?.scrollIntoView({
                        behavior: prefersReduced ? 'auto' : 'smooth',
                        block: 'start',
                      });
                    }}
                    className="inline-flex min-h-11 flex-wrap items-center gap-2 rounded-control text-caption text-ink-muted tabular-nums hover:text-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                  >
                    <Star className="size-4 fill-status-warning text-status-warning" aria-hidden="true" />
                    <span className="font-semibold text-ink">{ratingAvg.toFixed(1)}</span>
                    <span className="underline underline-offset-4">{t('productExtra.reviewsCount', { count: reviewCount })}</span>
                  </Link>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <StockBadge stock={availableStock} threshold={product.lowStockThreshold} />
                  {availableStock > 0 && availableStock <= (product.lowStockThreshold ?? settings?.defaultLowStockThreshold ?? 3) && (
                    <p className="text-caption font-semibold text-lumex-warning-text">{t('productExtra.onlyLeftNotice', { count: availableStock })}</p>
                  )}
                </div>
              </div>

              <div
                className={cn(
                  'space-y-2 border-t border-border-subtle pt-4 transition-colors duration-(--motion-hover) motion-reduce:transition-none',
                  liveUpdated && 'rounded-control bg-lime-50/60 px-3 -mx-3 ring-1 ring-lime-600/40',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <PriceBlock
                    price={unitPrice}
                    originalPrice={hasActiveDiscount ? originalUnitPrice : undefined}
                    discountPercent={discountPercent}
                    size="detail"
                  />
                  {wholesaleApplied && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-lime-50 px-2.5 py-1 text-micro font-semibold text-lime-700">
                      {wholesaleLabel}
                    </span>
                  )}
                  <PresenceFade
                    show={liveUpdated}
                    itemKey="product-live-updated"
                    className="inline-flex"
                  >
                    <StatusPill
                      tone="lime"
                      dot
                      data-testid="live-updated-badge"
                      className="text-micro"
                    >
                      {t('realtimeUi.updatedJustNow')}
                    </StatusPill>
                  </PresenceFade>
                </div>
                {wholesaleApplied && (
                  <p className="text-caption text-lime-700">
                    {t('product.wholesalePriceNote')}
                  </p>
                )}
                {wholesaleTier?.group && volumeLadder.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <p className="text-caption font-semibold text-ink-muted">
                      {t('product.volumeTierHint')}
                    </p>
                    <ul
                      data-testid="product-volume-tiers"
                      className="space-y-0.5 text-caption text-ink-muted"
                    >
                      {volumeLadder.map((v) => (
                        <li key={`${v.minQty}-${v.percent}`}>
                          {t('product.volumeTierRow', {
                            qty: v.minQty,
                            percent: v.percent,
                          })}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {hasActiveDiscount && resolvedPricing.pricing.endsAt && (
                  <p className="text-caption text-ink-muted">
                    {t('product.discountUntil', {
                      date: formatShortDate(resolvedPricing.pricing.endsAt, lang),
                    })}
                  </p>
                )}
              </div>

              {/* Product Variants Selector — every option resolves to real product
                  data (gallery, engine price, stock, SKU). The main product is
                  always the first, default option so the original can be restored,
                  and each alternate switches the shown product (BUG-022). */}
              {product.variants && product.variants.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small">
                    <span className="font-medium text-ink-muted">
                      {t('productExtra.variantLabel')}
                    </span>
                    {selectedOption && (
                      <span className="font-semibold text-ink">{selectedOption.label}</span>
                    )}
                  </div>
                  <div
                    className="flex flex-wrap gap-2"
                    role="group"
                    aria-label={t('productExtra.variantLabel')}
                  >
                    {variantOptions.map((option) => {
                      const active = option.id === (selectedVariant?.id ?? 'base');
                      const unavailable = option.stock <= 0;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => selectVariant(option.variantId)}
                          aria-pressed={active}
                          title={`${option.label}${unavailable ? ` — ${t('product.outOfStock')}` : ''}`}
                          className={cn(
                            'inline-flex min-h-11 max-w-full items-center gap-2 break-words rounded-control border px-3 py-2 text-left text-small font-medium transition-[color,background-color,border-color,box-shadow,transform] duration-(--motion-button) active:scale-[0.97] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
                            active
                              ? 'border-lime-500 bg-surface text-ink shadow-1 ring-2 ring-lime-500/70'
                              : 'border-border-strong bg-surface text-ink hover:border-lime-500 hover:bg-surface-soft',
                            unavailable && 'opacity-60',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'relative size-5 shrink-0 overflow-hidden rounded-full border',
                              option.colorHex
                                ? 'border-black/15 shadow-1'
                                : 'border-border-strong bg-surface-muted',
                              unavailable && 'after:absolute after:inset-0 after:bg-[linear-gradient(to_top_right,transparent_46%,var(--ink-muted)_46%,var(--ink-muted)_54%,transparent_54%)]',
                            )}
                            style={option.colorHex ? { backgroundColor: option.colorHex } : undefined}
                          />
                          <span>{option.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quantity + Primary Actions OR Back-in-Stock Notify */}
              {needsBackInStock ? (
                <div className="space-y-3 rounded-card bg-surface-muted p-4">
                  <div className="flex items-start gap-3">
                    <Bell className="mt-1 size-4 shrink-0 text-lime-700" />
                    <div className="space-y-1">
                      <p className="text-small font-semibold text-ink">
                        {t('productExtra.notifyMeTitle')}
                      </p>
                      <p className="text-caption text-ink-muted">
                        {t('productExtra.notifyMeDesc')}
                      </p>
                    </div>
                  </div>
                  {backInStockSubmitted ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 rounded-control border border-lime-200 bg-lime-50 px-3 py-2 text-caption font-medium text-lime-700">
                        <CheckCircle2 className="size-4 shrink-0" />
                        <span>{t('productExtra.notifyMeSuccess')}</span>
                      </div>
                      <div
                        data-testid="web-push-optin-card"
                        className="space-y-2 rounded-control border border-border-subtle bg-surface p-3"
                      >
                        <p className="text-caption font-semibold text-ink">
                          {t('comm.push.promptTitle')}
                        </p>
                        {pushPermission === 'granted' ? (
                          <p className="text-caption font-medium text-lime-700">
                            {t('comm.push.enabledBadge')}
                          </p>
                        ) : pushPermission === 'denied' ? (
                          <p className="text-caption text-ink-muted">
                            {t('comm.push.deniedNotice')}
                          </p>
                        ) : pushPermission === 'unsupported' ? (
                          <p className="text-caption text-ink-muted">
                            {t('comm.push.unsupportedNotice')}
                          </p>
                        ) : (
                          <>
                            <p className="text-caption text-ink-muted">
                              {t('comm.push.promptDesc')}
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              data-testid="web-push-enable-btn"
                              onClick={() => void handleEnableWebPush()}
                            >
                              <Bell className="size-4" aria-hidden="true" />
                              <span>{t('comm.push.enableBtn')}</span>
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <form
                      onSubmit={backInStockForm.handleSubmit(handleBackInStockSubmit)}
                      className="flex flex-wrap gap-2"
                      noValidate
                    >
                      <div className="min-w-0 flex-1 basis-44 space-y-1">
                        <Input
                          type="email"
                          className="md:text-base"
                          placeholder={t('trust.newsletterPlaceholder')}
                          aria-label={t('auth.emailLabel')}
                          {...backInStockForm.register('email')}
                        />
                        {backInStockForm.formState.errors.email?.message && (
                          <p className="text-caption text-status-danger">
                            {t(backInStockForm.formState.errors.email.message)}
                          </p>
                        )}
                      </div>
                      <Button
                        type="submit"
                        loading={backInStockForm.formState.isSubmitting}
                      >
                        {t('productExtra.notifyMeSubmit')}
                      </Button>
                    </form>
                  )}
                  {purchasable && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full"
                      data-testid="order-anyway-btn"
                      onClick={handleAddToCart}
                    >
                      <Store className="size-4" aria-hidden="true" />
                      <span>
                        {t('delivery.product.orderAnyway', {
                          range: deliveryRangeLabel,
                        })}
                      </span>
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <QuantityStepper
                      value={qty}
                      min={1}
                      max={maxStock}
                      onChange={setQty}
                      className="h-12 gap-0 rounded-control p-0 [&_button]:size-11 [&_button]:rounded-control"
                      valueTestId="product-qty-value"
                      decreaseLabel={t('product.decreaseQty')}
                      increaseLabel={t('product.increaseQty')}
                      groupLabel={t('product.qty')}
                    />

                    <Button
                      type="button"
                      size="lg"
                      data-testid="product-add-to-cart"
                      onClick={handleAddToCart}
                      disabled={isOutOfStock}
                      className="min-h-12 h-auto min-w-[160px] flex-1 whitespace-normal px-4 py-3 active:scale-[0.98] motion-reduce:transform-none [&_svg]:size-5"
                    >
                      <StateFeedbackSwap
                        state={justAdded ? 'success' : 'idle'}
                        stateKey={justAdded ? 'added' : isOutOfStock ? 'oos' : 'add'}
                      >
                        {justAdded ? (
                          <Check className="size-5" aria-hidden="true" />
                        ) : (
                          <ShoppingCart className="size-5" aria-hidden="true" />
                        )}
                        <span>
                          {justAdded
                            ? t('toast.addedToCart')
                            : isOutOfStock
                              ? t('product.outOfStock')
                              : t('product.addToCart')}
                        </span>
                      </StateFeedbackSwap>
                    </Button>
                  </div>
                </div>
              )}

              {/* Secondary Actions */}
              <div className="grid grid-cols-2 gap-2 [&_button]:h-auto [&_button]:min-h-11 [&_button]:min-w-0 [&_button]:whitespace-normal [&_button]:px-2 [&_button]:py-2 [&_button]:text-caption">
                {!isOutOfStock && (
                  <Button
                    ref={quickOrderTriggerRef}
                    type="button"
                    variant="secondary"
                    onClick={() => setQuickOrderOpen(true)}
                  >
                    <Zap className="size-4 text-lime-700" aria-hidden="true" />
                    <span>{t('product.quickOrder')}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant={wishlisted ? 'secondary' : 'ghost'}
                  onClick={handleToggleWishlist}
                  loading={wishlistPending}
                  aria-pressed={wishlisted}
                >
                  <Heart
                    className={cn(
                      'size-4',
                      wishlisted && 'fill-lime-400 text-ink'
                    )}
                    aria-hidden="true"
                  />
                  <span>
                    {wishlisted ? t('wishlist.remove') : t('wishlist.add')}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant={compared ? 'secondary' : 'ghost'}
                  onClick={handleToggleCompare}
                  aria-pressed={compared}
                >
                  <GitCompareArrows className="size-4" aria-hidden="true" />
                  <span>{compared ? t('compare.remove') : t('product.compare')}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void handleShare()}
                >
                  <Share2 className="size-4" aria-hidden="true" />
                  <span>{t('productExtra.share')}</span>
                </Button>
              </div>

              {/* Ask about this product via messengers */}
              <div className="border-t border-border-subtle pt-4">
                <MessengerLinks
                  context={{
                    type: 'product',
                    productName: displayName,
                    sku: displaySku,
                    url: canonical ?? undefined,
                  }}
                  title={t('comm.messengers.askProductTitle')}
                  showCallUs={false}
                  variant="compact"
                />
              </div>

              {/* Key Specs Ledger */}
              {activeSpecs.length > 0 && (
                <div className="space-y-3 border-t border-border-subtle pt-5">
                  <p className="text-overline uppercase text-ink-muted">
                    {t('product.keySpecs')}
                  </p>
                  <dl className="divide-y divide-border-subtle text-small">
                    {activeSpecs.slice(0, 3).map((spec, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-2 items-start gap-4 py-2.5"
                      >
                        <dt className="min-w-0 break-words text-ink-muted">
                          {getLocalized(spec.key, lang)}
                        </dt>
                        <dd className="break-words text-right font-semibold text-ink tabular-nums">
                          {getLocalized(spec.value, lang)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

            </div>
          </div>
        </div>
      </div>

      {/* Frequently Bought Together Bundle */}
      {bundleProducts.length > 0 && (
        <section className="space-y-4 rounded-card border border-border-subtle bg-surface p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-heading text-h4 font-bold text-ink">
                {bundleBasis === 'orders'
                  ? t('productExtra.frequentlyBought')
                  : t('productExtra.completeYourSet')}
              </h2>
              <p className="mt-1 text-caption text-ink-muted">
                {bundleBasis === 'orders'
                  ? t('productExtra.frequentlyBoughtNote')
                  : t('productExtra.completeYourSetNote')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Money amount={bundleTotal} className="text-price-lg text-ink" />
              <Button
                type="button"
                size="sm"
                onClick={handleAddBundle}
                disabled={isOutOfStock && bundleCheckedIds.length === 0}
              >
                <ShoppingCart className="size-4" />
                <span>{t('productExtra.addSelectedToCart')}</span>
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {bundleProducts.map((rel) => {
              const checked = bundleCheckedIds.includes(rel.id);
              const relPrice = bundleEffectivePrice(rel);
              const relName = getLocalized(rel.name, lang);
              return (
                <label
                  key={rel.id}
                  htmlFor={`bundle-${rel.id}`}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-control border p-3 transition-colors duration-(--motion-button) motion-reduce:transition-none',
                    checked
                      ? 'border-lime-300 bg-lime-50/50'
                      : 'border-border-subtle bg-surface-muted/60',
                  )}
                >
                  <Checkbox
                    id={`bundle-${rel.id}`}
                    checked={checked}
                    onCheckedChange={(v) =>
                      setBundleCheckedIds((prev) =>
                        v ? [...prev, rel.id] : prev.filter((id) => id !== rel.id),
                      )
                    }
                  />
                  <div className="size-12 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                    <LumexImage
                      src={rel.images[0] ?? ''}
                      alt={relName}
                      fit="contain"
                      sizes="48px"
                      className="size-full"
                      imgClassName="p-0 sm:p-0"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p title={relName} className="line-clamp-2 text-caption font-medium text-ink">
                      {relName}
                    </p>
                    <Money
                      amount={relPrice}
                      className="text-caption font-semibold text-ink"
                    />
                  </div>
                </label>
              );
            })}
          </div>
        </section>
      )}

      {/* Product Details Tabs */}
      <section className="rounded-card border border-border-subtle bg-surface px-4 sm:px-6">
        <div className="w-full min-w-0 divide-y divide-border-subtle">

          <div>
            <button
              type="button"
              aria-expanded={descOpen}
              aria-controls="pdp-tab-description"
              onClick={() => setDescOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 py-5 text-left font-heading text-h4 font-semibold text-ink transition-colors duration-(--motion-button) hover:text-ink motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
            >
              <span>{t('product.tabs.description')}</span>
              <ChevronDown
                className={cn(
                  'size-5 shrink-0 text-ink-muted transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none',
                  descOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>
            <CollapseRegion open={descOpen} id="pdp-tab-description" initial={false}>
              <p className="max-w-3xl whitespace-pre-line break-words pb-6 text-body leading-relaxed text-ink">
                {productDescription}
              </p>
            </CollapseRegion>
          </div>

          {activeSpecs.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={specsOpen}
              aria-controls="pdp-tab-specs"
              onClick={() => setSpecsOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 py-5 text-left font-heading text-h4 font-semibold text-ink transition-colors duration-(--motion-button) hover:text-ink motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
            >
              <span>{t('product.tabs.specs')}</span>
              <ChevronDown
                className={cn(
                  'size-5 shrink-0 text-ink-muted transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none',
                  specsOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>
            <CollapseRegion open={specsOpen} id="pdp-tab-specs">
              <div className="mb-6 overflow-hidden rounded-control border border-border-subtle">
                {/* Mobile stacked key/value specs */}
                <dl className="divide-y divide-border-subtle sm:hidden">
                  {activeSpecs.map((spec, idx) => (
                    <div
                      key={idx}
                      className={cn(
                        'flex flex-col gap-1 px-4 py-3 text-small',
                        idx % 2 === 1 ? 'bg-surface-muted/65' : 'bg-surface',
                      )}
                    >
                      <dt className="text-caption font-medium text-ink-muted">
                        {getLocalized(spec.key, lang)}
                      </dt>
                      <dd className="break-words font-semibold text-ink tabular-nums">
                        {getLocalized(spec.value, lang)}
                      </dd>
                    </div>
                  ))}
                </dl>

                {/* Tablet / Desktop table */}
                <table className="hidden w-full table-fixed border-collapse text-small sm:table [&_td]:break-words [&_th]:break-words">
                  <tbody>
                    {activeSpecs.map((spec, idx) => (
                      <tr
                        key={idx}
                        className={cn(
                          'border-b border-border-subtle last:border-b-0',
                          idx % 2 === 1 ? 'bg-surface-muted/65' : 'bg-surface',
                        )}
                      >
                        <th
                          scope="row"
                          className="w-1/2 px-4 py-3 text-left font-medium text-ink-muted"
                        >
                          {getLocalized(spec.key, lang)}
                        </th>
                        <td className="w-1/2 px-4 py-3 font-semibold text-ink tabular-nums">
                          {getLocalized(spec.value, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapseRegion>
          </div>
          )}

          <div>
            <button
              type="button"
              aria-expanded={shippingOpen}
              aria-controls="pdp-tab-shipping"
              onClick={() => setShippingOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 py-5 text-left font-heading text-h4 font-semibold text-ink transition-colors duration-(--motion-button) hover:text-ink motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
            >
              <span>{t('product.tabs.delivery')}</span>
              <ChevronDown
                className={cn(
                  'size-5 shrink-0 text-ink-muted transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none',
                  shippingOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>
            <CollapseRegion open={shippingOpen} id="pdp-tab-shipping">
              <div className="space-y-3 pb-6 text-body text-ink">
                <p className="max-w-3xl">{t('product.tabs.deliveryText')}</p>
                <p className="max-w-3xl text-ink-muted">
                  {t('product.tabs.returnsText')}
                </p>
              </div>
            </CollapseRegion>
          </div>

          <div id="product-reviews" ref={reviewsRef} className="scroll-mt-[calc(var(--lumex-header-offset,96px)+1rem)]">
            <button
              type="button"
              aria-expanded={reviewsOpen}
              aria-controls="pdp-tab-reviews"
              onClick={() => setReviewsOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 py-5 text-left font-heading text-h4 font-semibold text-ink transition-colors duration-(--motion-button) hover:text-ink motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
            >
              <span>{t('product.tabs.reviews')} ({reviewCount})</span>
              <ChevronDown
                className={cn(
                  'size-5 shrink-0 text-ink-muted transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none',
                  reviewsOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>
            <CollapseRegion open={reviewsOpen} id="pdp-tab-reviews" keepMounted>
            <div className="space-y-6 pb-6">
            {reviewsQuery.isError ? (
              <ErrorState onRetry={() => void reviewsQuery.refetch()} />
            ) : reviewsQuery.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full rounded-card" />
                <Skeleton className="h-20 w-full rounded-card" />
              </div>
            ) : reviews.length === 0 ? (
              <EmptyState
                title={t('product.tabs.noReviewsTitle')}
                description={t('product.tabs.noReviewsDesc')}
              />
            ) : (
              <div className="space-y-4">
                {reviews.map((rev) => (
                  <article
                    key={rev.id}
                    className="space-y-3 border-b border-border-subtle py-5 last:border-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-heading text-small font-bold text-ink">
                          {rev.userName}
                        </span>
                        {rev.verifiedPurchase && (
                          <Badge variant="default">
                            <ShieldCheck className="mr-1 size-3" />
                            {t('productExtra.verifiedBuyer')}
                          </Badge>
                        )}
                      </div>
                      <span className="text-caption text-ink-muted tabular-nums">
                        {formatShortDate(rev.createdAt, lang)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1" role="img" aria-label={`${rev.rating}/5`}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={cn(
                            'size-3.5',
                            star <= rev.rating
                              ? 'fill-status-warning text-status-warning'
                              : 'text-border-strong',
                          )}
                        />
                      ))}
                    </div>
                    {rev.title && (
                      <p className="text-small font-semibold text-ink">
                        {rev.title}
                      </p>
                    )}
                    <p className="whitespace-pre-line break-words text-small leading-relaxed text-ink-muted">
                      {rev.comment}
                    </p>
                  </article>
                ))}
              </div>
            )}

            {/* Write review section */}
            <div className="border-t border-border-subtle pt-6">
              {user ? (
                <form
                  onSubmit={reviewForm.handleSubmit(handleReviewSubmit)}
                  className="max-w-xl space-y-4"
                  noValidate
                >
                  <h3 className="font-heading text-h4 font-bold text-ink">
                    {t('productExtra.writeReview')}
                  </h3>
                  <div className="space-y-2">
                    <span className="text-caption font-medium text-ink-muted">
                      {t('productExtra.ratingLabel')}
                    </span>
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('productExtra.ratingLabel')}>
                      {[1, 2, 3, 4, 5].map((star) => {
                        const selected = reviewForm.watch('rating') >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            onClick={() => reviewForm.setValue('rating', star)}
                            aria-label={`${t('productExtra.ratingLabel')}: ${star}/5`}
                            aria-pressed={reviewForm.watch('rating') === star}
                            className="inline-flex size-11 items-center justify-center rounded-control transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                          >
                            <Star
                              className={cn(
                                'size-5 transition-colors duration-(--motion-button) motion-reduce:transition-none',
                                selected
                                  ? 'fill-status-warning text-status-warning'
                                  : 'text-border-strong hover:text-status-warning',
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <FieldWrapper
                    htmlFor="review-title"
                    label={t('productExtra.reviewTitlePlaceholder')}
                  >
                    <Input
                      id="review-title"
                      className="md:text-base"
                      placeholder={t('productExtra.reviewTitlePlaceholder')}
                      {...reviewForm.register('title')}
                    />
                  </FieldWrapper>
                  <FieldWrapper
                    htmlFor="review-comment"
                    label={t('product.tabs.reviews')}
                    error={
                      reviewForm.formState.errors.comment?.message
                        ? t(reviewForm.formState.errors.comment.message)
                        : undefined
                    }
                  >
                    <Textarea
                      id="review-comment"
                      className="md:text-base"
                      rows={3}
                      placeholder={t('productExtra.reviewCommentPlaceholder')}
                      aria-invalid={Boolean(reviewForm.formState.errors.comment)}
                      {...reviewForm.register('comment')}
                    />
                  </FieldWrapper>
                  <Button
                    type="submit"
                    loading={createReviewMutation.isPending}
                  >
                    {t('productExtra.writeReview')}
                  </Button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-border-subtle bg-surface-muted p-4">
                  <p className="text-small text-ink-muted">
                    {t('productExtra.reviewLoginRequired')}
                  </p>
                  <Button nativeButton={false} render={<Link to="/login" />} variant="secondary" size="sm" className="min-h-11">
                    {t('nav.login')}
                  </Button>
                </div>
              )}
            </div>
            </div>
            </CollapseRegion>
          </div>
        </div>
      </section>

      {/* Related pieces */}
      {(relatedQuery.isLoading || relatedQuery.isError || relatedProducts.length > 0) && (
        <section className="space-y-5 border-t border-border-subtle pt-8 md:pt-10">
          <EditorialHeader size="compact" title={t('product.related')} />
          {relatedQuery.isError ? (
            <ErrorState onRetry={() => void relatedQuery.refetch()} />
          ) : (
            <ProductGrid
              products={relatedProducts}
              loading={relatedQuery.isLoading}
              skeletonCount={4}
              cols={4}
              mobileScrollSnap
              brandsById={brandsById}
            />
          )}
        </section>
      )}

      <RecentlyViewedStrip excludeProductId={catalogKey} excludeProductIds={relatedProducts.map((item) => catalogKeyFor(item))} />

      <QuickOrderModal
        product={product}
        variantId={selectedVariant?.id}
        unitPriceOverride={unitPrice}
        imageOverride={activeImages[0]}
        isOpen={quickOrderOpen}
        onClose={() => setQuickOrderOpen(false)}
        finalFocus={quickOrderTriggerRef}
      />

      {/* Sticky mobile bottom Add-to-Cart bar (stacks above MobileBottomNav on < md, sits at bottom on md) */}
      <AnimatePresence>
        {!isOutOfStock && !keyboardOpen && (
          <motion.div
            key="sticky-purchase-bar"
            data-fixed-layer="purchase"
            style={{ bottom: 'var(--lumex-nav-clearance, 0px)' }}
            initial={prefersReduced ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 20 }}
            transition={{
              duration: prefersReduced ? 0 : MOTION_DURATION.standard,
              ease: LUMEX_EASE,
            }}
            className="fixed inset-x-0 z-30 flex items-center justify-between gap-3 border-t border-border-subtle bg-surface/95 px-4 py-2 shadow-2 backdrop-blur-md md:safe-bottom-bar lg:hidden [@media(max-height:460px)]:hidden"
          >
            <div className="shrink-0">
              <Money amount={unitPrice} className="text-price font-extrabold text-ink" />
              {hasActiveDiscount && originalUnitPrice !== undefined && (
                <Money
                  amount={originalUnitPrice}
                  className="block text-caption text-ink-muted line-through"
                />
              )}
            </div>
            <div className="flex min-w-0 items-center gap-2">
              {/* Below 360px the bar cannot fit price, stepper and CTA at once;
                  the buy box keeps its own quantity control. */}
              <div className="hidden sm:block">
                <QuantityStepper
                  size="sm"
                  value={qty}
                  min={1}
                  max={maxStock}
                  onChange={setQty}
                  decreaseLabel={t('product.decreaseQty')}
                  increaseLabel={t('product.increaseQty')}
                  groupLabel={t('product.qty')}
                />
              </div>
              <Button
                type="button"
                size="md"
                data-testid="product-add-to-cart-sticky"
                onClick={handleAddToCart}
                title={t('product.addToCart')}
                aria-label={t('product.addToCart')}
                className="h-12 min-w-11 shrink-0 px-3 active:scale-[0.98] motion-reduce:transform-none [&_svg]:size-5"
              >
                <StateFeedbackSwap
                  state={justAdded ? 'success' : 'idle'}
                  stateKey={justAdded ? 'sticky-added' : 'sticky-add'}
                >
                  {justAdded ? (
                    <Check className="size-5" aria-hidden="true" />
                  ) : (
                    <ShoppingCart className="size-5" aria-hidden="true" />
                  )}
                  <span className="hidden min-[360px]:inline">
                    {justAdded ? t('toast.addedToCart') : t('product.addToCartShort')}
                  </span>
                </StateFeedbackSwap>
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
