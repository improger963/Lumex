import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Archive,
  Copy,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Square,
  Trash2,
  TicketPercent,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminFilters, type AdminFilterChip } from '../../components/admin/AdminFilters';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { PromotionEditor } from '../../components/admin/promotions/PromotionEditor';
import { Button } from '../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '../../components/ui/tabs';
import {
  useAdminProducts,
  useAdminCreatePromoRule,
  usePromoRules,
} from '../../features/admin';
import {
  useDeletePromotionRule,
  usePromotionAction,
  usePromotionRuleAction,
  useRemoveProductPromotion,
  useSaveProductPromotion,
  type PromotionMember,
} from '../../hooks/admin/useAdminPromotions';
import {
  toPromotionRecord,
  useDeletePromotion as useServerDeletePromotion,
  usePromotionTransition as useServerPromotionTransition,
  useServerPromotions,
} from '../../hooks/admin/useAdminPricing';
import type { PromotionAction as ServerPromotionAction } from '../../services/http/pricing';
import { api } from '../../services/apiClient';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import {
  buildPromotionRecords,
  lifecycleTab,
  type PromotionAction,
  type PromotionKind,
  type PromotionLifecycle,
  type PromotionRecord,
} from '../../lib/promotions';
import { formatAmd, formatCompactDate, formatShortDate, getLocalized } from '../../lib/utils';
import type { AdminProduct, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type PromotionTab = 'all' | 'active' | 'scheduled' | 'finished' | 'drafts';

const TAB_VALUES: PromotionTab[] = [
  'all',
  'active',
  'scheduled',
  'finished',
  'drafts',
];

function lifecycleTone(lifecycle: PromotionLifecycle): StatusPillTone {
  switch (lifecycle) {
    case 'active':
      return 'lime';
    case 'scheduled':
      return 'info';
    case 'paused':
      return 'warning';
    case 'draft':
      return 'info';
    case 'finished':
    case 'archived':
    default:
      return 'neutral';
  }
}

function actionToastKey(action: PromotionAction): string {
  switch (action) {
    case 'pause':
      return 'admin.promotions.toast.paused';
    case 'resume':
      return 'admin.promotions.toast.resumed';
    case 'finish':
      return 'admin.promotions.toast.finished';
    case 'archive':
      return 'admin.promotions.toast.archived';
    case 'restore':
      return 'admin.promotions.toast.restored';
    default:
      return 'admin.promotions.toast.saved';
  }
}

export function PromotionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;

  // A promotion crossing its end date must disappear from badges and prices
  // without a reload; re-derive the read model when the tab regains focus.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const timer = window.setInterval(tick, 30_000);
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
    };
  }, []);

  const tabParam = (searchParams.get('tab') ?? 'all') as PromotionTab;
  const tab: PromotionTab = TAB_VALUES.includes(tabParam) ? tabParam : 'all';
  const kindFilter = (searchParams.get('kind') ?? 'all') as
    | 'all'
    | PromotionKind;
  const qParam = searchParams.get('q') ?? '';
  const productFilter = searchParams.get('product') ?? '';
  const isCreating = searchParams.get('new') === '1';
  const editId = searchParams.get('edit') ?? '';

  const [searchInput, setSearchInput] = useState(qParam);
  const [deleteTarget, setDeleteTarget] = useState<PromotionRecord | null>(null);

  const productsQuery = useAdminProducts({ pageSize: 1000, status: 'all' });
  const rulesQuery = usePromoRules();
  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();

  const saveProductMutation = useSaveProductPromotion();
  const createRuleMutation = useAdminCreatePromoRule();
  const productActionMutation = usePromotionAction();
  const ruleActionMutation = usePromotionRuleAction();
  const removeProductsMutation = useRemoveProductPromotion();
  const deleteRuleMutation = useDeletePromotionRule();

  // V5 §37: the SAME «Ակցիաներ և զեղչեր» destination becomes authoritative in
  // backend mode. These are dormant in demo mode (query disabled, mutations only
  // ever fired from the `isBackend` branches below), so nothing here competes
  // with the existing product/promo-rule flow — one destination, no duplicates.
  const isBackend = api.pricingApi.isBackend();
  const serverPromotionsQuery = useServerPromotions();
  const serverTransitionMutation = useServerPromotionTransition();
  const serverDeleteMutation = useServerDeletePromotion();

  const products = productsQuery.data?.items ?? [];
  const rules = rulesQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const brands = brandsQuery.data ?? [];

  const productById = useMemo(() => {
    const map = new Map<string, AdminProduct>();
    for (const product of products) map.set(product.id, product);
    return map;
  }, [products]);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const category of categories) {
      map.set(category.id, getLocalized(category.name, lang));
    }
    return map;
  }, [categories, lang]);

  const brandNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const brand of brands) map.set(brand.id, brand.name);
    return map;
  }, [brands]);

  const { records: demoRecords, conflicts: demoConflicts } = useMemo(
    () => buildPromotionRecords({ products, rules, nowMs }),
    [products, rules, nowMs],
  );

  // Authoritative rows come straight from the engine's own lifecycle/benefit —
  // the browser never re-derives prices (§36). Demo rows are untouched.
  const serverRecords = useMemo(
    () => (serverPromotionsQuery.data?.items ?? []).map(toPromotionRecord),
    [serverPromotionsQuery.data],
  );
  const records = isBackend ? serverRecords : demoRecords;
  const conflicts = isBackend ? [] : demoConflicts;

  const describeRecord = useMemo(() => {
    return (record: PromotionRecord): string => {
      if (record.name && (record.name.hy || record.name.ru)) {
        return getLocalized(record.name, lang);
      }
      if (record.kind !== 'product') {
        const targetName =
          record.kind === 'category'
            ? categoryNameById.get(record.targetId ?? '')
            : brandNameById.get(record.targetId ?? '');
        if (targetName) {
          return `${t(`admin.promotions.kind.${record.kind}`)} · ${targetName}`;
        }
      }
      if (record.products[0]) {
        return getLocalized(record.products[0].name, lang);
      }
      return t('admin.promotions.unnamed');
    };
  }, [lang, categoryNameById, brandNameById, t]);

  const filteredRecords = useMemo(() => {
    const query = qParam.trim().toLowerCase();
    return records.filter((record) => {
      if (tab !== 'all' && lifecycleTab(record.lifecycle) !== tab) return false;
      if (kindFilter !== 'all' && record.kind !== kindFilter) return false;
      if (productFilter && !record.productIds.includes(productFilter)) {
        return false;
      }
      if (!query) return true;
      const label = describeRecord(record).toLowerCase();
      if (label.includes(query)) return true;
      if (record.kind !== 'product') {
        const target =
          record.kind === 'category'
            ? categoryNameById.get(record.targetId ?? '')
            : brandNameById.get(record.targetId ?? '');
        if (target && target.toLowerCase().includes(query)) return true;
      }
      return record.products.some((row) =>
        getLocalized(row.name, lang).toLowerCase().includes(query),
      );
    });
  }, [
    records,
    tab,
    kindFilter,
    productFilter,
    qParam,
    describeRecord,
    categoryNameById,
    brandNameById,
    lang,
  ]);

  const stats = useMemo(() => {
    const active = records.filter((record) => record.lifecycle === 'active');
    const scheduled = records.filter(
      (record) => record.lifecycle === 'scheduled',
    );
    const expiring = active.filter((record) => {
      const endsMs = record.discount.endsAt
        ? Date.parse(record.discount.endsAt)
        : NaN;
      return (
        Number.isFinite(endsMs) &&
        endsMs >= nowMs &&
        endsMs <= nowMs + 7 * 86_400_000
      );
    });
    return {
      active: active.length,
      scheduled: scheduled.length,
      expiring: expiring.length,
      conflicts: conflicts.length,
    };
  }, [records, conflicts, nowMs]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed === qParam) return;
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (trimmed) next.set('q', trimmed);
          else next.delete('q');
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, setSearchParams]);

  const setParam = (key: string, value: string | null) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (!value || value === 'all') next.delete(key);
      else next.set(key, value);
      return next;
    });
  };

  const editingRecord =
    editId && (!isCreating) ? records.find((record) => record.id === editId) ?? null : null;
  const editorOpen = isCreating || Boolean(editingRecord);
  const editorProductIds = productFilter
    ? [productFilter]
    : [];
  const clearEditorParams = () => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete('new');
      next.delete('edit');
      if (productFilter) next.set('product', productFilter);
      else next.delete('product');
      return next;
    });
  };

  /**
   * Campaign members, resolved against the loaded product list. The list can be
   * mid-refetch while the row is still on screen, and an empty result would make
   * a lifecycle action report a change that touched nothing — so the record's own
   * ids and terms are the fallback. Without a cached row the version is unknown,
   * and the API then guards the write with its in-transaction re-check.
   */
  const membersOf = (record: PromotionRecord): PromotionMember[] => {
    const live = record.productIds
      .map((id) => productById.get(id))
      .filter((product): product is AdminProduct => Boolean(product));
    if (live.length === record.productIds.length) return live;
    const resolved = new Set(live.map((product) => product.id));
    return [
      ...live,
      ...record.productIds
        .filter((id) => !resolved.has(id))
        .map((id) => ({ id, discount: record.discount })),
    ];
  };

  const ruleOf = (record: PromotionRecord) =>
    rules.find((rule) => rule.id === record.id);

  const runAction = async (
    record: PromotionRecord,
    action: PromotionAction,
  ) => {
    try {
      if (isBackend) {
        const map: Record<PromotionAction, ServerPromotionAction | null> = {
          activate: 'activate',
          pause: 'pause',
          resume: 'activate',
          finish: 'archive',
          archive: 'archive',
          restore: 'schedule',
        };
        const serverAction = map[action];
        if (!serverAction) {
          toast.error(t('admin.promotions.toast.error'));
          return;
        }
        await serverTransitionMutation.mutateAsync({
          id: record.id,
          action: serverAction,
          expectedVersion: record.version,
        });
        void serverPromotionsQuery.refetch();
        toast.success(t(actionToastKey(action)));
        return;
      }
      if (record.kind === 'product') {
        await productActionMutation.mutateAsync({
          members: membersOf(record),
          action,
        });
      } else {
        const rule = ruleOf(record);
        if (!rule) return;
        await ruleActionMutation.mutateAsync({ rule, action });
      }
      toast.success(t(actionToastKey(action)));
    } catch {
      toast.error(t('admin.promotions.toast.error'));
    }
  };

  const duplicateAsDraft = async (record: PromotionRecord) => {
    if (isBackend) {
      // Authoritative promotions are edited only through the engine API; a
      // client-side duplicate would desync from the server, so it is disabled.
      toast.error(t('admin.promotions.toast.error'));
      return;
    }
    try {
      if (record.kind === 'product') {
        const discount = {
          ...record.discount,
          active: false,
          draft: true,
          archived: false,
          campaignId: `promo-${Date.now()}`,
        };
        await saveProductMutation.mutateAsync({
          members: membersOf(record).map((product) => ({
            id: product.id,
            version: product.version,
          })),
          discount,
        });
      } else {
        await createRuleMutation.mutateAsync({
          targetType: record.kind,
          targetId: record.targetId ?? '',
          discount: {
            ...record.discount,
            active: false,
            draft: true,
            archived: false,
          },
        });
      }
      toast.success(t('admin.promotions.toast.duplicated'));
    } catch {
      toast.error(t('admin.promotions.toast.error'));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      if (isBackend) {
        await serverDeleteMutation.mutateAsync({ id: deleteTarget.id });
        void serverPromotionsQuery.refetch();
      } else if (deleteTarget.kind === 'product') {
        await removeProductsMutation.mutateAsync(deleteTarget.productIds);
      } else {
        await deleteRuleMutation.mutateAsync(deleteTarget.id);
      }
      toast.success(t('admin.promotions.toast.deleted'));
      setDeleteTarget(null);
    } catch {
      toast.error(t('admin.promotions.toast.error'));
    }
  };

  const columns = useMemo<ColumnDef<PromotionRecord>[]>(
    () => [
      {
        id: 'name',
        header: t('admin.promotions.columns.name'),
        cell: ({ row }) => {
          const record = row.original;
          const expiring =
            record.lifecycle === 'active' &&
            record.discount.endsAt &&
            Date.parse(record.discount.endsAt) - nowMs <= 7 * 86_400_000;
          return (
            <div className="min-w-0 space-y-1">
              <span className="block truncate font-semibold text-ink">
                {describeRecord(record)}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
                <span>{t(`admin.promotions.kind.${record.kind}`)}</span>
                <span className="whitespace-nowrap">
                  {t('admin.promotions.productCount', { count: record.productIds.length })}
                </span>
                {record.conflictCount > 0 && (
                  <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-lumex-warning-text">
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                    {t('admin.promotions.conflictBadge', { count: record.conflictCount })}
                  </span>
                )}
                {expiring && (
                  <StatusPill tone="warning">
                    {t('admin.promotions.expiringBadge')}
                  </StatusPill>
                )}
              </span>
            </div>
          );
        },
      },
      {
        id: 'value',
        header: t('admin.promotions.columns.value'),
        cell: ({ row }) => {
          const discount = row.original.discount;
          const representative = row.original.products[0];
          return (
            <div className="space-y-0.5 tabular-nums">
              <span className="block whitespace-nowrap font-semibold text-ink">
                {discount.type === 'percent'
                  ? `-${discount.value}%`
                  : formatAmd(discount.value)}
              </span>
              {discount.type === 'fixed' && representative?.valid && (
                <span className="block whitespace-nowrap text-caption text-ink-muted">
                  ≈ -{representative.discountPercent}%
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'period',
        header: t('admin.promotions.columns.period'),
        cell: ({ row }) => {
          const { startsAt, endsAt } = row.original.discount;
          if (!startsAt && !endsAt) {
            return (
              <span className="text-caption text-ink-muted">
                {t('admin.promotions.noDates')}
              </span>
            );
          }
          return (
            <div className="space-y-0.5 text-caption tabular-nums text-ink-muted">
              {startsAt && (
                <span className="block whitespace-nowrap" title={formatShortDate(startsAt, lang)}>
                  {t('admin.promotions.fromDate', {
                    date: formatCompactDate(startsAt),
                  })}
                </span>
              )}
              {endsAt && (
                <span className="block whitespace-nowrap" title={formatShortDate(endsAt, lang)}>
                  {t('admin.promotions.untilDate', {
                    date: formatCompactDate(endsAt),
                  })}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: t('admin.promotions.columns.status'),
        cell: ({ row }) => (
          <StatusPill tone={lifecycleTone(row.original.lifecycle)} dot>
            {t(`admin.promotions.status.${row.original.lifecycle}`)}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: () => (
          <span className="sr-only">{t('admin.promotions.columns.actions')}</span>
        ),
        cell: ({ row }) => {
          const record = row.original;
          const pending =
            productActionMutation.isPending ||
            ruleActionMutation.isPending ||
            removeProductsMutation.isPending ||
            deleteRuleMutation.isPending;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="[@media(pointer:coarse)]:size-11"
                title={t('admin.promotions.actions.edit')}
                aria-label={t('admin.promotions.actions.edit')}
                disabled={pending}
                onClick={() => setParam('edit', record.id)}
              >
                <Pencil aria-hidden="true" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="[@media(pointer:coarse)]:size-11"
                    />
                  }
                >
                  <MoreHorizontal aria-hidden="true" />
                  <span className="sr-only">
                    {t('admin.promotions.moreActions')}
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {record.lifecycle === 'active' && (
                    <DropdownMenuItem
                      disabled={pending}
                      onClick={() => void runAction(record, 'pause')}
                    >
                      <Pause className="mr-2 size-4" aria-hidden="true" />
                      <span>{t('admin.promotions.actions.pause')}</span>
                    </DropdownMenuItem>
                  )}
                  {record.lifecycle === 'paused' && (
                    <DropdownMenuItem
                      disabled={pending}
                      onClick={() => void runAction(record, 'resume')}
                    >
                      <Play className="mr-2 size-4" aria-hidden="true" />
                      <span>{t('admin.promotions.actions.resume')}</span>
                    </DropdownMenuItem>
                  )}
                  {(record.lifecycle === 'active' ||
                    record.lifecycle === 'scheduled') && (
                    <DropdownMenuItem
                      disabled={pending}
                      onClick={() => void runAction(record, 'finish')}
                    >
                      <Square className="mr-2 size-4" aria-hidden="true" />
                      <span>{t('admin.promotions.actions.finish')}</span>
                    </DropdownMenuItem>
                  )}
                  {record.lifecycle === 'archived' ? (
                    <DropdownMenuItem
                      disabled={pending}
                      onClick={() => void runAction(record, 'restore')}
                    >
                      <RotateCcw className="mr-2 size-4" aria-hidden="true" />
                      <span>{t('admin.promotions.actions.restore')}</span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      disabled={pending}
                      onClick={() => void runAction(record, 'archive')}
                    >
                      <Archive className="mr-2 size-4" aria-hidden="true" />
                      <span>{t('admin.promotions.actions.archive')}</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    disabled={pending}
                    onClick={() => void duplicateAsDraft(record)}
                  >
                    <Copy className="mr-2 size-4" aria-hidden="true" />
                    <span>{t('admin.promotions.actions.duplicate')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={pending}
                    className="text-status-danger focus:text-status-danger"
                    onClick={() => setDeleteTarget(record)}
                  >
                    <Trash2 className="mr-2 size-4" aria-hidden="true" />
                    <span>{t('admin.promotions.actions.delete')}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    // The action handlers close over the latest mutation objects; rebuilding the
    // columns on those changes keeps the buttons accurate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      t,
      lang,
      nowMs,
      describeRecord,
      productActionMutation.isPending,
      ruleActionMutation.isPending,
      removeProductsMutation.isPending,
      deleteRuleMutation.isPending,
    ],
  );

  const productFilterProduct = productFilter
    ? productById.get(productFilter)
    : undefined;

  const activeFilterCount = [
    qParam,
    kindFilter !== 'all' ? kindFilter : '',
    productFilter,
  ].filter(Boolean).length;

  const activeFilterChips: AdminFilterChip[] = [];
  if (qParam) {
    activeFilterChips.push({
      key: 'q',
      label: qParam,
      onRemove: () => {
        setSearchInput('');
        setParam('q', null);
      },
    });
  }
  if (kindFilter !== 'all') {
    activeFilterChips.push({
      key: 'kind',
      label: `${t('admin.promotions.kindFilter')}: ${t(`admin.promotions.kind.${kindFilter}`)}`,
      onRemove: () => setParam('kind', 'all'),
    });
  }
  if (productFilter) {
    activeFilterChips.push({
      key: 'product',
      label: `${t('admin.promotions.kind.product')}: ${
        productFilterProduct
          ? getLocalized(productFilterProduct.name, lang)
          : productFilter
      }`,
      onRemove: () => setParam('product', null),
    });
  }

  const resetFilters = () => {
    setSearchInput('');
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete('q');
      next.delete('kind');
      next.delete('product');
      return next;
    });
  };

  const isLoading = isBackend
    ? serverPromotionsQuery.isLoading
    : productsQuery.isLoading || rulesQuery.isLoading;
  const isError = isBackend
    ? serverPromotionsQuery.isError
    : productsQuery.isError || rulesQuery.isError;

  return (
    <AdminPage
      title={t('admin.promotions.title')}
      subtitle={t('admin.promotions.subtitle')}
      actions={
        <Button size="sm" onClick={() => setParam('new', '1')}>
          <Plus className="size-4" aria-hidden="true" />
          <span>{t('admin.promotions.create')}</span>
        </Button>
      }
    >
      {isBackend && (
        <div className="flex items-center gap-2 rounded-control border border-lime-700/30 bg-lime-50 px-3 py-2 text-caption text-lime-800">
          <Zap className="size-4 shrink-0" aria-hidden="true" />
          <span>{t('admin.promotions.authoritativeNote')}</span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: t('admin.promotions.stats.activeLabel'), value: stats.active },
          {
            label: t('admin.promotions.stats.scheduledLabel'),
            value: stats.scheduled,
          },
          {
            label: t('admin.promotions.stats.expiringLabel'),
            value: stats.expiring,
          },
          {
            label: t('admin.promotions.stats.conflictsLabel'),
            value: stats.conflicts,
          },
        ].map((card) => (
          <div
            key={card.label}
            className="min-w-0 rounded-card border border-border-subtle bg-surface p-4 shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:-translate-y-0.5 hover:shadow-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          >
            <p className="truncate text-caption text-ink-muted">{card.label}</p>
            <p className="mt-1 font-heading text-h4 font-bold tabular-nums text-ink">
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <Tabs value={tab} onValueChange={(value) => setParam('tab', String(value))}>
        <TabsList className="w-full max-w-full overflow-x-auto sm:w-fit">
          {TAB_VALUES.map((value) => (
            <TabsTrigger key={value} value={value}>
              {t(`admin.promotions.tabs.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <AdminFilters
        activeCount={activeFilterCount}
        activeFilters={activeFilterChips}
        onReset={resetFilters}
        search={
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={t('admin.promotions.searchPlaceholder')}
              aria-label={t('admin.promotions.searchPlaceholder')}
              className="h-11 pl-9 sm:h-10"
            />
          </div>
        }
        filters={
          <select
            value={kindFilter}
            onChange={(event) => setParam('kind', event.target.value)}
            aria-label={t('admin.promotions.kindFilter')}
            className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 sm:h-10 sm:w-auto sm:text-small"
          >
            <option value="all">{t('admin.promotions.kindFilterAll')}</option>
            <option value="product">{t('admin.promotions.kind.product')}</option>
            <option value="category">{t('admin.promotions.kind.category')}</option>
            <option value="brand">{t('admin.promotions.kind.brand')}</option>
          </select>
        }
        actions={
          <p className="text-caption text-ink-muted" role="status">
            {t('admin.promotions.resultCount', { count: filteredRecords.length })}
          </p>
        }
      />

      {isError ? (
        <EmptyStateAdmin
          title={t('common.error')}
          description={t('common.errorDescription')}
          action={
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                void productsQuery.refetch();
                void rulesQuery.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          }
        />
      ) : (
        <DataTable
          data={filteredRecords}
          columns={columns}
          getRowId={(record) => record.id}
          isLoading={isLoading}
          isFetching={
            isBackend
              ? serverPromotionsQuery.isFetching
              : productsQuery.isFetching || rulesQuery.isFetching
          }
          emptyState={
            <EmptyStateAdmin
              title={t('admin.promotions.empty.title')}
              description={t('admin.promotions.empty.description')}
              action={
                <Button size="sm" onClick={() => setParam('new', '1')}>
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t('admin.promotions.create')}</span>
                </Button>
              }
            />
          }
          maxHeightClassName="max-h-[640px]"
        />
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-card border border-border-subtle bg-surface p-4 shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-lime-700/40 hover:shadow-2 motion-reduce:transition-none">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-control bg-lime-50 text-lime-700">
              <TicketPercent className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="font-heading text-h4 font-bold text-ink">
                {t('admin.promotions.couponsTitle')}
              </h2>
              <p className="text-small text-ink-muted">
                {t('admin.promotions.couponsDescription')}
              </p>
              <Link
                to="/admin/coupons"
                className="inline-flex min-h-11 items-center text-small font-semibold text-lime-700 hover:underline"
              >
                {t('admin.promotions.couponsCta')}
              </Link>
            </div>
          </div>
        </div>
        <div className="rounded-card border border-border-subtle bg-surface p-4 shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-border-strong hover:shadow-2 motion-reduce:transition-none">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-control bg-surface-muted text-ink-muted">
              <AlertTriangle className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="font-heading text-h4 font-bold text-ink">
                {t('admin.promotions.wholesaleTitle')}
              </h2>
              <p className="text-small text-ink-muted">
                {t('admin.promotions.wholesaleDescription')}
              </p>
              <Link
                to="/admin/settings"
                className="inline-flex min-h-11 items-center text-small font-semibold text-lime-700 hover:underline"
              >
                {t('admin.promotions.wholesaleCta')}
              </Link>
            </div>
          </div>
        </div>
      </div>

      <PromotionEditor
        open={editorOpen}
        onOpenChange={(next) => {
          if (!next) clearEditorParams();
        }}
        record={editingRecord}
        initialProductIds={editorProductIds}
        products={products}
        records={records}
        categories={categories}
        brands={brands}
        recordLabel={describeRecord}
        onSaved={() => {
          void productsQuery.refetch();
          void rulesQuery.refetch();
          void serverPromotionsQuery.refetch();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        variant="destructive"
        title={t('admin.promotions.delete.title')}
        description={t('admin.promotions.delete.description', {
          count: deleteTarget?.productIds.length ?? 0,
        })}
        confirmLabel={t('admin.promotions.actions.delete')}
        loading={removeProductsMutation.isPending || deleteRuleMutation.isPending}
        onConfirm={() => void confirmDelete()}
      />
    </AdminPage>
  );
}
