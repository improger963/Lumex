import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Loader2, Search, Star, X } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { LumexImage } from '../../common/LumexImage';
import { cn, formatAmd, getLocalized } from '../../../lib/utils';
import { useUiStore } from '../../../store/uiStore';
import { useAdminProduct, useAdminProducts } from '../../../hooks/admin/useAdminProducts';
import type { AdminProduct } from '../../../services/types';

/**
 * Product selector for the daily offer, a banner's promotion link and the
 * manual homepage rail (`multiple`).
 *
 * Search runs against the existing admin product list (name, SKU and category
 * are all matched server-side), and a second rail lists products that already
 * carry a live promotion so an administrator can attach the offer to an
 * existing, genuinely discounted product instead of inventing a new price.
 */

const SEARCH_PARAMS = { page: 1, pageSize: 6, status: 'all' } as const;
const PROMO_PARAMS = {
  page: 1,
  pageSize: 6,
  status: 'active',
  discounted: true,
} as const;

function ProductRow({
  product,
  onPick,
  showPromo,
  selected,
}: {
  product: AdminProduct;
  onPick: () => void;
  showPromo?: boolean;
  selected?: boolean;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang);
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={selected ? true : undefined}
      className={cn(
        'flex w-full min-w-0 items-center gap-3 rounded-control border bg-surface p-2 text-left transition-colors hover:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
        selected ? 'border-lime-700 bg-lime-50' : 'border-border-subtle',
      )}
    >
      <span className="size-12 shrink-0 overflow-hidden rounded-control bg-surface-muted">
        <LumexImage
          src={product.images[0] ?? ''}
          alt=""
          width={96}
          height={96}
          fit="contain"
          sizes="48px"
          className="size-full"
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-medium text-ink">
          {getLocalized(product.name, lang)}
        </span>
        <span className="block truncate font-mono text-micro text-ink-muted">
          {product.sku}
        </span>
      </span>
      {selected && (
        <Check className="size-4 shrink-0 text-lime-700" aria-hidden="true" />
      )}
      <span className="shrink-0 text-right">
        <span className="block text-small font-semibold text-ink tabular-nums">
          {formatAmd(product.price)}
        </span>
        {showPromo && product.discountPercent ? (
          <span className="block text-micro font-semibold text-lime-700 tabular-nums">
            -{product.discountPercent}%
          </span>
        ) : (
          <span className="block text-micro text-ink-muted">
            {product.active ? t('admin.cms.productPicker.active') : t('admin.cms.productPicker.inactive')}
          </span>
        )}
      </span>
    </button>
  );
}

