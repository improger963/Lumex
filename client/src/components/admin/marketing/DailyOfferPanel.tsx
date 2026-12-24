import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Archive, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '../ConfirmDialog';
import { DataTable } from '../DataTable';
import { EmptyStateAdmin } from '../EmptyStateAdmin';
import { StatusPill, type StatusPillTone } from '../StatusPill';
import { Button } from '../../ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { useAdminProducts } from '../../../features/admin';
import { ContentRecordEditor } from '../content/ContentRecordEditor';
import { SINGLETON_CONTENT_KEYS } from '../../../lib/contentRules';
import { can } from '../../../lib/permissions';
import {
  useDailyOfferTransition,
  useDeleteDailyOffer,
  useSaveDailyOffer,
  useServerDailyOffers,
} from '../../../hooks/admin/useAdminPricing';
import type { BackendPromotion } from '../../../services/http/pricing';
import { ApiError, type AdminProduct, type Locale } from '../../../services/types';
import {
  fromYerevanInputValue,
  toYerevanInputValue,
  validateWindow,
} from '../../../lib/armeniaTime';
import { formatAmd, formatCompactDate, formatShortDate, getLocalized } from '../../../lib/utils';
import { useUiStore } from '../../../store/uiStore';
import { useAuthStore } from '../../../store/authStore';

/**
 * Phase 04 §6 — the single authoritative Daily Offer editor.
 *
 * A daily offer is NOT a second entity: it is a unified promotion flagged
 * `is_daily_offer` (one sellable target, one line benefit, forward-looking
 * window of at most 7 days) authored through the same commercial engine as
 * every other promotion. This panel is the only place the commercial record
 * is created or edited; the CMS daily-offer content record keeps only the
 * presentation settings (mode, heading, CTA, countdown) and never stores a
 * price. Expired offers are shown truthfully and never auto-renew.
 */

type BenefitMode = 'percent' | 'salePrice';
type SellableKind = 'product' | 'variant';
type OfferStatus = 'draft' | 'active' | 'scheduled';

type EditorState = {
  id: string | null;
  version: number | null;
  sellableKind: SellableKind;
  productId: string;
  variantId: string;
  benefitMode: BenefitMode;
  percent: string;
  salePrice: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  status: OfferStatus;
};

function emptyEditor(): EditorState {
  return {
    id: null,
    version: null,
    sellableKind: 'product',
    productId: '',
    variantId: '',
    benefitMode: 'percent',
    percent: '10',
    salePrice: '',
    title: '',
    description: '',
    startsAt: '',
    endsAt: '',
    status: 'draft',
  };
}

function editorFromRecord(record: BackendPromotion, lang: Locale): EditorState {
  const target = record.targets[0];
  const benefit = record.benefits[0];
  return {
    id: record.id,
    version: record.version,
    sellableKind: target?.type === 'variant' ? 'variant' : 'product',
    productId: target?.type === 'product' && target.id != null ? String(target.id) : '',
    variantId: target?.type === 'variant' && target.id != null ? String(target.id) : '',
    benefitMode: benefit?.salePrice != null ? 'salePrice' : 'percent',
    percent: benefit?.percent != null ? String(benefit.percent) : '10',
    salePrice: benefit?.salePrice != null ? String(benefit.salePrice) : '',
    title: localizedCopy(record.title, lang),
    description: localizedCopy(record.description, lang),
    startsAt: toYerevanInputValue(record.startsAt ?? undefined),
    endsAt: toYerevanInputValue(record.endsAt ?? undefined),
    status:
      record.status === 'active' || record.status === 'scheduled'
        ? record.status
        : 'draft',
  };
}

/** Daily-offer copy is a plain locale map (single-locale authoring, §20). */
function localizedCopy(
  copy: Record<string, string> | null | undefined,
  lang: Locale,
): string {
  if (!copy) return '';
  return copy[lang] ?? copy.hy ?? copy.ru ?? Object.values(copy)[0] ?? '';
}

