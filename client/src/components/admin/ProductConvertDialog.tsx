import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AlertTriangle, Layers } from 'lucide-react';
import { LumexImage } from '../common/LumexImage';
import { ParentProductPickerDialog, ParentProductSummary } from './ProductParentPicker';
import { StatusPill, type StatusPillTone } from './StatusPill';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Checkbox } from '../ui/checkbox';
import { Skeleton } from '../ui/skeleton';
import { invalidateDomain } from '../../lib/queryKeys';
import { canViewCostPrice } from '../../lib/permissions';
import { cn, formatAmd, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import { ApiError, type AdminProduct, type ConversionPreview, type Locale, type ParentCandidate } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

/**
 * Convert an existing standalone product into a variant of another product (§5).
 *
 * The dialog never confirms on assumptions: the confirm button only enables on a
 * server preview that reports `canConvert`, and the preview is re-read whenever the
 * target changes. What the operator sees is exactly what the action will do — the
 * identity that transfers, the stock that moves, the live references that are
 * re-pointed and the history that is preserved — because all of it comes from the
 * single `ConvertProductToVariant` business action, not from a client-side guess.
 */
export function ProductConvertDialog({
  product,
  onClose,
  onConverted,
}: {
  product: AdminProduct;
  onClose: () => void;
  onConverted?: (parentProductId: string) => void;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  // Acquisition cost is only ever projected for an operator holding products.costPrice;
  // the preview mirrors the server's own permission gate instead of hiding it client-side.
  const canSeeCost = canViewCostPrice(useAuthStore((s) => s.role));
  const queryClient = useQueryClient();
  const [parent, setParent] = useState<ParentCandidate | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmCategory, setConfirmCategory] = useState(false);
  const [preview, setPreview] = useState<ConversionPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A new target invalidates the previous answer outright rather than showing a
  // stale preview next to a fresh selection.
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setError(null);
    setConfirmCategory(false);
    if (!parent) return;
    setLoading(true);
    api
      .adminPreviewConversion(product.id, parent.id)
      .then((answer) => {
        if (!cancelled) setPreview(answer);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : t('common.error'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [parent, product.id, t]);

  const blockers = preview?.blockers ?? [];
  const categoryNeedsConfirm = Boolean(preview?.planned.categoryChanges) && !confirmCategory;
  const canSubmit = Boolean(preview?.canConvert) && !categoryNeedsConfirm && !working && !loading;

  const submit = async () => {
    if (!parent || !preview) return;
    setWorking(true);
    setError(null);
    try {
      const result = await api.adminConvertProductToVariant(
        product.id,
        parent.id,
        preview.planned.categoryChanges ? confirmCategory : false,
      );
      // The conversion moved stock and reparented a sellable: both read models and
      // every catalog projection (admin list, storefront grid, availability, cart)
      // are busted through the one existing domain-invalidation map.
      invalidateDomain(queryClient, 'productChanged', { entityId: result.parentProductId });
      invalidateDomain(queryClient, 'stockChanged', { entityId: result.parentProductId });
      toast.success(t('adminExtra.convertDoneToast'));
      onConverted?.(result.parentProductId);
      onClose();
    } catch (err) {
      // A refusal is business truth (reservation, open order, nested family), so it
      // is surfaced verbatim instead of being retried or softened.
      setError(err instanceof ApiError ? err.message : t('common.error'));
      setPreview(null);
    } finally {
      setWorking(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !working) onClose(); }}>
      <DialogContent width="2xl">
        <DialogHeader>
          <DialogTitle>{t('adminExtra.convertAction')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <p className="text-caption text-ink-muted">{t('adminExtra.convertHint')}</p>

          {parent ? (
            <ParentProductSummary
              candidate={parent}
              onOpen={() => setPickerOpen(true)}
              onClear={() => setParent(null)}
            />
          ) : (
            <Button type="button" variant="secondary" onClick={() => setPickerOpen(true)}>
              <Layers className="size-4" aria-hidden="true" />
              {t('adminExtra.parentPick')}
            </Button>
          )}

          <ConversionSideRow label={t('adminExtra.convertSource')} side={preview?.source} fallback={product} lang={lang} />

          {loading && <Skeleton className="h-24" />}

          {error && (
            <p className="rounded-control bg-status-danger-soft px-3 py-2 text-caption font-semibold text-status-danger">
              {error}
            </p>
          )}

          {preview && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 text-caption sm:grid-cols-4">
                <Fact label={t('admin.products.columns.sku')} value={preview.planned.sku} mono />
                <Fact
                  label={t('admin.products.fields.internalCode')}
                  value={preview.planned.previousInternalCode}
                  mono
                />
                <Fact label={t('adminExtra.variantPrice')} value={formatAmd(preview.planned.priceMinor / 100)} />
                {canSeeCost && typeof preview.source.costMinor === 'number' && (
                  <Fact label={t('tabam.col.cost')} value={formatAmd(preview.source.costMinor / 100)} />
                )}
                <Fact
                  label={t('admin.products.form.stock')}
                  value={String(preview.dependencies.stock.available)}
                />
              </div>

              <div className="rounded-control border border-border-subtle bg-surface-muted p-3">
                <p className="text-caption font-semibold text-ink-muted">
                  {t('adminExtra.convertMoves')}
                </p>
                <ul className="mt-1 space-y-1 text-caption text-ink">
                  <li>
                    {t('admin.products.form.stock')}: {preview.dependencies.stock.onHand} ·{' '}
                    {t('adminExtra.inventoryReserved')}: {preview.dependencies.stock.reserved}
                  </li>
                  <li>
                    {t('adminExtra.convertImages')}: {preview.dependencies.images} ·{' '}
                    {t('admin.products.form.specsTitle')}: {preview.dependencies.attributes}
                  </li>
                  <li>
                    {t('adminExtra.convertRepoint')}: {preview.dependencies.repointed.cartItems} ·{' '}
                    {t('wishlist.title')}: {preview.dependencies.repointed.wishlistItems}
                  </li>
                  <li>
                    {t('adminExtra.convertPreserved')}: {preview.dependencies.preserved.orderItems} ·{' '}
                    {t('adminExtra.stockLedgerTitle')}: {preview.dependencies.preserved.movements} ·{' '}
                    {t('adminExtra.auditTitle')}: {preview.dependencies.preserved.adjustments}
                  </li>
                </ul>
              </div>

              {preview.planned.categoryChanges && (
                <label className="flex items-start gap-2 text-caption">
                  <Checkbox
                    checked={confirmCategory}
                    onCheckedChange={(checked) => setConfirmCategory(checked === true)}
                  />
                  <span>{t('adminExtra.convertCategoryConfirm')}</span>
                </label>
              )}

              {blockers.length > 0 && (
                <div className="rounded-control border border-status-danger/25 bg-status-danger-soft p-3">
                  <p className="flex items-center gap-2 text-caption font-semibold text-status-danger">
                    <AlertTriangle className="size-4" aria-hidden="true" />
                    {t('adminExtra.convertBlocked')}
                  </p>
                  <ul className="mt-1 space-y-1 text-caption text-ink">
                    {blockers.map((blocker) => (
                      <li key={blocker.code}>{blocker.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={working}>
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={submit} disabled={!canSubmit} loading={working}>
            {t('adminExtra.convertAction')}
          </Button>
        </DialogFooter>

        <ParentProductPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          excludeProductId={product.id}
          onSelect={setParent}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The source card is rendered from the preview answer; before it arrives the
 *  directory row already on screen is shown, so the dialog is never blank. */
function ConversionSideRow({
  label,
  side,
  fallback,
  lang,
}: {
  label: string;
  side?: ConversionPreview['source'];
  fallback?: AdminProduct;
  lang: Locale;
}) {
  const name = side ? getLocalized(side.name, lang) : fallback ? getLocalized(fallback.name, lang) : '';
  const code = side?.internalCode ?? fallback?.internalCode ?? '';
  const sku = side?.sku ?? fallback?.sku ?? '';
  const images = side?.images ?? fallback?.images ?? [];

  return (
    <div className="flex items-start gap-3 rounded-control border border-border-subtle bg-surface p-3">
      <span className="flex shrink-0 gap-1">
        {(images.slice(0, 3).length ? images.slice(0, 3) : ['']).map((src, index) => (
          <span
            key={`${src}-${index}`}
            className="size-11 overflow-hidden rounded-control border border-border-subtle bg-surface-muted"
          >
            {src ? (
              <LumexImage src={src} alt="" fit="contain" containPad="p-1" className="size-full border-0" />
            ) : null}
          </span>
        ))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-caption font-semibold tracking-wide text-ink-muted uppercase">{label}</span>
        <span className="block truncate text-body-sm font-semibold text-ink">{name || sku}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-caption text-ink-muted">
          <span className="font-mono">{code}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{sku}</span>
        </span>
      </span>
      {side && <LifecyclePill status={side.status} />}
    </div>
  );
}

/**
 * Product lifecycle pill. The words are the directory's existing vocabulary
 * (`adminV7.archived`, `admin.common.active|inactive`) rather than a second set of
 * labels for the same three states.
 */
function LifecyclePill({ status }: { status: string }) {
  const { t } = useTranslation();
  const label =
    status === 'archived' ? t('adminV7.archived') : status === 'published' ? t('admin.common.active') : t('admin.common.inactive');
  const tone: StatusPillTone = status === 'archived' ? 'neutral' : status === 'published' ? 'success' : 'warning';
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className={cn('min-w-0', mono && 'font-mono')}>
      <span className="block truncate text-caption font-semibold text-ink-muted">{label}</span>
      <span className="block truncate text-body-sm font-semibold text-ink">{value}</span>
    </div>
  );
}

/** Small affordance the directory row uses so the dialog owns no state itself. */
export function ConvertToVariantButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onClick} className="gap-1.5">
      <Layers className="size-3.5" aria-hidden="true" />
      {t('adminExtra.convertAction')}
    </Button>
  );
}
