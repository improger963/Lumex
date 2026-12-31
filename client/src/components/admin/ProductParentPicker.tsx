import { useEffect, useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Check, Layers, Package, Search } from 'lucide-react';
import { LumexImage } from '../common/LumexImage';
import { SparkSpinner } from '../common/SparkSpinner';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { cn, getLocalized } from '../../lib/utils';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { ParentCandidate } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import type { Locale } from '../../services/types';

/**
 * Searchable parent-product picker (unified creation §2).
 *
 * It is deliberately built on the ONE existing read model — the admin product
 * directory — instead of a dedicated endpoint: `q` already matches Armenian and
 * Russian names, the manufacturer SKU, the `LX-…` internal code and the barcode
 * (including a variant's own identity, which surfaces its parent), and the
 * `forParent` flag is the server's own eligibility rule. The client therefore
 * cannot invent a second opinion about which record may host a family, and the
 * self-reference, archived-parent and nested-variant guards below are UX only —
 * `VariantParentRules` re-checks every one of them at write time.
 */

/** Debounce window for the server search; short enough to feel instant, long
 *  enough that typing an SKU does not fan out into five requests. */
const SEARCH_DEBOUNCE_MS = 350;
const PAGE_SIZE = 8;

function useDebounced(value: string, delay = SEARCH_DEBOUNCE_MS): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function ParentProductPickerDialog({
  open,
  onOpenChange,
  excludeProductId,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The record being edited can never be its own parent (§2). */
  excludeProductId?: string;
  onSelect: (candidate: ParentCandidate) => void;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const query = useDebounced(term);

  // A new search replaces the result set, so the old pagination must reset.
  useEffect(() => {
    setPage(1);
  }, [query]);

  const search = useQuery({
    queryKey: queryKeys.admin.parentCandidates({ query, page, excludeProductId }),
    queryFn: () => api.adminSearchParents(query, { page, pageSize: PAGE_SIZE, excludeProductId }),
    enabled: open,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  });

  const items = search.data?.items ?? [];
  const totalPages = search.data?.totalPages ?? 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width="xl">
        <DialogHeader>
          {/* The dialog title is the same label the summary and the list column use. */}
          <DialogTitle>{t('adminExtra.parentTitle')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <Input
              autoFocus
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder={t('adminExtra.parentSearchPlaceholder')}
              aria-label={t('adminExtra.parentSearchPlaceholder')}
              className="min-h-11 pl-9"
            />
            {search.isFetching && (
              <span className="absolute top-1/2 right-3 -translate-y-1/2">
                <SparkSpinner size={14} />
              </span>
            )}
          </div>

          <p className="text-caption text-ink-muted">{t('adminExtra.parentPickHint')}</p>

          <div className="min-h-[220px] space-y-2">
            {search.isLoading && (
              <>
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </>
            )}

            {search.isError && (
              <p className="rounded-control bg-status-danger-soft px-3 py-2 text-caption font-semibold text-status-danger">
                {t('common.error')}
              </p>
            )}

            {!search.isLoading && !search.isError && items.length === 0 && (
              <p className="px-1 py-8 text-center text-caption text-ink-muted">
                {query.trim() ? t('admin.common.noResults') : t('adminExtra.parentSearchPlaceholder')}
              </p>
            )}

            {items.map((candidate) => (
              <ParentCandidateRow
                key={candidate.id}
                candidate={candidate}
                lang={lang}
                onPick={() => {
                  onSelect(candidate);
                  onOpenChange(false);
                }}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-caption text-ink-muted">
                {t('tabam.staging.pageOf', { page, total: totalPages })}
              </span>
              <div className="flex gap-2">
                {/* Existing directory labels are reused: the picker must not invent its own
                    copy for pagination, which is the same affordance everywhere in admin. */}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1 || search.isFetching}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  {t('admin.common.pagination.prev')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages || search.isFetching}
                  onClick={() => setPage((current) => current + 1)}
                >
                  {t('admin.common.pagination.next')}
                </Button>
              </div>
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** One search result: thumbnail, name, code, SKU, brand, existing variants (§2). */
function ParentCandidateRow({
  candidate,
  lang,
  onPick,
}: {
  candidate: ParentCandidate;
  lang: Locale;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onPick}
      className={cn(
        'flex w-full items-center gap-3 rounded-control border border-border-subtle bg-surface p-2 text-left',
        'transition-colors hover:border-lime-700 hover:bg-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
      )}
    >
      <span className="size-11 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface-muted">
        {candidate.image ? (
          <LumexImage src={candidate.image} alt="" fit="contain" containPad="p-1" className="size-full border-0" />
        ) : (
          <span className="flex size-full items-center justify-center text-ink-muted">
            <Package className="size-4" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-sm font-semibold text-ink">
          {getLocalized(candidate.name, lang) || candidate.sku}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-ink-muted">
          <span className="font-mono">{candidate.internalCode}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{candidate.sku}</span>
          {candidate.brandName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{candidate.brandName}</span>
            </>
          )}
        </span>
      </span>
      <Badge variant="secondary" className="shrink-0 gap-1">
        <Layers className="size-3" aria-hidden="true" />
        {candidate.variantCount}
      </Badge>
      <Check className="size-4 shrink-0 text-lime-700" aria-hidden="true" />
      <span className="sr-only">{t('adminExtra.parentPick')}</span>
    </button>
  );
}

/**
 * Compact summary of the chosen parent with Change / Remove (§2). It also carries
 * the inherited values the form will reuse (§3), which is why the parent object,
 * not just an id, is kept by the caller.
 */
export function ParentProductSummary({
  candidate,
  onOpen,
  onClear,
}: {
  candidate: ParentCandidate | null;
  onOpen: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  if (!candidate) return null;

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-control border border-border-subtle bg-surface-muted p-3">
      <span className="size-11 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface">
        {candidate.image ? (
          <LumexImage src={candidate.image} alt="" fit="contain" containPad="p-1" className="size-full border-0" />
        ) : (
          <span className="flex size-full items-center justify-center text-ink-muted">
            <Package className="size-4" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-caption font-semibold tracking-wide text-ink-muted uppercase">
            {t('adminExtra.parentTitle')}
          </span>
          <Badge variant="secondary" className="gap-1">
            <Layers className="size-3" aria-hidden="true" />
            {candidate.variantCount}
          </Badge>
        </span>
        <span className="mt-0.5 block truncate text-body-sm font-semibold text-ink">
          {getLocalized(candidate.name, lang) || candidate.sku}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-ink-muted">
          <span className="font-mono">{candidate.internalCode}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{candidate.sku}</span>
          {candidate.brandName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{candidate.brandName}</span>
            </>
          )}
        </span>
      </span>
      <span className="flex shrink-0 gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onOpen}>
          {t('adminExtra.parentChange')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          {t('adminExtra.parentRemove')}
        </Button>
      </span>
    </div>
  );
}

/**
 * Segmented product-type selector (§1). It is a controlled component with no
 * form state of its own, so switching mode never resets the fields the operator
 * already typed — only the fields that do not apply are hidden at render time.
 */
export type CreateMode = 'product' | 'variant';

export function ProductModeSelector({
  value,
  onChange,
  disabled,
}: {
  value: CreateMode;
  onChange: (mode: CreateMode) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const options = useMemo(
    () =>
      [
        { key: 'product', label: t('tabam.staging.independent'), icon: Package },
        { key: 'variant', label: t('adminExtra.modeVariant'), icon: Layers },
      ] as const,
    [t],
  );

  return (
    <div
      role="radiogroup"
      aria-label={t('adminExtra.modeLabel')}
      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
    >
      {options.map((option) => {
        const selected = value === option.key;
        const Icon = option.icon;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(option.key)}
            className={cn(
              'flex min-h-11 items-center gap-2 rounded-control border px-3 py-2 text-body-sm font-semibold transition-colors',
              selected
                ? 'border-lime-700 bg-lime-50 text-lime-900'
                : 'border-border-subtle bg-surface text-ink-muted hover:bg-surface-soft hover:text-ink',
              disabled && 'cursor-not-allowed opacity-60',
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
