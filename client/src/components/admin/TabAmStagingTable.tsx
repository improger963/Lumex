import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ImageOff, Link2, Link2Off, RefreshCw, Search, Square, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  useApproveTabAmImport,
  useTabAmPrepare,
  useTabAmReconcile,
  useTabAmStagingRows,
  useTabAmStagingStatus,
} from '../../hooks/admin/useAdminProducts';
import type { TabAmStagingRow } from '../../services/http/catalog';
import type { Brand, Category, Locale } from '../../services/types';
import { formatAmd, getLocalized } from '../../lib/utils';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { SparkSpinner } from '../common/SparkSpinner';
import { LumexImage } from '../common/LumexImage';

/**
 * The staged product table — the actual focus of the TAB.am dialog.
 *
 * It is served entirely from the local staging dataset, so it renders real rows
 * the moment the tab opens and keeps working with no TAB.am connectivity. Live
 * URL reconciliation is a separate, explicitly started walk with its own
 * progress and failure reason.
 *
 * Approval stays two deliberate verbs: freeze the selection into review rows
 * (prepare), then create catalog products from them (approve). Nothing here
 * writes the catalog without the operator pressing Approve.
 */

const SELECTABLE_STATES = new Set(['candidate']);

/** Never render a raw i18n key: an unknown server status falls back to its literal. */
const runStatusLabel = (t: (k: string) => string, status: string) => {
  const key = `tabam.status.${status}`;
  const label = t(key);

  return label === key ? status : label;
};

type Filters = {
  q: string;
  state: string;
  /** TAB.am source section name — present on every staged row, unlike a catalog hint. */
  section: string;
  url: string;
};

const EMPTY_FILTERS: Filters = { q: '', state: '', section: '', url: '' };