export function ProductPickerField({
  id,
  label,
  value,
  values,
  multiple = false,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value?: string;
  /** Selected ids in `multiple` mode. */
  values?: string[];
  multiple?: boolean;
  onChange: (productId: string | undefined, productIds?: string[]) => void;
  hint?: string;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang);
  const [search, setSearch] = useState('');

  const selectedQuery = useAdminProduct(value ?? '');
  const selected = value ? selectedQuery.data ?? null : null;
  const resultsQuery = useAdminProducts({
    ...SEARCH_PARAMS,
    q: search.trim() || undefined,
  });
  const promoQuery = useAdminProducts(PROMO_PARAMS);

  const results = resultsQuery.data?.items ?? [];
  const promos = (promoQuery.data?.items ?? []).filter(
    (product) => product.id !== value,
  );

  const chosen = values ?? [];
  const chosenQuery = useAdminProducts(
    { ids: chosen, page: 1, pageSize: Math.max(chosen.length, 1), status: 'all' },
    multiple && chosen.length > 0,
  );
  const chosenProducts = chosenQuery.data?.items ?? [];
  const unresolved = chosen.length - chosenProducts.length;

  const toggle = (productId: string) => {
    onChange(
      undefined,
      chosen.includes(productId)
        ? chosen.filter((entry) => entry !== productId)
        : [...chosen, productId],
    );
  };

  if (multiple) {
    return (
      <div className="min-w-0 space-y-3">
        <Label htmlFor={`${id}-search`} className="text-small font-medium text-ink">
          {label}
        </Label>
        {chosen.length > 0 && (
          <div className="space-y-2 rounded-control border border-border-subtle bg-surface-muted/40 p-3">
            <p className="text-caption font-medium text-ink-muted">
              {t('admin.cms.productPicker.chosen')}
            </p>
            <ul className="flex flex-wrap gap-2">
              {chosenProducts.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    onClick={() => toggle(product.id)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-border-subtle bg-surface px-3 text-caption font-medium text-ink transition-colors hover:border-status-danger/40 hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                  >
                    <span className="max-w-40 truncate">
                      {getLocalized(product.name, lang)}
                    </span>
                    <X className="size-3.5 shrink-0" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {chosenQuery.isSuccess && unresolved > 0 && (
              <p role="alert" className="text-caption text-status-danger">
                {t('admin.cms.productPicker.unresolved', { count: unresolved })}
              </p>
            )}
            {hint && <p className="text-caption text-ink-muted">{hint}</p>}
          </div>
        )}
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <Input
            id={`${id}-search`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('admin.cms.productPicker.search')}
            aria-label={t('admin.cms.productPicker.search')}
            className="pl-9"
          />
        </div>
        {chosen.length === 0 && hint && (
          <p className="text-caption text-ink-muted">{hint}</p>
        )}
        <div className="space-y-2">
          <p className="text-caption font-medium text-ink-muted">
            {search.trim()
              ? t('admin.cms.productPicker.results')
              : t('admin.cms.productPicker.suggestions')}
          </p>
          {resultsQuery.isLoading ? (
            <p className="text-small text-ink-muted">{t('common.loading')}</p>
          ) : results.length === 0 ? (
            <p className="text-small text-ink-muted">
              {t('admin.cms.productPicker.empty')}
            </p>
          ) : (
            <ul className="space-y-2">
              {results.map((product) => (
                <li key={product.id}>
                  <ProductRow
                    product={product}
                    selected={chosen.includes(product.id)}
                    onPick={() => toggle(product.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={`${id}-search`} className="text-small font-medium text-ink">
        {label}
      </Label>

      {value ? (
        <div className="flex min-w-0 flex-col gap-2 rounded-control border border-border-subtle bg-surface-muted/40 p-3">
          {selectedQuery.isLoading ? (
            <p className="flex items-center gap-2 text-small text-ink-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t('common.loading')}
            </p>
          ) : selected ? (
            <div className="flex min-w-0 items-center gap-3">
              <span className="size-14 shrink-0 overflow-hidden rounded-control bg-surface">
                <LumexImage
                  src={selected.images[0] ?? ''}
                  alt=""
                  width={112}
                  height={112}
                  fit="contain"
                  sizes="56px"
                  className="size-full"
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-small font-semibold text-ink">
                  {getLocalized(selected.name, lang)}
                </p>
                <p className="truncate font-mono text-micro text-ink-muted">
                  {selected.sku}
                </p>
                <p className="text-small font-semibold text-ink tabular-nums">
                  {formatAmd(selected.price)}
                  {selected.discountPercent ? (
                    <span className="ml-2 text-micro font-semibold text-lime-700">
                      -{selected.discountPercent}%
                    </span>
                  ) : null}
                </p>
                {!selected.active && (
                  <p className="text-micro font-medium text-status-warning">
                    {t('admin.cms.productPicker.unavailable')}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-ink-muted [@media(pointer:coarse)]:size-11"
                onClick={() => onChange(undefined)}
                aria-label={t('admin.cms.productPicker.clear')}
                title={t('admin.cms.productPicker.clear')}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <p className="text-small text-status-warning">
              {t('admin.cms.productPicker.missing')}
            </p>
          )}
          {!selectedQuery.isLoading && (
            <p className="text-caption text-ink-muted">
              {selectedQuery.isError
                ? t('admin.cms.productPicker.missing')
                : hint}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
              aria-hidden="true"
            />
            <Input
              id={`${id}-search`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('admin.cms.productPicker.search')}
              aria-label={t('admin.cms.productPicker.search')}
              className="pl-9"
            />
          </div>
          {hint && <p className="text-caption text-ink-muted">{hint}</p>}

          <div className="space-y-2">
            <p className="text-caption font-medium text-ink-muted">
              {search.trim()
                ? t('admin.cms.productPicker.results')
                : t('admin.cms.productPicker.suggestions')}
            </p>
            {resultsQuery.isLoading ? (
              <p className="text-small text-ink-muted">{t('common.loading')}</p>
            ) : results.length === 0 ? (
              <p className="text-small text-ink-muted">
                {t('admin.cms.productPicker.empty')}
              </p>
            ) : (
              <ul className="space-y-2">
                {results.map((product) => (
                  <li key={product.id}>
                    <ProductRow
                      product={product}
                      onPick={() => onChange(product.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {promos.length > 0 && (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-caption font-medium text-ink-muted">
                <Star className="size-3.5 text-lime-700" aria-hidden="true" />
                {t('admin.cms.productPicker.promotions')}
              </p>
              <ul className={cn('space-y-2')}>
                {promos.map((product) => (
                  <li key={product.id}>
                    <ProductRow
                      product={product}
                      showPromo
                      onPick={() => onChange(product.id)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
