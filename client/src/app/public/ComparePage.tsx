import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, ArrowRight, Check, ShoppingCart, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { PriceBlock } from '../../components/common/PriceBlock';
import { StockBadge } from '../../components/common/StockBadge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Skeleton } from '../../components/ui/skeleton';
import { useBrands } from '../../hooks/useBrands';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import { useSellables } from '../../hooks/useProducts';
import { overlayAuthoritativePrice, useAuthoritativePriceCard } from '../../hooks/usePricing';
import { PriceCardBatchProvider } from '../../hooks/usePriceCardBatch';
import { resolveCatalogPricing } from '../../lib/pricing';
import type { WholesaleTierInput } from '../../lib/pricing';
import { usePageSeo } from '../../lib/seo';
import { catalogKeyFor, cn, getLocalized, normalizeCatalogKey, productHref } from '../../lib/utils';
import type { Brand, Locale, PublicProduct } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useUiStore } from '../../store/uiStore';

/**
 * One comparison-table price column.
 *
 * It mirrors `ProductCard` exactly: `resolveCatalogPricing` only supplies the demo
 * fallback, then the server's authoritative price card is overlaid so the storefront
 * (including this comparison view) always shows the same promotional price the
 * commercial engine charges — a product carried by a category/brand/global campaign
 * must not silently read as full price here while the card charges the deal
 * (Backend V5 §38). No discount is recomputed in React; the card is the source.
 */