export function TabAmStagingTable({
  open,
  categories,
  brands,
  lang,
  canSeeCost,
  maxBatch,
  markupPercent,
  onCatalogChanged,
}: {
  open: boolean;
  categories: Category[];
  brands: Brand[];
  lang: Locale;
  canSeeCost: boolean;
  maxBatch: number;
  markupPercent: number;
  onCatalogChanged: () => void;
}) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [debounced, setDebounced] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [categoryId, setCategoryId] = useState('');
  const [busy, setBusy] = useState<'prepare' | 'approve' | null>(null);
  const queryRef = useRef<number | null>(null);
  const rowCache = useRef(new Map<number, TabAmStagingRow>());

  const stagingQuery = useTabAmStagingStatus(open);
  const reconcileMutation = useTabAmReconcile();
  const prepareMutation = useTabAmPrepare();
  const approveMutation = useApproveTabAmImport();

  useEffect(() => {
    if (queryRef.current) window.clearTimeout(queryRef.current);
    queryRef.current = window.setTimeout(() => {
      setDebounced(filters);
      setPage(1);
    }, 350);
    return () => {
      if (queryRef.current) window.clearTimeout(queryRef.current);
    };
  }, [filters]);

  const rowsQuery = useTabAmStagingRows(
    {
      q: debounced.q || undefined,
      state: debounced.state || undefined,
      section: debounced.section || undefined,
      url: debounced.url || undefined,
      page,
      perPage,
    },
    open,
  );

  const rows = rowsQuery.data?.data ?? [];
  useEffect(() => {
    for (const r of rows) rowCache.current.set(r.id, r);
  }, [rows]);
  const total = rowsQuery.data?.total ?? 0;
  const facets = rowsQuery.data?.categories ?? [];
  const run = rowsQuery.data?.run ?? null;
  const reconcile = stagingQuery.data?.reconcile ?? null;
  const pageCount = Math.max(1, Math.ceil(total / perPage));

  // Selection survives paging (the operator works through the dataset in chunks),
  // so it is keyed by staging id and trimmed to the server-side approval cap.
  const selectedOnPage = useMemo(
    () => rows.filter((r) => SELECTABLE_STATES.has(r.state) && selected.has(r.id)),
    [rows, selected],
  );
  const allPageChecked =
    rows.length > 0 && rows.every((r) => !SELECTABLE_STATES.has(r.state) || selected.has(r.id));

  const brandByName = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of brands) map.set(getLocalized(b.name, lang).trim().toLowerCase(), Number(b.id));
    return map;
  }, [brands, lang]);

  // A row is only approvable when the server can compute a selling price for it;
  // that is derived from the staged cost, never from a guessed figure.
  const blocked = useMemo(() => {
    const list = Array.from(selected);
    if (list.length === 0) return t('tabam.reason.noSelection');
    if (list.length > maxBatch) return t('tabam.reason.overLimit', { max: maxBatch });
    if (!categoryId) return t('tabam.reason.noCategory');
    const priced = rows.filter((r) => selected.has(r.id));
    if (priced.length > 0 && priced.every((r) => r.priceAmd == null)) return t('tabam.reason.noPrice');
    return null;
  }, [selected, maxBatch, categoryId, rows, t]);

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllOnPage = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageChecked) rows.forEach((r) => next.delete(r.id));
      else rows.filter((r) => SELECTABLE_STATES.has(r.state)).forEach((r) => next.add(r.id));
      return next;
    });
  };

  /** The staging facet carries a suggested target category; use it, never a guess. */
  const suggestCategory = () => {
    const hints = rows
      .filter((r) => selected.has(r.id) && r.categoryHintId != null)
      .map((r) => r.categoryHintId as number);
    const unique = Array.from(new Set(hints));
    if (unique.length !== 1) return;
    const known = categories.find((c) => Number(c.id) === unique[0]);
    if (!known) return;
    setCategoryId(String(known.id));
    toast.info(t('tabam.categorySuggested', { name: getLocalized(known.name, lang) }));
  };

  useEffect(() => {
    if (!blocked && categoryId) return;
    if (selected.size > 0 && !categoryId) suggestCategory();
    // Only react to the selection turning non-empty, not to every row change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected.size]);

  const goPage = (next: number) => setPage(Math.min(pageCount, Math.max(1, next)));

  const approve = async () => {
    if (blocked) return;
    const ids = Array.from(selected).slice(0, maxBatch);
    // Selection survives paging, so the row data behind it must outlive the page it
    // came from; otherwise a row picked on page 1 would be approved blind on page 3.
    const byId = new Map<number, TabAmStagingRow>([
      ...rowCache.current,
      ...rows.map((r) => [r.id, r] as [number, TabAmStagingRow]),
    ]);
    setBusy('prepare');
    let prepared: Awaited<ReturnType<typeof prepareMutation.mutateAsync>>;
    try {
      prepared = await prepareMutation.mutateAsync({ ids });
    } catch (e) {
      setBusy(null);
      toast.error((e as Error)?.message || t('tabam.error'));
      return;
    }
    setBusy('approve');
    try {
      const requested = new Set(ids);
      const decisions = prepared.rows
        .filter(
          (r) =>
            requested.has(Number(r.stagingId)) &&
            String(r.reviewState) === 'eligible' &&
            r.importRowId,
        )
        .map((r) => {
          const row = byId.get(Number(r.stagingId));
          const image = row?.sourceUrl && row.imageUrl?.startsWith('http') ? row.imageUrl : null;
          const brandId = row?.brand ? brandByName.get(row.brand.trim().toLowerCase()) : undefined;
          return {
            rowId: Number(r.importRowId),
            sku: row?.sku ?? null,
            nameHy: row?.nameHy ?? null,
            nameRu: row?.nameRu ?? null,
            categoryId: Number(categoryId),
            price: row?.priceAmd ?? null,
            colorHy: row?.colorHy ?? null,
            images: image ? [image] : [],
            ...(brandId ? { brandId } : {}),
            ...(canSeeCost && row?.costAmd != null ? { cost: row.costAmd } : {}),
          };
        });
      if (decisions.length === 0) {
        toast.error(t('tabam.reason.notPrepared'));
        return;
      }
      const res = await approveMutation.mutateAsync({ id: prepared.run, rows: decisions });
      const created = res.results.filter(
        (o) => o.status === 'created' || o.status === 'variant_created',
      ).length;
      toast.success(t('tabam.approveSuccess', { count: created }));
      setSelected(new Set());
      onCatalogChanged();
      void rowsQuery.refetch();
      void stagingQuery.refetch();
    } catch (e) {
      toast.error((e as Error)?.message || t('tabam.approveFailed'));
    } finally {
      setBusy(null);
    }
  };

  const toggleReconcile = async () => {
    const stopping = Boolean(reconcile?.running);
    try {
      await reconcileMutation.mutateAsync({ action: stopping ? 'cancel' : 'start' });
      toast.success(
        stopping
          ? t('tabam.reconcile.idle')
          : t('tabam.reconcile.running', {
              done: reconcile?.pagesDone ?? 0,
              total: reconcile?.pagesTotal ?? 0,
            }),
      );
      void stagingQuery.refetch();
      void rowsQuery.refetch();
    } catch (e) {
      toast.error((e as Error)?.message || t('tabam.error'));
    }
  };

  return (
    <div className="flex min-h-0 flex-col gap-3">
      {/* Filters — every control is server-driven, so the table stays truthful. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            placeholder={t('tabam.staging.searchPlaceholder')}
            className="h-9 pl-8 text-small"
          />
        </div>
        <select
          value={filters.section}
          onChange={(e) => setFilters((f) => ({ ...f, section: e.target.value }))}
          className="h-9 max-w-[260px] rounded-control border border-border-subtle bg-surface px-2 text-small"
        >
          <option value="">{t('tabam.staging.allCategories')}</option>
          {facets.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.count})
            </option>
          ))}
        </select>
        <select
          value={filters.state}
          onChange={(e) => setFilters((f) => ({ ...f, state: e.target.value }))}
          className="h-9 rounded-control border border-border-subtle bg-surface px-2 text-small"
        >
          <option value="">{t('tabam.staging.allStates')}</option>
          <option value="candidate">{t('tabam.staging.candidates')}</option>
          <option value="review">{t('tabam.staging.held')}</option>
          <option value="existing">{t('tabam.staging.existing')}</option>
        </select>
        <select
          value={filters.url}
          onChange={(e) => setFilters((f) => ({ ...f, url: e.target.value }))}
          className="h-9 rounded-control border border-border-subtle bg-surface px-2 text-small"
        >
          <option value="">{t('tabam.staging.allUrls')}</option>
          <option value="missing">{t('tabam.staging.urlMissing')}</option>
          <option value="resolved">{t('tabam.staging.urlResolved')}</option>
        </select>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setFilters(EMPTY_FILTERS);
            setPage(1);
          }}
        >
          <X className="size-4" />
          <span>{t('admin.common.reset')}</span>
        </Button>
      </div>

      {/* Compact statistics + reconciliation status, never taller than one line. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-muted">
        <span className="font-mono">
          {t('tabam.staging.total')}: {total}
        </span>
        {stagingQuery.data && (
          <>
            <span className="font-mono">
              {t('tabam.staging.candidates')}: {stagingQuery.data.candidates}
            </span>
            <span className="font-mono">
              {t('tabam.staging.held')}: {stagingQuery.data.held}
            </span>
            <span className="font-mono">
              {t('tabam.staging.noUrl')}: {stagingQuery.data.noDetailUrl}
            </span>
          </>
        )}
        {reconcile && (
          <span className="inline-flex items-center gap-1 font-mono">
            {reconcile.running ? <SparkSpinner size={12} /> : <Link2 className="size-3" />}
            {reconcile.running
              ? reconcile.phase === 'enrich'
                ? t('tabam.reconcile.running', {
                    done: reconcile.enriched,
                    total: reconcile.enriched + reconcile.enrichPending,
                  })
                : t('tabam.reconcile.running', {
                    done: reconcile.pagesDone,
                    total: reconcile.pagesTotal,
                  })
              : t('tabam.reconcile.done', { resolved: reconcile.urlsResolved })}
          </span>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={reconcileMutation.isPending} onClick={() => void toggleReconcile()}>
          {reconcile?.running ? <X className="size-4" /> : <RefreshCw className="size-4" />}
          <span>{reconcile?.running ? t('tabam.reconcile.stop') : t('tabam.reconcile.start')}</span>
        </Button>
        {reconcile?.lastError && (
          <span className="w-full text-status-danger">{reconcile.lastError}</span>
        )}
      </div>

      {rowsQuery.isError && (
        <p className="rounded-control border border-status-danger/40 bg-status-danger/10 p-2 text-small text-status-danger">
          {t('tabam.staging.loadFailed')}
        </p>
      )}

      {/* The table itself. */}
      <div className="min-h-[280px] flex-1 overflow-auto rounded-control border border-border-subtle">
        <table className="w-full min-w-[1040px] border-collapse text-small">
          <thead className="sticky top-0 z-10">
            <tr className="bg-surface-muted text-left text-caption text-ink-muted">
              <th className="p-2">
                <Checkbox checked={allPageChecked} onCheckedChange={toggleAllOnPage} />
              </th>
              <th className="p-2">{t('tabam.staging.colProduct')}</th>
              <th className="p-2">{t('tabam.col.sku')}</th>
              <th className="p-2">{t('tabam.col.brand')}</th>
              <th className="p-2">{t('tabam.staging.colCategory')}</th>
              <th className="p-2">{t('tabam.staging.colVariant')}</th>
              <th className="p-2 text-right">{t('tabam.staging.sourcePrice')}</th>
              <th className="p-2 text-right">
                {t('tabam.staging.proposedPrice')} (+{markupPercent}%)
              </th>
              <th className="p-2">{t('tabam.col.state')}</th>
            </tr>
          </thead>
          <tbody>
            {rowsQuery.isPending && (
              <tr>
                <td colSpan={9} className="p-6 text-center text-caption text-ink-muted">
                  <SparkSpinner size={16} /> {t('tabam.staging.loading')}
                </td>
              </tr>
            )}
            {!rowsQuery.isPending && rows.length === 0 && (
              <tr>
                <td colSpan={9} className="p-6 text-center text-caption text-ink-muted">
                  {t('tabam.staging.empty')}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <StagingRow
                key={r.id}
                row={r}
                lang={lang}
                canSeeCost={canSeeCost}
                checked={selected.has(r.id)}
                onToggle={() => toggle(r.id)}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
        <div className="inline-flex items-center gap-3">
          <button
            type="button"
            onClick={() => void goPage(page - 1)}
            disabled={page <= 1 || rowsQuery.isFetching}
            className="rounded-control border border-border-subtle px-2 py-1 disabled:opacity-40"
          >
            {t('common.previous')}
          </button>
          <button
            type="button"
            onClick={() => void goPage(page + 1)}
            disabled={page >= pageCount || rowsQuery.isFetching}
            className="rounded-control border border-border-subtle px-2 py-1 disabled:opacity-40"
          >
            {t('tabam.staging.nextCount', { count: perPage })}
          </button>
          <span className="font-mono text-ink-muted">
            {t('tabam.staging.pageOf', { page, total: pageCount })}
          </span>
        </div>
        <div className="inline-flex items-center gap-2">
          {selected.size > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              <Square className="size-4" />
              <span>{t('tabam.staging.clearSelection')}</span>
            </Button>
          )}
          <span className="font-mono text-ink-muted">
            {t('tabam.selectedCount', { count: selected.size })}
          </span>
        </div>
      </div>

      {/* Sticky action footer: the only place a catalog write can be triggered. */}
      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-2 rounded-control border border-border-subtle bg-surface p-3">
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="h-9 min-w-[220px] flex-1 rounded-control border border-border-subtle bg-surface px-2 text-small"
        >
          <option value="">{t('tabam.categoryPick')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {getLocalized(c.name, lang)}
            </option>
          ))}
        </select>
        <Button type="button" onClick={() => void approve()} disabled={Boolean(blocked) || busy !== null}>
          {busy ? <SparkSpinner size={16} /> : <Check className="size-4" />}
          <span>{t('tabam.approve', { count: Math.min(selected.size, maxBatch) })}</span>
        </Button>
        {blocked && <span className="w-full text-caption text-lumex-warning-text">{blocked}</span>}
        {!blocked && selectedOnPage.length === 0 && selected.size > 0 && (
          <span className="w-full text-caption text-ink-muted">{t('tabam.editHint')}</span>
        )}
        {run && (
          <span className="w-full font-mono text-caption text-ink-muted">
            {runStatusLabel(t, run.status)} · {t('tabam.groups', { done: run.groupsDone })} ·{' '}
            {t('tabam.totals', {
              eligible: run.eligibleTotal,
              held: run.heldTotal,
              skipped: run.skippedTotal,
            })}
          </span>
        )}
      </div>
    </div>
  );
}

