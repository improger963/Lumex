import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Lock } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Button } from '../../components/ui/button';
import {
  Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle,
} from '../../components/ui/dialog';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { TemplatesPanel } from '../../components/priceLabels/TemplatesPanel';
import { PriceLabelDesigner } from '../../components/priceLabels/PriceLabelDesigner';
import { BulkPrintPanel } from '../../components/priceLabels/BulkPrintPanel';
import {
  useCanManagePriceLabels, useCanViewPriceLabels, useCreatePriceLabelTemplate,
  usePriceLabelTemplates, useUpdatePriceLabelTemplate,
} from '../../hooks/admin/usePriceLabels';
import { useStaffStoreSettings } from '../../hooks/useStoreSettings';
import { TEMPLATE_PRESETS, instantiatePreset, type PriceLabelTemplatePreset } from '../../lib/priceLabels/presets';
import { docFromTemplate, payloadFromDoc, storeInfoFromSettings } from '../../lib/priceLabels/mapping';
import type { DesignerDoc } from '../../lib/priceLabels/designer';
import type { PriceLabelTemplate } from '../../lib/priceLabels/types';
import type { LabelLocale } from '../../lib/priceLabels/render';

/**
 * The Visual Price Label Designer admin section (§1).
 *
 * One page, three tabs — Templates, Designer, Print — sharing a single Store Settings
 * binding and one React Query template cache, so there is never a competing source of
 * truth. Product staff (capability `priceLabels`) land on Print; template authors
 * (`priceLabels.manage`) also reach Templates and the Designer. The section is purely
 * additive: it reads catalog + pricing data and writes only its own template rows.
 */

type Tab = 'templates' | 'designer' | 'print';

