import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Check, Copy, Eye, Pencil, Star, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import {
  Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle,
} from '../ui/dialog';
import { ConfirmDialog } from '../admin/ConfirmDialog';
import { LabelSvg } from './LabelSvg';
import { docFromTemplate } from '../../lib/priceLabels/mapping';
import type { RenderContext } from '../../lib/priceLabels/render';
import {
  useDuplicatePriceLabelTemplate, useSetDefaultPriceLabelTemplate, useDeletePriceLabelTemplate,
  useResolvePriceLabels,
} from '../../hooks/admin/usePriceLabels';
import { useAdminProducts } from '../../hooks/admin/useAdminProducts';
import type { PriceLabelData, PriceLabelTemplate, StoreInfo } from '../../lib/priceLabels/types';

/**
 * Template management grid (§9).
 *
 * Lists every reusable sticker with a faithful live thumbnail rendered by the SAME
 * `LabelSvg` the print surface uses, so an operator previews exactly what a design will
 * look like. Create/duplicate/set-default/delete are gated on `priceLabels.manage` by
 * the caller. "Preview with product" resolves one real catalog row through the batch
 * endpoint so the thumbnail shows genuine names/prices rather than placeholders — never
 * a fabricated value (§4).
 */

interface TemplatesPanelProps {
  templates: PriceLabelTemplate[];
  canManage: boolean;
  store: StoreInfo;
  onEdit: (template: PriceLabelTemplate) => void;
  onNew: () => void;
}

export function TemplatesPanel({ templates, canManage, store, onEdit, onNew }: TemplatesPanelProps) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = useState<PriceLabelTemplate | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PriceLabelTemplate | null>(null);

  const duplicate = useDuplicatePriceLabelTemplate();
  const setDefault = useSetDefaultPriceLabelTemplate();
  const remove = useDeletePriceLabelTemplate();

  async function handleDuplicate(tp: PriceLabelTemplate) {
    try {
      await duplicate.mutateAsync(tp.id);
      toast.success(t('priceLabels.templates.duplicated'));
    } catch { toast.error(t('priceLabels.templates.actionFailed')); }
  }
  async function handleDefault(tp: PriceLabelTemplate) {
    try {
      await setDefault.mutateAsync(tp.id);
      toast.success(t('priceLabels.templates.defaultSet'));
    } catch { toast.error(t('priceLabels.templates.actionFailed')); }
  }
  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await remove.mutateAsync(deleteTarget.id);
      toast.success(t('priceLabels.templates.deleted'));
      setDeleteTarget(null);
    } catch { toast.error(t('priceLabels.templates.actionFailed')); }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-[var(--ink-secondary)]">{t('priceLabels.templates.count', { count: templates.length })}</p>
        {canManage && <Button onClick={onNew}><PlusButton />{t('priceLabels.templates.new')}</Button>}
      </div>

      {templates.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border)] py-12 text-center text-sm text-[var(--ink-muted)]">
          {t('priceLabels.templates.empty')}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {templates.map((tp) => (
            <TemplateCard
              key={tp.id}
              template={tp}
              store={store}
              canManage={canManage}
              onEdit={() => onEdit(tp)}
              onPreview={() => setPreviewTarget(tp)}
              onDuplicate={() => void handleDuplicate(tp)}
              onDefault={() => void handleDefault(tp)}
              onDelete={() => setDeleteTarget(tp)}
              busy={duplicate.isPending || setDefault.isPending}
            />
          ))}
        </div>
      )}

      <PreviewWithProductDialog template={previewTarget} onClose={() => setPreviewTarget(null)} store={store} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}
        title={t('priceLabels.templates.deleteTitle')}
        description={t('priceLabels.templates.deleteBody', { name: deleteTarget?.name ?? '' })}
        confirmLabel={t('priceLabels.templates.delete')}
        variant="destructive"
        loading={remove.isPending}
        onConfirm={handleDelete}
      />
    </div>
  );
}

