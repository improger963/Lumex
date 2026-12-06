import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EditorialHeader } from '../../components/common/EditorialHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';
import { StockBadge } from '../../components/common/StockBadge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { useBrands } from '../../hooks/useBrands';
import { useProductsByIds } from '../../hooks/useProducts';
import { resolveProductPricing } from '../../lib/pricing';
import { usePageSeo } from '../../lib/seo';
import { cn, getLocalized } from '../../lib/utils';
import type { Brand, Locale } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useUiStore } from '../../store/uiStore';

export function ComparePage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const compareIds = useCompareStore((s) => s.ids);
  const removeCompare = useCompareStore((s) => s.remove);
  const clearCompare = useCompareStore((s) => s.clear);
  const addToCart = useCartStore((s) => s.add);

  const [onlyDifferences, setOnlyDifferences] = useState(false);

  const brandsQuery = useBrands();
  const productsQuery = useProductsByIds(compareIds, true);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  usePageSeo({
    title: `${t('compare.title')} — LUMEX`,
    description: t('compare.subtitle'),
    canonical: `${origin}/compare`,
    robots: 'noindex,follow',
  });

  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brandsQuery.data ?? []) map[b.id] = b;
    return map;
  }, [brandsQuery.data]);

  const orderedProducts = useMemo(() => {
    const byId = new Map((productsQuery.data ?? []).map((p) => [p.id, p]));
    return compareIds
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [productsQuery.data, compareIds]);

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
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('compare.title') },
        ]}
      />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <EditorialHeader
          eyebrow={t('compare.title')}
          title={t('compare.title')}
          subtitle={t('compare.subtitle')}
        />
        {orderedProducts.length > 0 && (
          <div className="flex flex-wrap items-center gap-4">
            <label
              htmlFor="compare-only-diff"
              className="flex cursor-pointer items-center gap-2 text-small font-medium text-ink select-none"
            >
              <Checkbox
                id="compare-only-diff"
                checked={onlyDifferences}
                onCheckedChange={(v) => setOnlyDifferences(Boolean(v))}
              />
              <span>{t('compare.onlyDifferences')}</span>
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearCompare}
            >
              <Trash2 className="size-4" />
              <span>{t('compare.clearAll')}</span>
            </Button>
          </div>
        )}
      </div>

      {productsQuery.isError ? (
        <ErrorState onRetry={() => void productsQuery.refetch()} />
      ) : compareIds.length === 0 ? (
        <EmptyState
          title={t('compare.emptyTitle')}
          description={t('compare.emptyDesc')}
          action={
            <Link to="/catalog">
              <Button>{t('nav.catalog')}</Button>
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border-subtle bg-surface shadow-1">
          <table className="w-full min-w-[640px] border-collapse text-small">
            <thead>
              <tr className="border-b border-border-subtle align-top">
                <th className="sticky left-0 z-10 w-36 bg-surface-muted p-3 text-left text-overline uppercase text-ink-muted sm:w-48 sm:p-4">
                  {t('compare.specLabel')}
                </th>
                {orderedProducts.map((product) => {
                  const name = getLocalized(product.name, lang);
                  const resolved = resolveProductPricing(product);
                  return (
                    <th key={product.id} className="min-w-[180px] border-l border-border-subtle p-3 text-left font-normal sm:min-w-[200px] sm:p-4">
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            to={`/product/${product.slug}`}
                            className="block size-20 overflow-hidden rounded-control border border-border-subtle bg-surface p-1"
                          >
                            <LumexImage
                              src={product.images[0] ?? ''}
                              alt={name}
                              fit="contain"
                              sizes="80px"
                              className="size-full"
                            />
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeCompare(product.id)}
                            aria-label={t('compare.remove')}
                            className="inline-flex size-9 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink [@media(pointer:coarse)]:size-11"
                          >
                            <X className="size-4" />
                          </button>
                        </div>
                        <Link
                          to={`/product/${product.slug}`}
                          className="line-clamp-2 block font-heading text-small font-semibold text-ink hover:text-emerald-700"
                        >
                          {name}
                        </Link>
                        <Button
                          type="button"
                          size="xs"
                          disabled={product.stock <= 0}
                          onClick={() => {
                            addToCart(product.id, 1, { expectedPrice: resolved.price });
                            toast.success(t('toast.addedToCart'));
                          }}
                          className="w-full"
                        >
                          <Plus className="size-3.5" />
                          <span>{t('product.addToCart')}</span>
                        </Button>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              <tr>
                <th className="sticky left-0 z-10 bg-surface-muted px-3 py-3 text-left font-medium text-ink-muted sm:px-4">
                  {t('compare.priceRow')}
                </th>
                {orderedProducts.map((p) => {
                  const resolved = resolveProductPricing(p);
                  return (
                    <td key={p.id} className="border-l border-border-subtle px-4 py-3 font-bold text-ink">
                      <Money amount={resolved.price} />
                    </td>
                  );
                })}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface-muted px-3 py-3 text-left font-medium text-ink-muted sm:px-4">
                  {t('compare.brandRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={p.id} className="border-l border-border-subtle px-4 py-3 font-medium text-ink">
                    {brandsById[p.brandId]?.name ?? '—'}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface-muted px-3 py-3 text-left font-medium text-ink-muted sm:px-4">
                  {t('compare.skuRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={p.id} className="border-l border-border-subtle px-4 py-3 font-mono text-caption text-ink-muted">
                    {p.sku}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface-muted px-3 py-3 text-left font-medium text-ink-muted sm:px-4">
                  {t('compare.stockRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={p.id} className="border-l border-border-subtle px-4 py-3">
                    <StockBadge stock={p.stock} threshold={p.lowStockThreshold} />
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface-muted px-3 py-3 text-left font-medium text-ink-muted sm:px-4">
                  {t('compare.ratingRow')}
                </th>
                {orderedProducts.map((p) => (
                  <td key={p.id} className="border-l border-border-subtle px-4 py-3 text-caption text-ink">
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
              {specRows.map((row) => (
                <tr key={row.hyKey}>
                  <th className="sticky left-0 z-10 bg-surface-muted px-3 py-3 text-left font-medium text-ink-muted sm:px-4">
                    {row.label}
                  </th>
                  {row.values.map((val, idx) => (
                    <td
                      key={`${row.hyKey}-${idx}`}
                      className={cn(
                        'border-l border-border-subtle px-4 py-3 text-ink tabular-nums',
                        row.differs && orderedProducts.length > 1 && 'bg-emerald-50/50 font-semibold',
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