function ComparePriceCell({
  product,
  wholesaleTier,
  inCart,
  onAdd,
}: {
  product: PublicProduct;
  wholesaleTier: WholesaleTierInput | undefined;
  inCart: boolean;
  onAdd: (
    productId: string,
    qty?: number,
    options?: { expectedPrice?: number; variantId?: string },
  ) => void;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const resolved = resolveCatalogPricing(product, Date.now(), wholesaleTier);
  const { data: priceCard } = useAuthoritativePriceCard(
    product.sellableType ?? 'product',
    product.sellableId ?? product.id,
  );
  const display = overlayAuthoritativePrice(
    {
      price: resolved.price,
      basePrice: resolved.pricing.basePrice,
      discountPercent: resolved.discountPercent,
      discountStatus: resolved.discountStatus,
    },
    priceCard,
  );
  const hasActiveDiscount =
    display.discountStatus === 'active' && display.basePrice > display.price;
  return (
    <td key={catalogKeyFor(product)} className="border-l border-border-subtle px-4 py-4 align-top">
      <PriceBlock
        price={display.price}
        originalPrice={hasActiveDiscount ? display.basePrice : undefined}
        size="card"
        layout="column"
        className="min-h-14"
      />
      <Button
        type="button"
        disabled={product.stock <= 0}
        onClick={() => {
          onAdd(product.id, 1, { expectedPrice: display.price, variantId: product.variantId ?? undefined });
          toast.success(t('toast.addedToCart'));
        }}
        className="mt-3 h-auto min-h-11 w-full min-w-0 gap-2 whitespace-normal px-2 py-2 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [&_svg]:size-5"
        aria-label={`${t('product.addToCart')}: ${getLocalized(product.name, lang)}`}
        title={t('product.addToCart')}
      >
        {inCart ? <Check className="size-5" aria-hidden="true" /> : <ShoppingCart className="size-5" aria-hidden="true" />}
        <span>{product.stock <= 0 ? t('product.outOfStock') : t('product.addToCartShort')}</span>
      </Button>
    </td>
  );
}

export function ComparePage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const compareIds = useCompareStore((s) => s.ids);
  const removeCompare = useCompareStore((s) => s.remove);
  const clearCompare = useCompareStore((s) => s.clear);
  const addToCart = useCartStore((s) => s.add);
  const cartItems = useCartStore((s) => s.items);

  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const wholesaleTier = useWholesaleTier();

  const normalizedCompareIds = useMemo(
    () => Array.from(new Set(compareIds.map(normalizeCatalogKey))),
    [compareIds],
  );
  const brandsQuery = useBrands();
  const productsQuery = useSellables(normalizedCompareIds);

  // User-state page: canonical stays self-referencing but it is never indexed.
  usePageSeo({
    title: t('compare.title'),
    description: t('compare.subtitle'),
    canonical: '/compare',
    robots: 'noindex,nofollow',
  });

  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brandsQuery.data ?? []) map[b.id] = b;
    return map;
  }, [brandsQuery.data]);

  const orderedProducts = useMemo(() => {
    const byKey = new Map((productsQuery.data ?? []).map((p) => [catalogKeyFor(p), p]));
    return normalizedCompareIds
      .map((id) => byKey.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [productsQuery.data, normalizedCompareIds]);

  // The comparison column prices resolve through one batched card read, the same
  // scope the product grid uses (see usePriceCardBatch).
  const comparePriceCardItems = useMemo(
    () => orderedProducts.map(catalogKeyFor),
    [orderedProducts],
  );

  const specRows = useMemo(() => {
    const keys = new Map<string, string>();
    for (const p of orderedProducts) {
      for (const spec of p.specs) {
        if (!keys.has(spec.key.hy)) {
          keys.set(spec.key.hy, getLocalized(spec.key, lang));
        }
      }
    }

    const rows = Array.from(keys.entries()).map(([hyKey, label]) => {
      const values = orderedProducts.map((p) => {
        const match = p.specs.find((s) => s.key.hy === hyKey);
        return match ? getLocalized(match.value, lang) : '—';
      });
      const distinct = new Set(values);
      return {
        hyKey,
        label,
        values,
        differs: distinct.size > 1,
      };
    });

    if (onlyDifferences && orderedProducts.length > 1) {
      return rows.filter((r) => r.differs);
    }
    return rows;
  }, [orderedProducts, lang, onlyDifferences]);

  return (
    <div className="min-w-0 space-y-5">
      <Breadcrumbs
        className="mb-4"
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('compare.title') },
        ]}
      />

      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border-subtle pb-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="font-heading text-h1 font-bold text-ink">{t('compare.title')}</h1>
            <p className="text-small text-ink-muted" aria-live="polite">
              {t('compare.selectedCount', { count: normalizedCompareIds.length })}
            </p>
          </div>
          <p className="text-small text-ink-muted">{t('compare.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link to="/catalog" className="inline-flex min-h-11 items-center gap-2 rounded-control text-small font-semibold text-lime-700 hover:underline">
            {t('nav.catalog')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          {normalizedCompareIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-4">
              <label
                htmlFor="compare-only-diff"
                className="flex min-h-11 cursor-pointer items-center gap-2 text-small font-medium text-ink select-none"
              >
                <Checkbox
                  id="compare-only-diff"
                  checked={onlyDifferences}
                  disabled={orderedProducts.length < 2}
                  onCheckedChange={(v) => setOnlyDifferences(Boolean(v))}
                />
                <span>{t('compare.onlyDifferences')}</span>
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                onClick={clearCompare}
              >
                <Trash2 className="size-4" />
                <span>{t('compare.clearAll')}</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      {productsQuery.isSuccess && !productsQuery.isPlaceholderData && normalizedCompareIds.length > orderedProducts.length && (
        <p role="status" className="rounded-control bg-surface-muted px-4 py-3 text-small text-ink-muted">
          {t('catalog.unavailableCount', { count: normalizedCompareIds.length - orderedProducts.length })}
        </p>
      )}
      {orderedProducts.length > 1 && (
        <p id="compare-scroll-hint" className="flex items-start gap-2 text-caption text-ink-muted">
          <ArrowLeftRight className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t('compare.scrollHint')}
        </p>
      )}

      {productsQuery.isError ? (
        <ErrorState onRetry={() => void productsQuery.refetch()} />
      ) : productsQuery.isLoading && normalizedCompareIds.length > 0 ? (
        <Skeleton className="h-96 w-full rounded-card lumex-shimmer" />
      ) : orderedProducts.length === 0 ? (
        <EmptyState
          title={t('compare.emptyTitle')}
          description={t('compare.emptyDesc')}
          action={
            <Button nativeButton={false} render={<Link to="/catalog" />}>{t('nav.catalog')}</Button>
          }
        />
      ) : (
        <div
          role="region"
          aria-label={t('compare.title')}
          aria-describedby={orderedProducts.length > 1 ? 'compare-scroll-hint' : undefined}
          tabIndex={0}
          className="max-w-full overflow-x-auto overscroll-x-contain rounded-card border border-border-subtle bg-surface [--compare-label:6rem] [--compare-product:12.5rem] sm:[--compare-label:10rem] sm:[--compare-product:15rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
        >
          <table
            className="w-full table-fixed border-collapse text-small [&_td]:break-words [&_th]:break-words"
            style={{ minWidth: `calc(var(--compare-label) + ${orderedProducts.length} * var(--compare-product))` }}
          >
            <colgroup>
              <col className="w-[var(--compare-label)]" />
              {orderedProducts.map((product) => <col key={catalogKeyFor(product)} />)}
            </colgroup>
            <thead>
              <tr className="border-b border-border-subtle align-top">
                <th scope="col" className="sticky left-0 z-10 bg-surface-muted p-3 text-left text-caption font-semibold text-ink-muted shadow-edge sm:p-4">
                  {t('compare.specLabel')}
                </th>
                {orderedProducts.map((product) => {
                  const name = getLocalized(product.name, lang);
                  return (
                    <th scope="col" key={catalogKeyFor(product)} className="border-l border-border-subtle p-3 text-left font-normal sm:p-4">
                      <div className="space-y-3">
                        <div className="relative">
                          <Link
                            to={productHref(product)}
                            className="mx-auto block aspect-square w-full max-w-60 overflow-hidden rounded-control bg-surface-muted"
                          >
                            <LumexImage
                              src={product.images[0] ?? ''}
                              alt={name}
                              fit="contain"
                              sizes="240px"
                              className="size-full bg-surface-muted"
                              imgClassName="p-3 sm:p-4"
                            />
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeCompare(catalogKeyFor(product))}
                            aria-label={`${t('compare.remove')}: ${name}`}
                            title={t('compare.remove')}
                            className="absolute top-0 right-0 inline-flex size-11 items-center justify-center rounded-control border border-border-subtle bg-surface/95 text-ink-muted transition-colors duration-(--motion-button) hover:bg-surface-muted hover:text-ink motion-reduce:transition-none"
                          >
                            <X className="size-5" aria-hidden="true" />
                          </button>
                        </div>
                        <Link
                          to={productHref(product)}
                          title={name}
                          className="line-clamp-2 block min-h-[2.9em] font-heading text-product text-ink hover:text-ink"
                        >
                          {name}
                        </Link>
                        <p className="min-h-5 truncate text-caption font-medium text-ink-muted">{brandsById[product.brandId]?.name ?? '—'}</p>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-surface-muted px-3 py-4 text-left text-caption font-medium text-ink-muted shadow-edge sm:px-4">
                  {t('compare.priceRow')}
                </th>
                <PriceCardBatchProvider items={comparePriceCardItems}>
                  {orderedProducts.map((p) => (
                    <ComparePriceCell
                      key={catalogKeyFor(p)}
                      product={p}
                      wholesaleTier={wholesaleTier}
                      inCart={cartItems.some((item) =>
                        item.productId === p.id &&
                        (item.variantId ?? undefined) === (p.variantId ?? undefined),
                      )}
                      onAdd={addToCart}
                    />
                  ))}
                </PriceCardBatchProvider>
              </tr>
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-surface-muted px-3 py-4 text-left text-caption font-medium text-ink-muted shadow-edge sm:px-4">
                  {t('compare.brandRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={catalogKeyFor(p)} className="border-l border-border-subtle px-4 py-3 font-medium text-ink">
                    {brandsById[p.brandId]?.name ?? '—'}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-surface-muted px-3 py-4 text-left text-caption font-medium text-ink-muted shadow-edge sm:px-4">
                  {t('compare.skuRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={catalogKeyFor(p)} className="border-l border-border-subtle px-4 py-3 font-mono text-caption text-ink-muted">
                    {p.sku}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-surface-muted px-3 py-4 text-left text-caption font-medium text-ink-muted shadow-edge sm:px-4">
                  {t('compare.stockRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={catalogKeyFor(p)} className="border-l border-border-subtle px-4 py-3">
                    <StockBadge stock={p.stock} threshold={p.lowStockThreshold} />
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-surface-muted px-3 py-4 text-left text-caption font-medium text-ink-muted shadow-edge sm:px-4">
                  {t('compare.ratingRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={catalogKeyFor(p)} className="border-l border-border-subtle px-4 py-3 text-caption text-ink">
                    {(p.reviewCount ?? 0) > 0 ? (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Star className="size-3.5 fill-status-warning text-status-warning" />
                        <span>{(p.ratingAvg ?? 0).toFixed(1)}</span>
                        <span className="text-ink-muted">({p.reviewCount})</span>
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                ))}
              </tr>
              {onlyDifferences && orderedProducts.length > 1 && specRows.length === 0 && orderedProducts.some((product) => product.specs.length > 0) && (
                <tr>
                  <td colSpan={orderedProducts.length + 1} className="px-4 py-5 text-small text-ink-muted">
                    {t('compare.noDifferences')}
                  </td>
                </tr>
              )}
              {specRows.map((row) => (
                <tr key={row.hyKey}>
                  <th scope="row" className="sticky left-0 z-10 bg-surface-muted px-3 py-4 text-left text-caption font-medium text-ink-muted shadow-edge sm:px-4">
                    {row.label}
                  </th>
                  {row.values.map((val, idx) => (
                    <td
                      key={`${row.hyKey}-${idx}`}
                      className={cn(
                        'border-l border-border-subtle px-4 py-4 align-top leading-relaxed text-ink tabular-nums',
                        row.differs && orderedProducts.length > 1 && 'bg-surface-select font-semibold',
                      )}
                    >
                      {val}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
