import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Download, Layers, Pause, Play, RefreshCw, Search, SkipForward, Sparkles, Square, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../services/apiClient';
import type { BackendImport, BackendImportRow } from '../../services/http/catalog';
import {
  useApproveTabAmImport,
  useStartTabAmImport,
  useStartTabAmDiscover,
  useStartTabAmSingle,
  useStartTabAmStaging,
  useTabAmRunControl,
  useTabAmStagingStatus,
} from '../../hooks/admin/useAdminProducts';
import { useAuthStore } from '../../store/authStore';
import { canViewCostPrice } from '../../lib/permissions';
import { formatAmd, getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale } from '../../services/types';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { SparkSpinner } from '../common/SparkSpinner';
import { TabAmStagingTable } from './TabAmStagingTable';
import { ParentProductPickerDialog } from './ProductParentPicker';
import type { ParentCandidate } from '../../services/types';

/**
 * TAB.am source ingestion dialog (source preview → create-only approval).
 *
 * Three source modes over one review pipeline:
 *
 * - ALL: the private staging dataset (review evidence loaded locally via
 *   lumex:tabam:stage) is walked on the imports queue in resumable groups of
 *   ten; pause/resume/cancel/retry/next are cooperative verbs answered with the
 *   authoritative status, and the durable cursor keeps partial review on cancel.
 * - CATEGORY: the bounded live category scan (up to 10 fresh candidates), with a
 *   separate discovery action that reconciles section/pagination coverage.
 * - SINGLE: one verified detail URL previewed without any catalog write.
 *
 * Approval stays CREATE-ONLY: every figure/mapping is revalidated server-side at
 * apply time, so this UI never claims a row landed — it renders the authoritative
 * per-row outcome the server returns. There is deliberately no local fabrication
 * of products or prices (§6): the preview table is fed only by the backend
 * projection, and cost columns appear only under products.costPrice.
 */

const TABAM_DEFAULT_URL =
  'https://tab.am/Santekhnika/Tsntsughi-havakatsuner/Tsntsughi_paraganer';

type Mode = 'all' | 'category' | 'single';

/**
 * The run vocabulary is owned by the server, so the UI enumerates the states where
 * a run has STOPPED and treats everything else as in flight. Listing the transient
 * states instead would silently kill polling the moment the backend adds one.
 */
const SETTLED = ['awaiting_approval', 'completed', 'failed', 'cancelled', 'invalid'];
const inFlight = (status: string | undefined): boolean =>
  Boolean(status) && !SETTLED.includes(String(status));

const isStaging = (imp: BackendImport | null) => imp?.progress?.mode === 'staging';

/** Which pipeline produced this import handle (drives tab-gated polling). */
const importMode = (imp: BackendImport | null): Mode =>
  imp?.progress?.mode === 'staging' ? 'all' : imp?.progress?.mode === 'single' ? 'single' : 'category';

type RowDraft = {
  sku: string;
  nameHy: string;
  nameRu: string;
  price: string;
  cost: string;
  brandId: string;
  colorHy: string;
  parentImportRowId: string;
  /** An already-catalogued parent chosen through the shared §2 picker. */
  parentProductId: string;
  parentProductLabel: string;
  confirmActiveParent: boolean;
};

const emptyDraft = (r: BackendImportRow): RowDraft => ({
  sku: r.sku ?? '',
  nameHy: r.nameHy ?? '',
  nameRu: r.nameRu ?? '',
  price: r.price != null ? String(r.price) : '',
  cost: r.cost != null ? String(r.cost) : '',
  brandId: '',
  colorHy: r.colorHy ?? '',
  parentImportRowId: '',
  parentProductId: '',
  parentProductLabel: '',
  confirmActiveParent: false,
});