function TemplateCard({
  template, store, canManage, onEdit, onPreview, onDuplicate, onDefault, onDelete, busy,
}: {
  template: PriceLabelTemplate;
  store: StoreInfo;
  canManage: boolean;
  onEdit: () => void;
  onPreview: () => void;
  onDuplicate: () => void;
  onDefault: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const doc = docFromTemplate(template);
  const ctx = useMemo<RenderContext>(() => ({ data: null, store, locale: 'hy' }), [store]);
  return (
    <div className="group overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex items-center justify-center bg-[var(--bg-page)] p-4">
        <div className="max-h-40 w-full" style={{ aspectRatio: `${doc.widthMm} / ${doc.heightMm}`, maxWidth: `${Math.min(240, doc.widthMm * 3)}px` }}>
          <LabelSvg
            widthMm={doc.widthMm}
            heightMm={doc.heightMm}
            orientation={doc.orientation}
            layout={doc.layout}
            elements={doc.elements}
            ctx={ctx}
            mode="final"
            style={{ width: '100%', height: '100%', display: 'block' }}
          />
        </div>
      </div>
      <div className="space-y-1 border-t border-[var(--border)] p-3">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate font-medium text-[var(--ink)]">{template.name}</p>
          {template.isDefault && (
            <Badge variant="secondary" className="shrink-0 gap-1"><Check className="size-3" />{t('priceLabels.templates.default')}</Badge>
          )}
        </div>
        <p className="text-xs text-[var(--ink-muted)]">{template.widthMm} × {template.heightMm} mm · {t(`priceLabels.templates.${template.orientation}`)}</p>
        <div className="flex items-center gap-1 pt-1">
          <CardBtn title={t('priceLabels.templates.edit')} onClick={onEdit}><Pencil className="size-4" /></CardBtn>
          <CardBtn title={t('priceLabels.templates.preview')} onClick={onPreview}><Eye className="size-4" /></CardBtn>
          {canManage && (
            <>
              <CardBtn title={t('priceLabels.templates.duplicate')} onClick={onDuplicate} disabled={busy}><Copy className="size-4" /></CardBtn>
              {!template.isDefault && <CardBtn title={t('priceLabels.templates.setDefault')} onClick={onDefault} disabled={busy}><Star className="size-4" /></CardBtn>}
              <CardBtn title={t('priceLabels.templates.delete')} onClick={onDelete} disabled={busy} danger><Trash2 className="size-4" /></CardBtn>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Resolve one real product so the preview shows genuine text + engine prices (§4/§6).
function PreviewWithProductDialog({ template, onClose, store }: { template: PriceLabelTemplate | null; onClose: () => void; store: StoreInfo }) {
  const { t } = useTranslation();
  const [productId, setProductId] = useState('');
  const [data, setData] = useState<PriceLabelData | null>(null);
  const resolve = useResolvePriceLabels();
  const products = useAdminProducts({ pageSize: 8 }, Boolean(template));
  const doc = template ? docFromTemplate(template) : null;

  async function load(id: string) {
    setProductId(id);
    if (!id) { setData(null); return; }
    try {
      const map = await resolve.mutateAsync([{ type: 'product', id: Number(id) }]);
      setData(map[`product:${id}`] ?? null);
    } catch { setData(null); toast.error(t('priceLabels.templates.previewFailed')); }
  }

  const ctx = useMemo(() => ({ data, store, locale: 'hy' as const }), [data, store]);

  return (
    <Dialog open={Boolean(template)} onOpenChange={(o) => { if (!o) { onClose(); setData(null); setProductId(''); } }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>{t('priceLabels.templates.previewTitle')}</DialogTitle></DialogHeader>
        <DialogBody className="space-y-3">
          <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.templates.pickProduct')}</label>
          <div className="flex flex-wrap gap-1.5">
            {(products.data?.items ?? []).map((p) => (
              <button
                type="button"
                key={p.id}
                onClick={() => void load(p.id)}
                className={
                  'rounded-full border px-3 py-1 text-xs ' +
                  (productId === p.id ? 'border-[var(--brand,#4D7C0F)] bg-[var(--surface-muted)]' : 'border-[var(--border)]')
                }
              >
                {p.name.hy || p.name.ru || p.sku}
              </button>
            ))}
          </div>
          {doc && (
            <div className="flex justify-center rounded-lg bg-[var(--bg-page)] p-6">
              <div style={{ width: `${Math.min(520, doc.widthMm * 4)}px`, aspectRatio: `${doc.widthMm} / ${doc.heightMm}` }}>
                <LabelSvg
                  widthMm={doc.widthMm}
                  heightMm={doc.heightMm}
                  orientation={doc.orientation}
                  layout={doc.layout}
                  elements={doc.elements}
                  ctx={ctx}
                  mode="final"
                  style={{ width: '100%', height: '100%', display: 'block' }}
                />
              </div>
            </div>
          )}
          {!data && <p className="text-center text-xs text-[var(--ink-muted)]">{t('priceLabels.templates.previewHint')}</p>}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function CardBtn({ title, onClick, disabled, danger, children }: { title: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={
        'flex size-8 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] disabled:opacity-40 ' +
        (danger ? 'hover:text-[var(--danger,#b91c1c)]' : 'hover:text-[var(--ink)]')
      }
    >
      {children}
    </button>
  );
}

function PlusButton() {
  return <span className="mr-1 text-base leading-none">+</span>;
}