export function PriceLabelsPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const canView = useCanViewPriceLabels();
  const canManage = useCanManagePriceLabels();

  const templatesQuery = usePriceLabelTemplates();
  const templates = templatesQuery.data ?? [];
  const settingsQuery = useStaffStoreSettings();

  const initialTab = (params.get('tab') as Tab) || (canManage ? 'templates' : 'print');
  const [tab, setTab] = useState<Tab>(initialTab);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<number | undefined>(undefined);
  const [designerKey, setDesignerKey] = useState(0);
  const [initialDoc, setInitialDoc] = useState<DesignerDoc | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<Tab | null>(null);

  const create = useCreatePriceLabelTemplate();
  const update = useUpdatePriceLabelTemplate();

  const seedProductIds = useMemo(() => {
    const raw = params.get('products');
    return raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  }, [params]);

  const website = typeof window !== 'undefined' ? window.location.origin : '';
  const store = useMemo(
    () => storeInfoFromSettings(settingsQuery.data ?? null, website),
    [settingsQuery.data, website],
  );

  const locale: LabelLocale = i18n.language === 'ru' ? 'ru' : 'hy';
  const previewCtx = useMemo(() => ({ data: null, store, locale }), [store, locale]);

  // Land on Print (seeded) when arriving from the catalog directory.
  useEffect(() => {
    if (seedProductIds.length > 0 && canView) { setTab('print'); params.get('tab') !== 'print' && setParams({ tab: 'print', products: seedProductIds.join(',') }, { replace: true }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedProductIds.length, canView]);

  function openDesignerWith(doc: DesignerDoc, template?: PriceLabelTemplate) {
    setEditingId(template?.id ?? null);
    setEditingVersion(template?.version);
    setInitialDoc(doc);
    setDesignerKey((k) => k + 1);
    setDirty(false);
    setTab('designer');
  }

  function editTemplate(template: PriceLabelTemplate) {
    openDesignerWith(docFromTemplate(template), template);
  }

  function choosePreset(preset: PriceLabelTemplatePreset) {
    setPresetOpen(false);
    openDesignerWith(instantiatePreset(preset));
  }

  function requestTab(next: Tab) {
    if (tab === 'designer' && dirty && next !== 'designer') { setPendingTab(next); return; }
    setTab(next);
  }

  async function handleSave(doc: DesignerDoc) {
    try {
      if (editingId) {
        const saved = await update.mutateAsync({ id: editingId, payload: payloadFromDoc(doc, { expectedVersion: editingVersion }) });
        setEditingVersion(saved.version);
        toast.success(t('priceLabels.templates.saved'));
      } else {
        const created = await create.mutateAsync(payloadFromDoc(doc));
        setEditingId(created.id);
        setEditingVersion(created.version);
        toast.success(t('priceLabels.templates.created'));
      }
      setDirty(false);
    } catch (err) {
      toast.error(err instanceof Error && err.message.includes('409') ? t('priceLabels.templates.conflict') : t('priceLabels.templates.saveFailed'));
      throw err;
    }
  }

  if (!canView) {
    return (
      <AdminPage title={t('priceLabels.title')}>
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--border)] py-16 text-center">
          <Lock className="size-8 text-[var(--ink-muted)]" />
          <p className="text-sm text-[var(--ink-secondary)]">{t('priceLabels.noAccess')}</p>
        </div>
      </AdminPage>
    );
  }

  return (
    <AdminPage
      title={t('priceLabels.title')}
      subtitle={t('priceLabels.subtitle')}
    >
      <Tabs value={tab} onValueChange={(v) => requestTab(v as Tab)}>
        <TabsList>
          {canManage && <TabsTrigger value="templates">{t('priceLabels.tabs.templates')}</TabsTrigger>}
          {canManage && <TabsTrigger value="designer">{t('priceLabels.tabs.designer')}</TabsTrigger>}
          <TabsTrigger value="print">{t('priceLabels.tabs.print')}</TabsTrigger>
        </TabsList>

        {canManage && (
          <TabsContent value="templates" className="pt-4">
            <TemplatesPanel
              templates={templates}
              canManage={canManage}
              store={store}
              onEdit={editTemplate}
              onNew={() => setPresetOpen(true)}
            />
          </TabsContent>
        )}

        {canManage && (
          <TabsContent value="designer" className="pt-4">
            {initialDoc ? (
              <PriceLabelDesigner
                key={designerKey}
                initialDoc={initialDoc}
                previewCtx={previewCtx}
                locale={locale}
                onSave={handleSave}
                saving={create.isPending || update.isPending}
                onDirtyChange={setDirty}
              />
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--border)] py-16 text-center">
                <p className="text-sm text-[var(--ink-secondary)]">{t('priceLabels.designer.noDoc')}</p>
                <Button onClick={() => setPresetOpen(true)}>{t('priceLabels.templates.new')}</Button>
              </div>
            )}
          </TabsContent>
        )}

        <TabsContent value="print" className="pt-4">
          <BulkPrintPanel seedProductIds={seedProductIds} templates={templates} store={store} />
        </TabsContent>
      </Tabs>

      <PresetChooser
        open={presetOpen}
        onOpenChange={setPresetOpen}
        onPick={choosePreset}
      />

      <ConfirmDialog
        open={pendingTab !== null}
        onOpenChange={(o) => { if (!o) setPendingTab(null); }}
        title={t('priceLabels.designer.unsavedTitle')}
        description={t('priceLabels.designer.unsavedBody')}
        confirmLabel={t('priceLabels.designer.leave')}
        onConfirm={() => { const next = pendingTab; setPendingTab(null); setDirty(false); if (next) setTab(next); }}
      />
    </AdminPage>
  );
}

function PresetChooser({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (p: PriceLabelTemplatePreset) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle>{t('priceLabels.presets.title')}</DialogTitle></DialogHeader>
        <DialogBody>
          <p className="mb-3 text-sm text-[var(--ink-secondary)]">{t('priceLabels.presets.hint')}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TEMPLATE_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.id}
                onClick={() => onPick(preset)}
                className="rounded-lg border border-[var(--border)] p-3 text-left hover:border-[var(--brand,#4D7C0F)] hover:bg-[var(--surface-muted)]"
              >
                <p className="font-medium text-[var(--ink)]">{t(preset.nameKey)}</p>
                <p className="text-xs text-[var(--ink-muted)]">{preset.widthMm} × {preset.heightMm} mm</p>
                <p className="mt-1 text-xs text-[var(--ink-secondary)]">{t(preset.descriptionKey)}</p>
              </button>
            ))}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