export function TabAmImportDialog({
  open,
  onOpenChange,
  categories,
  brands,
  lang,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  categories: Category[];
  brands: Brand[];
  lang: Locale;
}) {
  const { t } = useTranslation();
  const canSeeCost = canViewCostPrice(useAuthStore((s) => s.role));
  const startMutation = useStartTabAmImport();
  const startStagingMutation = useStartTabAmStaging();
  const startSingleMutation = useStartTabAmSingle();
  const discoverMutation = useStartTabAmDiscover();
  const controlMutation = useTabAmRunControl();
  const approveMutation = useApproveTabAmImport();
  const stagingQuery = useTabAmStagingStatus(open);

  const [mode, setMode] = useState<Mode>('all');
  const [categoryUrl, setCategoryUrl] = useState(TABAM_DEFAULT_URL);
  const [productUrl, setProductUrl] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [importObj, setImportObj] = useState<BackendImport | null>(null);
  const [rows, setRows] = useState<BackendImportRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [approving, setApproving] = useState(false);
  const [controlling, setControlling] = useState(false);
  const [results, setResults] = useState<Array<Record<string, unknown>> | null>(null);
  const pollCancel = useRef(false);
  const importIdRef = useRef<string | null>(null);

  useEffect(() => {
    importIdRef.current = importObj?.id ?? null;
  }, [importObj?.id]);

  const reset = useCallback(() => {
    pollCancel.current = true;
    setImportObj(null);
    setRows([]);
    setDrafts({});
    setSelected(new Set());
    setScanning(false);
    setApproving(false);
    setControlling(false);
    setResults(null);
  }, []);

  useEffect(() => {
    if (!open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const applyImport = useCallback((imp: BackendImport) => {
    const list = imp.rows ?? [];
    setImportObj(imp);
    setRows(list);
    setDrafts((prev) => {
      const next = { ...prev };
      for (const r of list) if (!next[r.id]) next[r.id] = emptyDraft(r);
      return next;
    });
    // Fresh batches default-select eligible rows; held/duplicate rows stay unchecked.
    setSelected((prev) => {
      const eligible = new Set(
        list.filter((r) => r.reviewState === 'eligible' && r.status === 'pending').map((r) => r.id),
      );
      if (eligible.size > 0) return eligible;
      return prev;
    });
    // A server-identified LUMEX category is announced and prefilled so the operator
    // sees exactly what was recognised and can override it. An empty picker and a
    // category the operator has not seen are never silently accepted.
    const suggested = imp.suggestedCategoryId;
    if (suggested != null && !categoryId) {
      const known = categories.find((c) => Number(c.id) === Number(suggested));
      if (known) {
        setCategoryId(String(known.id));
        toast.info(t('tabam.categorySuggested', { name: getLocalized(known.name, lang) }));
      }
    }
  }, [categoryId, categories, lang, t]);

  const refreshImport = useCallback(async () => {
    const id = importIdRef.current;
    if (!id) return;
    try {
      applyImport(await api.adminGetTabAmImport(id));
    } catch {
      // transient poll failure keeps the last authoritative snapshot
    }
  }, [applyImport]);

  // Durable progress: while the run behind this dialog is in a transient state,
  // poll the same import handle — a closed dialog never stops the server-side
  // walk, and reopening re-attaches to the single open staging run.
  useEffect(() => {
    if (!open || !importObj || !inFlight(importObj.status)) return;
    if (importMode(importObj) !== mode) return;
    let stop = false;
    const tick = async () => {
      while (!stop) {
        await new Promise((r) => setTimeout(r, 1200));
        if (stop) return;
        await refreshImport();
      }
    };
    void tick();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, importObj?.id, importObj?.status]);

  /**
   * Bounded poll of a single run handle. A run that never settles has to end in a
   * stated reason on screen, never an open-ended spinner, and the loop stops as soon
   * as the server reports a settled status (see `SETTLED` above).
   */
  const pollImport = useCallback(
    async (started: BackendImport): Promise<BackendImport> => {
      const deadline = Date.now() + 90_000;
      let imp = started;
      while (!pollCancel.current) {
        if (!inFlight(imp.status)) return imp;
        if (Date.now() > deadline) {
          toast.error(`${t('tabam.scanFailed')} (90s)`);
          break;
        }
        await new Promise((r) => setTimeout(r, 1200));
        imp = await api.adminGetTabAmImport(started.id);
      }

      return imp;
    },
    [t],
  );

  const runScan = useCallback(
    async (body: { categoryUrl: string; categoryId?: number }) => {
      pollCancel.current = false;
      setScanning(true);
      setResults(null);
      try {
        const started = await startMutation.mutateAsync(body);
        const imp = await pollImport(started);
        if (pollCancel.current) return;
        if (imp.status === 'failed') {
          const reason = (imp.summary as { reason?: string } | null)?.reason;
          toast.error(reason ?? t('tabam.scanFailed'));
        }
        applyImport(imp);
      } catch (e) {
        toast.error((e as Error)?.message || t('tabam.scanFailed'));
      } finally {
        setScanning(false);
      }
    },
    [applyImport, pollImport, startMutation, t],
  );

  const handleStart = () => {
    if (mode === 'all') {
      void startStaging();
      return;
    }
    if (mode === 'single') {
      const url = productUrl.trim();
      if (!url) {
        toast.error(t('tabam.urlRequired'));
        return;
      }
      setResults(null);
      setScanning(true);
      startSingleMutation
        .mutateAsync({
          productUrl: url,
          categoryId: categoryId ? Number(categoryId) : undefined,
        })
        .then((imp) => applyImport(imp))
        .catch((e: Error) => toast.error(e?.message || t('tabam.error')))
        .finally(() => setScanning(false));
      return;
    }
    const url = categoryUrl.trim();
    if (!url) {
      toast.error(t('tabam.urlRequired'));
      return;
    }
    void runScan({
      categoryUrl: url,
      categoryId: categoryId ? Number(categoryId) : undefined,
    });
  };

  // ---- staging run lifecycle (ALL tab) -------------------------------------
  const startStaging = async () => {
    setResults(null);
    setScanning(true);
    try {
      const imp = await startStagingMutation.mutateAsync(undefined);
      applyImport(imp);
    } catch (e) {
      toast.error((e as Error)?.message || t('tabam.stagingEmpty'));
    } finally {
      setScanning(false);
    }
  };

  const handleControl = async (action: 'pause' | 'resume' | 'cancel' | 'retry') => {
    if (!importObj) return;
    setControlling(true);
    try {
      const out = await controlMutation.mutateAsync({ id: importObj.id, action });
      if (!out.ok) toast.error(t('tabam.refused', { status: out.status }));
      await refreshImport();
    } catch (e) {
      toast.error((e as Error)?.message || t('tabam.error'));
      await refreshImport();
    } finally {
      setControlling(false);
    }
  };

  const handleNextGroup = async () => {
    if (!importObj) return;
    setControlling(true);
    try {
      const out = await controlMutation.mutateAsync({ id: importObj.id, action: 'next' });
      if (!out.ok) {
        toast.error(t('tabam.refused', { status: out.status }));
        return;
      }
      setRows([]);
      setSelected(new Set());
      setResults(null);
      await refreshImport();
    } catch (e) {
      toast.error((e as Error)?.message || t('tabam.error'));
      await refreshImport();
    } finally {
      setControlling(false);
    }
  };

  const handleNext10 = () => {
    // Category mode re-runs the bounded scan; the persistent tabam_seen ledger
    // skips already processed SKUs so the next fresh batch of up to 10 surfaces.
    if (!importObj) return;
    setRows([]);
    setSelected(new Set());
    void runScan({
      categoryUrl,
      categoryId: categoryId ? Number(categoryId) : undefined,
    });
  };

  // Guarded section/pagination discovery over the public category tree: it
  // reconciles declared listing cards against staged rows and stops loudly on a
  // blocked fetch, never fabricating coverage. It spawns no catalog writes.
  const handleDiscover = async () => {
    const url = categoryUrl.trim();
    if (!url) {
      toast.error(t('tabam.urlRequired'));
      return;
    }
    setResults(null);
    setScanning(true);
    pollCancel.current = false;
    try {
      const started = await discoverMutation.mutateAsync({ categoryUrl: url });
      applyImport(started);
      toast.success(t('tabam.discoverStarted'));
      // A discover walk that found nothing is an outcome the operator must be told
      // about: reporting it as a silent success is what made this button look dead.
      const imp = await pollImport(started);
      const sum = (imp.summary ?? {}) as {
        discovered_sections?: number;
        listing_pages?: number;
        cards_seen?: number;
        reason?: string;
      };
      if (imp.status === 'failed') {
        toast.error(sum.reason ?? t('tabam.scanFailed'));
      } else if (!sum.discovered_sections && !sum.cards_seen) {
        toast.error(t('tabam.scanFailed'));
      }
      applyImport(imp);
    } catch (e) {
      toast.error((e as Error)?.message || t('tabam.scanFailed'));
    } finally {
      setScanning(false);
    }
  };

  const patch = (id: string, key: keyof RowDraft, value: string | boolean) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], [key]: value } as RowDraft }));
  };

  // §10: the preview reuses the ONE parent picker of the admin form, so the importer
  // cannot develop its own opinion about which record may host a family.
  const [parentPickerRow, setParentPickerRow] = useState<string | null>(null);
  const pickExistingParent = (rowId: string, candidate: ParentCandidate) => {
    patch(rowId, 'parentProductId', candidate.id);
    patch(rowId, 'parentImportRowId', '');
    patch(
      rowId,
      'parentProductLabel',
      `${getLocalized(candidate.name, lang)} · ${candidate.internalCode} · ${candidate.sku}`,
    );
  };

  const clearExistingParent = (rowId: string) => {
    patch(rowId, 'parentProductId', '');
    patch(rowId, 'parentProductLabel', '');
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelectable = rows.filter((r) => r.reviewState !== 'skipped_match');
  const allChecked =
    allSelectable.length > 0 && allSelectable.every((r) => selected.has(r.id));
  const toggleAll = () => {
    setSelected(allChecked ? new Set() : new Set(allSelectable.map((r) => r.id)));
  };

  // Candidate parents in the batch: standalone/parent rows (no parentSku).
  const parentOptions = useMemo(
    () => rows.filter((r) => !r.parentSku && r.reviewState !== 'skipped_match'),
    [rows],
  );

  const selectedEligible = rows.filter((r) => selected.has(r.id) && r.reviewState !== 'skipped_match');

  // The approve verb must never be inert without explanation: say exactly what is
  // still missing instead of leaving a dead button.
  const unparentedChild = selectedEligible.some((r) => {
    const d = drafts[r.id] ?? emptyDraft(r);
    return Boolean(r.parentSku) && !d.parentImportRowId && !d.parentProductId;
  });
  const previewBlockReason =
    selectedEligible.length === 0
      ? t('tabam.reason.noSelection')
      : !categoryId
        ? t('tabam.reason.noCategory')
        : unparentedChild
          ? t('tabam.reason.parentMissing')
          : null;

  const handleApprove = async () => {
    if (!importObj || selectedEligible.length === 0) return;
    if (!categoryId) {
      toast.error(t('tabam.categoryRequired'));
      return;
    }
    const payload = selectedEligible.map((r) => {
      const d = drafts[r.id] ?? emptyDraft(r);
      const decision: Record<string, unknown> = {
        rowId: Number(r.id),
        sku: d.sku || r.sku || null,
        nameHy: d.nameHy || r.nameHy || null,
        nameRu: d.nameRu || r.nameRu || null,
        descriptionHy: r.descriptionHy || null,
        descriptionRu: r.descriptionRu || null,
        categoryId: Number(categoryId),
        price: d.price || null,
        colorHy: d.colorHy || null,
        images: r.images ?? [],
      };
      if (d.brandId) decision.brandId = Number(d.brandId);
      if (canSeeCost && d.cost) decision.cost = d.cost;
      // An explicit catalogued parent wins over the batch grouping; either one makes
      // the row a variant, nothing is attached without an operator decision (§10).
      if (d.parentProductId) {
        decision.parentProductId = Number(d.parentProductId);
        if (d.confirmActiveParent) decision.confirmActiveParent = true;
      } else if (d.parentImportRowId) {
        decision.parentImportRowId = Number(d.parentImportRowId);
        if (d.confirmActiveParent) decision.confirmActiveParent = true;
      }
      return decision;
    });

    setApproving(true);
    try {
      const res = await approveMutation.mutateAsync({ id: importObj.id, rows: payload });
      setResults(res.results);
      const created = res.results.filter(
        (o) => o.status === 'created' || o.status === 'variant_created',
      ).length;
      toast.success(t('tabam.approveSuccess', { count: created }));
      stagingQuery.refetch();
    } catch (e) {
      toast.error((e as Error)?.message || t('tabam.approveFailed'));
    } finally {
      setApproving(false);
    }
  };

  const statusBadge = (row: BackendImportRow) => {
    switch (row.reviewState) {
      case 'skipped_match':
        return <Tone kind="muted">{t('tabam.stateMatch')}</Tone>;
      case 'needs_review':
        return <Tone kind="warn">{t('tabam.stateReview')}</Tone>;
      default:
        return <Tone kind="ok">{t('tabam.stateEligible')}</Tone>;
    }
  };

  const st = stagingQuery.data;
  const run = importObj?.progress;
  const showControls = Boolean(importObj) && isStaging(importObj) && mode === 'all';
  const attachable = Boolean(importObj) && importMode(importObj) === mode;

  // A finished discovery walk is reported with the exact counters and the exact
  // reason the source stopped, instead of being rendered as a bare success.
  const discover = (importObj?.summary ?? {}) as {
    discovered_sections?: number;
    listing_pages?: number;
    cards_seen?: number;
    stop_reason?: string;
  };
  const discoverAttached =
    Boolean(importObj) && attachable && importObj?.progress?.mode === 'discover';
  const discoverDone = discoverAttached && !inFlight(importObj?.status);

  const modeTabs: Array<{ id: Mode; label: string }> = [
    { id: 'all', label: t('tabam.modeAll') },
    { id: 'category', label: t('tabam.modeCategory') },
    { id: 'single', label: t('tabam.modeSingle') },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent fullScreenMobile width="2xl">
        <DialogHeader>
          <DialogTitle>{t('tabam.title')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="inline-flex rounded-control border border-border-subtle bg-surface-muted p-1" role="tablist">
            {modeTabs.map((mt) => (
              <button
                key={mt.id}
                type="button"
                role="tab"
                aria-selected={mode === mt.id}
                onClick={() => setMode(mt.id)}
                className={`rounded-control px-3 py-1.5 text-small transition-colors ${
                  mode === mt.id ? 'bg-surface font-medium text-ink' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {mt.label}
              </button>
            ))}
          </div>

          {!results && (
            <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted p-4">
              {mode === 'all' && (
                <div className="space-y-3">
                  {st ? (
                    <>
                      <div className="grid grid-cols-2 gap-2 text-caption sm:grid-cols-4">
                        <Metric label={t('tabam.staging.retained')} value={st.rowsRetained} />
                        <Metric label={t('tabam.staging.candidates')} value={st.candidates} />
                        <Metric label={t('tabam.staging.held')} value={st.held} />
                        <Metric label={t('tabam.staging.existing')} value={st.existing} />
                        <Metric label={t('tabam.staging.pages')} value={st.listingPages} />
                        <Metric label={t('tabam.staging.declared')} value={st.declaredCards} />
                        <Metric label={t('tabam.staging.dbMatches')} value={st.dbMatches} />
                        <Metric label={t('tabam.staging.noUrl')} value={st.noDetailUrl} />
                      </div>
                      {Object.keys(st.collidingTabCodes).length > 0 && (
                        <p className="text-caption text-status-warning-fg">
                          {t('tabam.staging.collisions')}:{' '}
                          <span className="font-mono">
                            {Object.keys(st.collidingTabCodes).join(', ')}
                          </span>
                        </p>
                      )}
                      {st.coverage.some((c) => c.gap > 0) && (
                        <details className="text-caption">
                          <summary className="cursor-pointer text-ink-muted">
                            {t('tabam.staging.coverage')}
                          </summary>
                          <ul className="mt-1 space-y-0.5 font-mono">
                            {st.coverage
                              .filter((c) => c.gap > 0)
                              .map((c) => (
                                <li key={c.section}>
                                  {c.section}: {c.stagedRows}/{c.declaredCards}
                                  {t('tabam.staging.gap')} {c.gap}
                                </li>
                              ))}
                          </ul>
                        </details>
                      )}
                    </>
                  ) : stagingQuery.isError ? (
                    <p className="text-caption text-status-danger">
                      {t('tabam.error')}:{' '}
                      {(stagingQuery.error as Error | null)?.message || t('tabam.stagingEmpty')}
                    </p>
                  ) : (
                    // Loading and empty are different states; claiming the dataset is
                    // empty while the request is still in flight is what read as a dead tab.
                    <p className="flex items-center gap-1.5 text-caption text-ink-muted">
                      <SparkSpinner size={12} />
                      {t('admin.common.loading')}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      onClick={handleStart}
                      disabled={scanning || startStagingMutation.isPending || !st || st.rowsRetained === 0}
                    >
                      {scanning ? <SparkSpinner size={16} /> : <Play className="size-4" />}
                      <span>{importObj ? t('tabam.staging.continue') : t('tabam.staging.start')}</span>
                    </Button>
                    {attachable && inFlight(importObj?.status) && (
                      <p className="text-small text-lime-700">{t('tabam.running')}</p>
                    )}
                  </div>
                </div>
              )}

              {mode === 'category' && (
                <>
                  <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                    <div className="space-y-1">
                      <Label htmlFor="tabam-url">{t('tabam.categoryUrl')}</Label>
                      <Input
                        id="tabam-url"
                        value={categoryUrl}
                        onChange={(e) => setCategoryUrl(e.target.value)}
                        placeholder={TABAM_DEFAULT_URL}
                        className="font-mono text-caption"
                        disabled={scanning}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tabam-category">{t('tabam.category')}</Label>
                      <select
                        id="tabam-category"
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        className="h-11 min-w-48 rounded-control border border-border-subtle bg-surface px-3 text-small"
                        disabled={scanning}
                      >
                        <option value="">{t('tabam.categoryPick')}</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {getLocalized(c.name, lang)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      onClick={handleStart}
                      disabled={scanning || startMutation.isPending}
                    >
                      {scanning ? <SparkSpinner size={16} /> : <Search className="size-4" />}
                      <span>{importObj && attachable ? t('tabam.rescan') : t('tabam.startPreview')}</span>
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => void handleDiscover()}>
                      <Square className="size-4" />
                      <span>{t('tabam.discover')}</span>
                    </Button>
                  </div>
                  <p className="text-caption text-ink-muted">{t('tabam.hint')}</p>
                  {discoverAttached && (
                    <p className="font-mono text-caption text-ink-muted">
                      {t('tabam.category')}: {discover.discovered_sections ?? 0} ·{' '}
                      {t('tabam.staging.pages')}: {discover.listing_pages ?? 0} ·{' '}
                      {t('tabam.staging.declared')}: {discover.cards_seen ?? 0}
                    </p>
                  )}
                  {discoverDone && discover.stop_reason && (
                    <p
                      className={`text-caption ${
                        importObj?.status === 'failed' ? 'text-status-danger' : 'text-ink-muted'
                      }`}
                    >
                      {t('tabam.lastError')}: {discover.stop_reason}
                    </p>
                  )}
                  {scanning && (
                    <p className="text-small text-lime-700">{t('tabam.scanning')}</p>
                  )}
                </>
              )}

              {mode === 'single' && (
                <>
                  <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                    <div className="space-y-1">
                      <Label htmlFor="tabam-product-url">{t('tabam.productUrl')}</Label>
                      <Input
                        id="tabam-product-url"
                        value={productUrl}
                        onChange={(e) => setProductUrl(e.target.value)}
                        placeholder="https://tab.am/…"
                        className="font-mono text-caption"
                        disabled={scanning}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tabam-category-single">{t('tabam.category')}</Label>
                      <select
                        id="tabam-category-single"
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        className="h-11 min-w-48 rounded-control border border-border-subtle bg-surface px-3 text-small"
                        disabled={scanning}
                      >
                        <option value="">{t('tabam.categoryPick')}</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {getLocalized(c.name, lang)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      onClick={handleStart}
                      disabled={scanning || startSingleMutation.isPending}
                    >
                      {scanning ? <SparkSpinner size={16} /> : <Search className="size-4" />}
                      <span>{t('tabam.startPreview')}</span>
                    </Button>
                  </div>
                  <p className="text-caption text-ink-muted">{t('tabam.singleHint')}</p>
                </>
              )}

              {showControls && (
                <div className="space-y-2 border-t border-border-subtle pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {(importObj?.status === 'queued' || importObj?.status === 'processing') && (
                      <Button type="button" variant="secondary" size="sm" disabled={controlling} onClick={() => void handleControl('pause')}>
                        <Pause className="size-4" />
                        <span>{t('tabam.pause')}</span>
                      </Button>
                    )}
                    {importObj?.status === 'paused' && (
                      <Button type="button" variant="secondary" size="sm" disabled={controlling} onClick={() => void handleControl('resume')}>
                        <Play className="size-4" />
                        <span>{t('tabam.resume')}</span>
                      </Button>
                    )}
                    {(importObj?.status === 'failed' || importObj?.status === 'paused' || run?.cancelled) && (
                      <Button type="button" variant="secondary" size="sm" disabled={controlling} onClick={() => void handleControl('retry')}>
                        <RefreshCw className="size-4" />
                        <span>{t('tabam.retry')}</span>
                      </Button>
                    )}
                    {importObj?.status === 'awaiting_approval' && (
                      <Button type="button" variant="secondary" size="sm" disabled={controlling} onClick={() => void handleNextGroup()}>
                        <SkipForward className="size-4" />
                        <span>{t('tabam.nextGroup')}</span>
                      </Button>
                    )}
                    {!['completed', 'cancelled'].includes(importObj?.status ?? '') && (
                      <Button type="button" variant="ghost" size="sm" disabled={controlling} onClick={() => void handleControl('cancel')}>
                        <X className="size-4" />
                        <span>{t('tabam.cancel')}</span>
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-caption">
                    <RunTone status={importObj?.status ?? ''} paused={run?.paused} cancelled={run?.cancelled} />
                    <span className="font-mono text-ink-muted">
                      {t('tabam.groups', { done: run?.groupsDone ?? 0 })}
                      {' · '}
                      {t('tabam.totals', {
                        eligible: run?.eligibleTotal ?? 0,
                        held: run?.heldTotal ?? 0,
                        skipped: run?.skippedTotal ?? 0,
                      })}
                      {' · '}
                      {t('tabam.cursor', { cursor: run?.cursor ?? 0 })}
                    </span>
                  </div>
                  {run?.lastError && (
                    <p className="text-caption text-status-danger">
                      {t('tabam.lastError')}: {run.lastError}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === 'all' && !results && (
            <TabAmStagingTable
              open={open}
              categories={categories}
              brands={brands}
              lang={lang}
              canSeeCost={canSeeCost}
              maxBatch={st?.approvalCap ?? 40}
              markupPercent={st?.markupPercent ?? 40}
              onCatalogChanged={() => void stagingQuery.refetch()}
            />
          )}

          {mode !== 'all' && rows.length === 0 && !scanning && !results && (
            <p className="text-small text-ink-muted">{t('tabam.empty')}</p>
          )}

          {mode !== 'all' && rows.length > 0 && !results && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-small">
                <label className="inline-flex items-center gap-2">
                  <Checkbox checked={allChecked} onCheckedChange={toggleAll} />
                  <span>{t('tabam.selectAll')}</span>
                </label>
                <span className="text-ink-muted">
                  {t('tabam.selectedCount', { count: selectedEligible.length })}
                </span>
              </div>

              <div className="overflow-x-auto rounded-control border border-border-subtle">
                <table className="w-full min-w-[880px] border-collapse text-small">
                  <thead>
                    <tr className="bg-surface-muted text-left text-caption text-ink-muted">
                      <th className="p-2" />
                      <th className="p-2">{t('tabam.col.sku')}</th>
                      <th className="p-2">{t('tabam.col.name')}</th>
                      <th className="p-2">{t('tabam.col.brand')}</th>
                      <th className="p-2">{t('tabam.col.price')}</th>
                      {canSeeCost && <th className="p-2">{t('tabam.col.cost')}</th>}
                      <th className="p-2">{t('tabam.col.parent')}</th>
                      <th className="p-2">{t('tabam.col.state')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const d = drafts[r.id] ?? emptyDraft(r);
                      const isChild = Boolean(r.parentSku);
                      const disabled = r.reviewState === 'skipped_match';
                      const already = r.status === 'created';
                      return (
                        <tr key={r.id} className="border-t border-border-subtle align-top">
                          <td className="p-2">
                            {!disabled && !already && (
                              <Checkbox
                                checked={selected.has(r.id)}
                                onCheckedChange={() => toggle(r.id)}
                              />
                            )}
                          </td>
                          <td className="p-2">
                            <Input
                              value={d.sku}
                              onChange={(e) => patch(r.id, 'sku', e.target.value)}
                              disabled={disabled || already}
                              className="h-9 w-32 font-mono text-caption"
                            />
                            {r.tabCode && (
                              <p className="mt-1 font-mono text-caption text-ink-muted">
                                {t('tabam.code')}: {r.tabCode}
                                {r.batchNo != null && ` · #${r.batchNo}`}
                              </p>
                            )}
                            {already && (
                              <p className="mt-1 font-mono text-caption text-lime-700">
                                {t('tabam.created')} {r.id}
                              </p>
                            )}
                          </td>
                          <td className="p-2">
                            <Input
                              value={d.nameHy}
                              onChange={(e) => patch(r.id, 'nameHy', e.target.value)}
                              disabled={disabled || already}
                              className="h-9"
                              placeholder={t('tabam.nameHy')}
                            />
                            <Input
                              value={d.nameRu}
                              onChange={(e) => patch(r.id, 'nameRu', e.target.value)}
                              disabled={disabled || already}
                              className="mt-1 h-9"
                              placeholder={t('tabam.nameRu')}
                            />
                            {r.sourceRef && (
                              <a
                                href={r.sourceRef}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-1 block max-w-64 truncate text-caption text-ink-muted underline"
                              >
                                {r.sourceRef}
                              </a>
                            )}
                          </td>
                          <td className="p-2">
                            <select
                              value={d.brandId}
                              onChange={(e) => patch(r.id, 'brandId', e.target.value)}
                              disabled={disabled || already}
                              className="h-9 w-full rounded-control border border-border-subtle bg-surface px-2 text-caption"
                            >
                              <option value="">{r.brand || t('tabam.brandNone')}</option>
                              {brands.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <Input
                              value={d.price}
                              onChange={(e) => patch(r.id, 'price', e.target.value)}
                              disabled={disabled || already}
                              inputMode="numeric"
                              className="h-9 w-28 font-sans tabular-nums text-caption"
                            />
                            {r.tabListAmd != null && (
                              <p className="mt-1 text-caption text-ink-muted">
                                {formatAmd(Number(r.tabListAmd))} × {r.markupPercent ?? 40}%
                              </p>
                            )}
                          </td>
                          {canSeeCost && (
                            <td className="p-2">
                              <Input
                                value={d.cost}
                                onChange={(e) => patch(r.id, 'cost', e.target.value)}
                                disabled={disabled || already}
                                inputMode="numeric"
                                className="h-9 w-28 font-sans tabular-nums text-caption"
                              />
                              {r.csvPriceAmd != null && (
                                <p className="mt-1 text-caption text-ink-muted">
                                  {formatAmd(Number(r.csvPriceAmd))}
                                </p>
                              )}
                            </td>
                          )}
                          <td className="p-2">
                            {d.parentProductId ? (
                              <div className="space-y-1">
                                <p className="flex items-start gap-1.5 text-caption text-ink">
                                  <Layers className="mt-0.5 size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                                  <span className="min-w-0 break-words">{d.parentProductLabel}</span>
                                </p>
                                <button
                                  type="button"
                                  onClick={() => clearExistingParent(r.id)}
                                  className="inline-flex items-center gap-1 text-caption text-ink-muted transition-colors hover:text-status-danger"
                                >
                                  <X className="size-3" aria-hidden="true" />
                                  <span>{t('adminExtra.parentRemove')}</span>
                                </button>
                              </div>
                            ) : (
                              <>
                                {isChild ? (
                                  <select
                                    value={d.parentImportRowId}
                                    onChange={(e) => patch(r.id, 'parentImportRowId', e.target.value)}
                                    disabled={disabled || already}
                                    className="h-9 w-full rounded-control border border-border-subtle bg-surface px-2 text-caption"
                                  >
                                    <option value="">{t('tabam.staging.independent')}</option>
                                    {parentOptions
                                      .filter((p) => p.id !== r.id)
                                      .map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.sku}
                                          {p.sku === r.parentSku ? ' ✓' : ''}
                                        </option>
                                      ))}
                                  </select>
                                ) : (
                                  <span className="text-caption text-ink-muted">—</span>
                                )}
                                {/* A suggested grouping is an announcement, never a
                                    selection: it is applied only when confirmed. */}
                                {isChild &&
                                  !d.parentImportRowId &&
                                  parentOptions.some((p) => p.sku === r.parentSku && p.id !== r.id) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const suggested = parentOptions.find(
                                          (p) => p.sku === r.parentSku && p.id !== r.id,
                                        );
                                        if (suggested) patch(r.id, 'parentImportRowId', suggested.id);
                                      }}
                                      className="mt-1 inline-flex items-center gap-1 text-caption font-medium text-lime-700 hover:underline"
                                    >
                                      <Check className="size-3" aria-hidden="true" />
                                      <span>{`${t('tabam.parentConfirmSuggested')}: ${r.parentSku}`}</span>
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  onClick={() => setParentPickerRow(r.id)}
                                  disabled={disabled || already}
                                  className="mt-1 flex items-center gap-1 text-caption font-medium text-lime-700 transition-colors hover:underline disabled:opacity-50"
                                >
                                  <Search className="size-3" aria-hidden="true" />
                                  <span>{t('tabam.parentExisting')}</span>
                                </button>
                              </>
                            )}
                            {(isChild || d.parentProductId) && (
                              <label className="mt-1 inline-flex items-center gap-1 text-caption text-ink-muted">
                                <input
                                  type="checkbox"
                                  checked={d.confirmActiveParent}
                                  onChange={(e) => patch(r.id, 'confirmActiveParent', e.target.checked)}
                                />
                                {t('tabam.confirmParent')}
                              </label>
                            )}
                          </td>
                          <td className="p-2">{statusBadge(r)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-caption text-ink-muted">{t('tabam.editHint')}</p>
            </div>
          )}

          {results && (
            <div className="space-y-2 rounded-control border border-border-subtle bg-surface-muted p-4 text-small">
              <p className="font-medium text-lime-700">{t('tabam.resultsTitle')}</p>
              <ul className="space-y-1 font-mono text-caption">
                {results.map((o, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <ResultIcon status={String(o.status)} />
                    <span>{String(o.sku ?? o.row_id ?? idx)}</span>
                    <span className="text-ink-muted">
                      {o.status === 'created' && o.internal_code
                        ? `${t('tabam.created')} ${String(o.internal_code)}`
                        : o.status === 'variant_created'
                          ? t('tabam.variantCreated')
                          : o.status === 'staged'
                            ? `${t('tabam.staged')}: ${String(o.reason ?? '')}`
                            : o.status === 'skipped_match'
                              ? t('tabam.stateMatch')
                              : `${t('tabam.error')}: ${String(o.error ?? '')}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            <X className="size-4" />
            <span>{results ? t('admin.common.close') : t('admin.common.cancel')}</span>
          </Button>
          {/* ALL mode has no footer approve verb: the staged dataset is approved from
              the table's own sticky action bar, which carries the real selection.
              A second, always-empty Approve here is what read as a dead button. */}
          {mode !== 'all' &&
            (results ? (
              <Button type="button" onClick={handleNext10} disabled={scanning}>
                <RefreshCw className="size-4" />
                <span>{t('tabam.next10')}</span>
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleApprove()}
                disabled={
                  selectedEligible.length === 0 ||
                  approving ||
                  startMutation.isPending ||
                  startStagingMutation.isPending ||
                  !categoryId
                }
              >
                {approving ? <SparkSpinner size={16} /> : <Check className="size-4" />}
                <span>{t('tabam.approve', { count: selectedEligible.length })}</span>
              </Button>
            ))}
          {mode !== 'all' && !results && previewBlockReason && (
            <span className="text-caption text-lumex-warning-text">{previewBlockReason}</span>
          )}
        </DialogFooter>

        {parentPickerRow !== null && (
          <ParentProductPickerDialog
            open
            onOpenChange={(next) => {
              if (!next) setParentPickerRow(null);
            }}
            onSelect={(candidate) => {
              pickExistingParent(parentPickerRow, candidate);
              setParentPickerRow(null);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-control bg-surface px-2.5 py-1.5">
      <p className="text-caption text-ink-muted">{label}</p>
      <p className="font-mono text-small tabular-nums">{value.toLocaleString('en-US')}</p>
    </div>
  );
}

function RunTone({
  status,
  paused,
  cancelled,
}: {
  status: string;
  paused?: boolean;
  cancelled?: boolean;
}) {
  const { t } = useTranslation();
  const kind =
    status === 'failed' || cancelled ? 'warn' : status === 'awaiting_approval' ? 'ok' : 'muted';
  const statusKey = `tabam.status.${status}`;
  const label =
    status === 'paused' || paused
      ? t('tabam.paused')
      : cancelled
        ? t('tabam.cancelled')
        : t(statusKey) !== statusKey
          ? t(statusKey)
          : status;
  return <Tone kind={kind}>{label}</Tone>;
}

function Tone({ kind, children }: { kind: 'ok' | 'warn' | 'muted'; children: React.ReactNode }) {
  const cls =
    kind === 'ok'
      ? 'bg-lime-100 text-lime-800'
      : kind === 'warn'
        ? 'bg-status-warning-bg text-status-warning-fg'
        : 'bg-surface text-ink-muted';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption font-medium ${cls}`}>
      {children}
    </span>
  );
}

function ResultIcon({ status }: { status: string }) {
  if (status === 'created' || status === 'variant_created') {
    return <Sparkles className="size-4 text-lime-700" />;
  }
  if (status === 'error') {
    return <X className="size-4 text-status-danger" />;
  }
  return <Download className="size-4 text-ink-muted" />;
}