/** The server already resolved the window-derived status; display it as-is. */
function offerStatusKey(effectiveStatus: string): string {
  // `expired` is the window-derived end state; the promotions status map has
  // no separate expired label, so the truthful "finished" wording is reused.
  if (effectiveStatus === 'expired') return 'admin.promotions.status.finished';
  return `admin.promotions.status.${effectiveStatus}`;
}

function offerStatusTone(effectiveStatus: string): StatusPillTone {
  switch (effectiveStatus) {
    case 'active':
      return 'lime';
    case 'scheduled':
      return 'info';
    case 'paused':
      return 'warning';
    default:
      return 'neutral';
  }
}

function errorToast(err: unknown, fallback: string): void {
  // Honest failures: the server's own message explains the eligibility or
  // window conflict instead of a generic "saved" or "try again" (§33/§20).
  toast.error(err instanceof ApiError && err.message ? err.message : fallback);
}

export function DailyOfferPanel() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);

  const offersQuery = useServerDailyOffers();
  const productsQuery = useAdminProducts({ pageSize: 1000, status: 'all' });
  const saveMutation = useSaveDailyOffer();
  const transitionMutation = useDailyOfferTransition();
  const deleteMutation = useDeleteDailyOffer();

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackendPromotion | null>(null);

  const products = productsQuery.data?.items ?? [];

  const productById = useMemo(() => {
    const map = new Map<string, AdminProduct>();
    for (const product of products) map.set(product.id, product);
    return map;
  }, [products]);

  const variantLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const product of products) {
      for (const variant of product.variants ?? []) {
        map.set(variant.id, getLocalized(variant.label, lang));
      }
    }
    return map;
  }, [products, lang]);

  const offers = offersQuery.data?.items ?? [];

  const describeSellable = (offer: BackendPromotion): string => {
    const target = offer.targets[0];
    if (!target || target.id == null) return t('admin.marketing.dailyOffer.unnamed');
    if (target.type === 'variant') {
      const variantLabel = variantLabelById.get(String(target.id));
      return variantLabel
        ? `${variantLabel}`
        : `#${target.id}`;
    }
    const product = productById.get(String(target.id));
    return product ? getLocalized(product.name, lang) : `#${target.id}`;
  };

  const openCreate = () => {
    setErrorKey(null);
    setEditor(emptyEditor());
  };

  const openEdit = (offer: BackendPromotion) => {
    setErrorKey(null);
    setEditor(editorFromRecord(offer, lang));
  };

  const submit = async () => {
    if (!editor) return;
    setErrorKey(null);

    const sellableId =
      editor.sellableKind === 'product' ? editor.productId : editor.variantId;
    if (!sellableId) {
      setErrorKey(
        editor.sellableKind === 'variant'
          ? 'admin.marketing.dailyOffer.editor.errors.variant'
          : 'admin.marketing.dailyOffer.editor.errors.sellable',
      );
      return;
    }

    const startsIso = fromYerevanInputValue(editor.startsAt);
    const endsIso = fromYerevanInputValue(editor.endsAt);
    if (!startsIso || !endsIso || validateWindow(startsIso, endsIso)) {
      setErrorKey('admin.marketing.dailyOffer.editor.errors.window');
      return;
    }

    let benefit: { percent?: number; salePrice?: number } | null = null;
    if (editor.benefitMode === 'percent') {
      const percent = Number(editor.percent);
      if (!Number.isInteger(percent) || percent < 1 || percent > 99) {
        setErrorKey('admin.marketing.dailyOffer.editor.errors.benefit');
        return;
      }
      benefit = { percent };
    } else {
      const salePrice = Number(editor.salePrice);
      if (!Number.isFinite(salePrice) || salePrice <= 0) {
        setErrorKey('admin.marketing.dailyOffer.editor.errors.benefit');
        return;
      }
      benefit = { salePrice };
    }

    if (!editor.title.trim()) {
      setErrorKey('admin.marketing.dailyOffer.editor.errors.title');
      return;
    }
    if (!editor.description.trim()) {
      setErrorKey('admin.marketing.dailyOffer.editor.errors.description');
      return;
    }

    try {
      await saveMutation.mutateAsync({
        id: editor.id ?? undefined,
        payload: {
          sellableType: editor.sellableKind,
          sellableId,
          startsAt: startsIso,
          endsAt: endsIso,
          title: editor.title.trim(),
          description: editor.description.trim(),
          status: editor.status,
          ...benefit,
          ...(editor.id && editor.version != null
            ? { expectedVersion: editor.version }
            : {}),
        },
      });
      void offersQuery.refetch();
      toast.success(t('admin.marketing.dailyOffer.toast.saved'));
      setEditor(null);
    } catch (err) {
      errorToast(err, t('admin.marketing.dailyOffer.toast.error'));
    }
  };

  const runTransition = async (
    offer: BackendPromotion,
    action: 'schedule' | 'activate' | 'pause' | 'archive',
  ) => {
    try {
      await transitionMutation.mutateAsync({
        id: offer.id,
        action,
        expectedVersion: offer.version,
      });
      void offersQuery.refetch();
      toast.success(t('admin.marketing.dailyOffer.toast.transitioned'));
    } catch (err) {
      errorToast(err, t('admin.marketing.dailyOffer.toast.error'));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync({ id: deleteTarget.id });
      void offersQuery.refetch();
      toast.success(t('admin.marketing.dailyOffer.toast.deleted'));
      setDeleteTarget(null);
    } catch (err) {
      errorToast(err, t('admin.marketing.dailyOffer.toast.error'));
    }
  };

  const columns = useMemo<ColumnDef<BackendPromotion>[]>(
    () => [
      {
        id: 'name',
        header: t('admin.marketing.dailyOffer.columns.name'),
        cell: ({ row }) => (
          <div className="min-w-0 space-y-0.5">
            <span className="block truncate font-semibold text-ink">
              {localizedCopy(row.original.title, lang) ||
                t('admin.marketing.dailyOffer.unnamed')}
            </span>
            {row.original.reference && (
              <span className="block font-mono text-micro text-ink-muted">
                {row.original.reference}
              </span>
            )}
          </div>
        ),
      },
      {
        id: 'sellable',
        header: t('admin.marketing.dailyOffer.columns.sellable'),
        cell: ({ row }) => (
          <span className="block max-w-56 truncate text-small text-ink">
            {describeSellable(row.original)}
          </span>
        ),
      },
      {
        id: 'benefit',
        header: t('admin.marketing.dailyOffer.columns.benefit'),
        cell: ({ row }) => {
          const benefit = row.original.benefits[0];
          const target = row.original.targets[0];
          const product =
            target?.type === 'product' && target.id != null
              ? productById.get(String(target.id))
              : undefined;
          return (
            <div className="space-y-0.5 tabular-nums">
              <span className="block whitespace-nowrap font-semibold text-ink">
                {benefit?.percent != null
                  ? t('admin.marketing.dailyOffer.benefitPercent', {
                      percent: benefit.percent,
                    })
                  : benefit?.salePrice != null
                    ? formatAmd(benefit.salePrice)
                    : '—'}
              </span>
              {/* The engine-resolved discount, never a recomputed coefficient. */}
              {product?.discountPercent != null && product.discountPercent > 0 && (
                <span className="block whitespace-nowrap text-caption text-ink-muted">
                  ≈ −{Math.round(product.discountPercent)}%
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'period',
        header: t('admin.marketing.dailyOffer.columns.period'),
        cell: ({ row }) => {
          const { startsAt, endsAt } = row.original;
          if (!startsAt || !endsAt) {
            return <span className="text-caption text-ink-muted">—</span>;
          }
          return (
            <div className="space-y-0.5 text-caption tabular-nums text-ink-muted">
              <span className="block whitespace-nowrap" title={formatShortDate(startsAt, lang)}>
                {formatCompactDate(startsAt)}
              </span>
              <span className="block whitespace-nowrap" title={formatShortDate(endsAt, lang)}>
                {formatCompactDate(endsAt)}
              </span>
            </div>
          );
        },
      },
      {
        id: 'status',
        header: t('admin.marketing.dailyOffer.columns.status'),
        cell: ({ row }) => (
          <StatusPill tone={offerStatusTone(row.original.effectiveStatus)} dot>
            {t(offerStatusKey(row.original.effectiveStatus))}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: () => (
          <span className="sr-only">{t('admin.marketing.dailyOffer.columns.actions')}</span>
        ),
        cell: ({ row }) => {
          const offer = row.original;
          const pending =
            transitionMutation.isPending || deleteMutation.isPending;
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
                onClick={() => openEdit(offer)}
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
                  {offer.effectiveStatus === 'active' && (
                    <DropdownMenuItem
                      disabled={pending}
                      onClick={() => void runTransition(offer, 'pause')}
                    >
                      <Pause className="mr-2 size-4" aria-hidden="true" />
                      <span>{t('admin.promotions.actions.pause')}</span>
                    </DropdownMenuItem>
                  )}
                  {offer.effectiveStatus !== 'active' &&
                    offer.effectiveStatus !== 'archived' && (
                      <DropdownMenuItem
                        disabled={pending}
                        onClick={() => void runTransition(offer, 'activate')}
                      >
                        <Play className="mr-2 size-4" aria-hidden="true" />
                        <span>{t('admin.promotions.actions.resume')}</span>
                      </DropdownMenuItem>
                    )}
                  {offer.effectiveStatus !== 'archived' && (
                    <DropdownMenuItem
                      disabled={pending}
                      onClick={() => void runTransition(offer, 'archive')}
                    >
                      <Archive className="mr-2 size-4" aria-hidden="true" />
                      <span>{t('admin.promotions.actions.archive')}</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={pending}
                    className="text-status-danger focus:text-status-danger"
                    onClick={() => setDeleteTarget(offer)}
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
    // Handlers close over the latest mutation state; rebuild on those changes
    // so disabled flags and pending states stay accurate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      t,
      lang,
      productById,
      variantLabelById,
      transitionMutation.isPending,
      deleteMutation.isPending,
    ],
  );

  const editorProducts = products;
  const editorVariants = useMemo(() => {
    if (!editor || editor.sellableKind !== 'variant') return [];
    const product = productById.get(editor.productId);
    return product?.variants ?? [];
  }, [editor, productById]);

  const selectClassName =
    'h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 sm:h-10 sm:text-small';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-lime-700/30 bg-lime-50 px-3 py-2 text-caption text-lime-800">
        <span className="min-w-0">{t('admin.marketing.dailyOffer.note')}</span>
        <Button size="sm" onClick={openCreate}>
          <Plus className="size-4" aria-hidden="true" />
          <span>{t('admin.marketing.dailyOffer.create')}</span>
        </Button>
      </div>

      {offersQuery.isError ? (
        <EmptyStateAdmin
          title={t('common.error')}
          description={t('common.errorDescription')}
          action={
            <Button
              type="button"
              variant="secondary"
              onClick={() => void offersQuery.refetch()}
            >
              {t('common.retry')}
            </Button>
          }
        />
      ) : (
        <DataTable
          data={offers}
          columns={columns}
          getRowId={(offer) => offer.id}
          isLoading={offersQuery.isLoading}
          isFetching={offersQuery.isFetching}
          emptyState={
            <EmptyStateAdmin
              title={t('admin.marketing.dailyOffer.empty.title')}
              description={t('admin.marketing.dailyOffer.empty.description')}
              action={
                <Button size="sm" onClick={openCreate}>
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t('admin.marketing.dailyOffer.create')}</span>
                </Button>
              }
            />
          }
          maxHeightClassName="max-h-[640px]"
        />
      )}

      {can(role, 'content.merchandising') && (
        <ContentRecordEditor
          kind="dailyOffer"
          recordKey={SINGLETON_CONTENT_KEYS.dailyOffer}
          title={t('admin.marketing.dailyOffer.settingsTitle')}
          hintKey="dailyOffer"
        />
      )}

      <Dialog open={editor !== null} onOpenChange={(open) => { if (!open) setEditor(null); }}>
        <DialogContent width="lg" showCloseButton={!saveMutation.isPending} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>
              {editor?.id
                ? t('admin.marketing.dailyOffer.editor.editTitle')
                : t('admin.marketing.dailyOffer.editor.createTitle')}
            </DialogTitle>
          </DialogHeader>
          {editor && (
            <DialogBody className="pt-0">
              <div className="space-y-4">
                <p className="text-caption text-ink-muted">
                  {t('admin.marketing.dailyOffer.editor.description')}
                </p>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="offer-sellable-kind">
                      {t('admin.marketing.dailyOffer.editor.sellableType')}
                    </Label>
                    <select
                      id="offer-sellable-kind"
                      className={selectClassName}
                      value={editor.sellableKind}
                      onChange={(event) =>
                        setEditor({
                          ...editor,
                          sellableKind: event.target.value as SellableKind,
                          variantId: '',
                        })
                      }
                    >
                      <option value="product">
                        {t('admin.marketing.dailyOffer.editor.typeProduct')}
                      </option>
                      <option value="variant">
                        {t('admin.marketing.dailyOffer.editor.typeVariant')}
                      </option>
                    </select>
                  </div>
                  {editor.sellableKind === 'product' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="offer-product">
                        {t('admin.marketing.dailyOffer.editor.productLabel')}
                      </Label>
                      <select
                        id="offer-product"
                        className={selectClassName}
                        value={editor.productId}
                        onChange={(event) =>
                          setEditor({ ...editor, productId: event.target.value, variantId: '' })
                        }
                      >
                        <option value="">
                          {t('admin.marketing.dailyOffer.editor.pickProduct')}
                        </option>
                        {editorProducts.map((product) => (
                          <option key={product.id} value={product.id}>
                            {getLocalized(product.name, lang)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="offer-product-for-variant">
                        {t('admin.marketing.dailyOffer.editor.productLabel')}
                      </Label>
                      <select
                        id="offer-product-for-variant"
                        className={selectClassName}
                        value={editor.productId}
                        onChange={(event) =>
                          setEditor({ ...editor, productId: event.target.value, variantId: '' })
                        }
                      >
                        <option value="">
                          {t('admin.marketing.dailyOffer.editor.pickProduct')}
                        </option>
                        {editorProducts.map((product) => (
                          <option key={product.id} value={product.id}>
                            {getLocalized(product.name, lang)}
                          </option>
                        ))}
                      </select>
                      <Label htmlFor="offer-variant">
                        {t('admin.marketing.dailyOffer.editor.variantLabel')}
                      </Label>
                      <select
                        id="offer-variant"
                        className={selectClassName}
                        value={editor.variantId}
                        onChange={(event) =>
                          setEditor({ ...editor, variantId: event.target.value })
                        }
                        disabled={!editor.productId}
                      >
                        <option value="">
                          {editor.productId
                            ? t('admin.marketing.dailyOffer.editor.pickVariant')
                            : t('admin.marketing.dailyOffer.editor.noVariants')}
                        </option>
                        {editorVariants.map((variant) => (
                          <option key={variant.id} value={variant.id}>
                            {getLocalized(variant.label, lang)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="offer-benefit-mode">
                    {t('admin.marketing.dailyOffer.editor.benefitType')}
                  </Label>
                  <select
                    id="offer-benefit-mode"
                    className={selectClassName}
                    value={editor.benefitMode}
                    onChange={(event) =>
                      setEditor({ ...editor, benefitMode: event.target.value as BenefitMode })
                    }
                  >
                    <option value="percent">
                      {t('admin.marketing.dailyOffer.editor.percentOption')}
                    </option>
                    <option value="salePrice">
                      {t('admin.marketing.dailyOffer.editor.salePriceOption')}
                    </option>
                  </select>
                  {editor.benefitMode === 'percent' ? (
                    <Input
                      id="offer-percent"
                      type="number"
                      min={1}
                      max={99}
                      value={editor.percent}
                      onChange={(event) => setEditor({ ...editor, percent: event.target.value })}
                      aria-label={t('admin.marketing.dailyOffer.editor.percentLabel')}
                      placeholder={t('admin.marketing.dailyOffer.editor.percentLabel')}
                      className="h-11 sm:h-10"
                    />
                  ) : (
                    <Input
                      id="offer-sale-price"
                      type="number"
                      min={1}
                      value={editor.salePrice}
                      onChange={(event) => setEditor({ ...editor, salePrice: event.target.value })}
                      aria-label={t('admin.marketing.dailyOffer.editor.salePriceLabel')}
                      placeholder={t('admin.marketing.dailyOffer.editor.salePriceLabel')}
                      className="h-11 sm:h-10"
                    />
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="offer-starts">
                      {t('admin.marketing.dailyOffer.editor.startLabel')}
                    </Label>
                    <Input
                      id="offer-starts"
                      type="datetime-local"
                      value={editor.startsAt}
                      onChange={(event) => setEditor({ ...editor, startsAt: event.target.value })}
                      className="h-11 sm:h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="offer-ends">
                      {t('admin.marketing.dailyOffer.editor.endLabel')}
                    </Label>
                    <Input
                      id="offer-ends"
                      type="datetime-local"
                      value={editor.endsAt}
                      onChange={(event) => setEditor({ ...editor, endsAt: event.target.value })}
                      className="h-11 sm:h-10"
                    />
                  </div>
                </div>
                <p className="text-caption text-ink-muted">
                  {t('admin.marketing.dailyOffer.windowHint')}
                </p>

                <div className="space-y-1.5">
                  <Label htmlFor="offer-title">
                    {t('admin.marketing.dailyOffer.editor.titleLabel')}
                  </Label>
                  <Input
                    id="offer-title"
                    value={editor.title}
                    onChange={(event) => setEditor({ ...editor, title: event.target.value })}
                    maxLength={180}
                    className="h-11 sm:h-10"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="offer-description">
                    {t('admin.marketing.dailyOffer.editor.descriptionLabel')}
                  </Label>
                  <textarea
                    id="offer-description"
                    value={editor.description}
                    onChange={(event) =>
                      setEditor({ ...editor, description: event.target.value })
                    }
                    maxLength={2000}
                    rows={2}
                    className="w-full rounded-control border border-border-subtle bg-surface px-3 py-2 text-base text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 sm:text-small"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="offer-status">
                    {t('admin.marketing.dailyOffer.editor.statusLabel')}
                  </Label>
                  <select
                    id="offer-status"
                    className={selectClassName}
                    value={editor.status}
                    onChange={(event) =>
                      setEditor({ ...editor, status: event.target.value as OfferStatus })
                    }
                  >
                    <option value="draft">
                      {t('admin.promotions.status.draft')}
                    </option>
                    <option value="scheduled">
                      {t('admin.promotions.status.scheduled')}
                    </option>
                    <option value="active">
                      {t('admin.promotions.status.active')}
                    </option>
                  </select>
                </div>

                {errorKey && (
                  <p
                    role="alert"
                    className="flex items-start gap-2 rounded-control bg-status-danger-soft/60 p-2.5 text-caption text-lumex-error-text"
                  >
                    <span>{t(errorKey)}</span>
                  </p>
                )}
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditor(null)}
              disabled={saveMutation.isPending}
            >
              {t('admin.common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={saveMutation.isPending}
            >
              {t('admin.marketing.dailyOffer.editor.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        variant="destructive"
        title={t('admin.marketing.dailyOffer.delete.title')}
        description={t('admin.marketing.dailyOffer.delete.description')}
        confirmLabel={t('admin.promotions.actions.delete')}
        loading={deleteMutation.isPending}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}