function StagingRow({
  row,
  lang,
  canSeeCost,
  checked,
  onToggle,
}: {
  row: TabAmStagingRow;
  lang: Locale;
  canSeeCost: boolean;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const selectable = SELECTABLE_STATES.has(row.state);
  const review = row.preview?.reviewState;
  const alreadyInCart = row.state === 'existing' || review === 'skipped_match';
  const image = row.imageUrl && /^https?:\/\//.test(row.imageUrl) ? row.imageUrl : null;

  return (
    <tr className="border-t border-border-subtle align-top">
      <td className="p-2">
        {selectable && !alreadyInCart ? (
          <Checkbox checked={checked} onCheckedChange={onToggle} />
        ) : (
          <span className="text-caption text-ink-muted">—</span>
        )}
      </td>
      <td className="p-2">
        <div className="flex gap-2">
          <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-control border border-border-subtle bg-surface-muted">
            {image ? (
              <LumexImage
                src={image}
                alt=""
                fit="contain"
                containPad="p-0.5"
                sizes="48px"
                width={48}
                height={48}
                className="size-full bg-transparent"
              />
            ) : (
              <span title={t('tabam.staging.noImage')}>
                <ImageOff className="size-4 text-ink-muted" />
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">
              {(lang === 'ru' ? row.nameRu || row.nameHy : row.nameHy || row.nameRu) ?? '—'}
            </p>
            <p className="truncate text-caption text-ink-muted">{row.nameRu ?? row.nameHy}</p>
            <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-caption text-ink-muted">
              {row.sourceUrl ? (
                <>
                  <Link2 className="size-3 text-lime-700" />
                  <span className="truncate">{row.sourceUrl.split('/').pop()}</span>
                </>
              ) : (
                <>
                  <Link2Off className="size-3 text-lumex-warning-text" />
                  <span>{t('tabam.staging.noUrl')}</span>
                </>
              )}
              {row.tabCode && ` · ${t('tabam.code')} ${row.tabCode}`}
            </p>
          </div>
        </div>
      </td>
      <td className="p-2 font-mono text-caption">{row.sku ?? '—'}</td>
      <td className="p-2 text-caption">{row.brand ?? t('tabam.brandNone')}</td>
      <td className="p-2 text-caption">
        <p className="truncate">{row.categoryName ?? '—'}</p>
      </td>
      <td className="p-2 text-caption text-ink-muted">
        {row.parentSku ? t('tabam.staging.variantOf', { sku: row.parentSku }) : t('tabam.staging.independent')}
      </td>
      <td className="p-2 text-right font-mono text-caption">
        {canSeeCost && row.costAmd != null ? formatAmd(row.costAmd) : '—'}
      </td>
      <td className="p-2 text-right font-mono">
        {row.priceAmd != null ? formatAmd(row.priceAmd) : t('tabam.reason.noPrice')}
      </td>
      <td className="p-2">
        {alreadyInCart ? (
          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-caption">{t('tabam.stateMatch')}</span>
        ) : row.state === 'review' || review === 'needs_review' ? (
          <span className="rounded-full bg-status-warning/15 px-2 py-0.5 text-caption text-lumex-warning-text">
            {t('tabam.stateReview')}
          </span>
        ) : (
          <span className="rounded-full bg-status-success/15 px-2 py-0.5 text-caption text-status-success">
            {t('tabam.stateEligible')}
          </span>
        )}
        {row.reason && <p className="mt-1 text-caption text-ink-muted">{row.reason}</p>}
      </td>
    </tr>
  );
}
