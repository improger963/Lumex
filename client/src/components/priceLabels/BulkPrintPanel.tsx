import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Plus, Printer, Search, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Checkbox } from '../ui/checkbox';
import { Badge } from '../ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../ui/select';
import { useAdminProducts } from '../../hooks/admin/useAdminProducts';
import { useResolvePriceLabels, useLogPriceLabelPrint } from '../../hooks/admin/usePriceLabels';
import { api } from '../../services/apiClient';
import type { AdminProduct, ProductVariant } from '../../services/types';
import type { PriceLabelData, PriceLabelTemplate, SellableTarget, StoreInfo } from '../../lib/priceLabels/types';
import { docFromTemplate, resolvePrintPrefs } from '../../lib/priceLabels/mapping';
import { PrintDialog, type RenderJob } from './PrintDialog';

/**
 * The bulk generation table (§10).
 *
 * An operator assembles a print run from real catalog rows: pick products, decide per
 * row whether to print the main product, every active variant or a chosen subset, set
 * how many copies and which languages. Nothing here mutates a product — it only reads
 * catalog data and, on "Preview & Print", fires ONE bounded batch to
 * `POST /admin/price-labels/labels` (§6/§10: never one request per product), then hands
 * the freshly resolved money to the shared print surface (§11).
 */

interface BulkRow {
  key: string;
  productId: string;
  name: string;
  sku: string;
  variants: ProductVariant[];
  scope: 'main' | 'all' | 'custom';
  selectedVariantIds: string[];
  copies: number;
}

interface BulkPrintPanelProps {
  seedProductIds: string[];
  templates: PriceLabelTemplate[];
  store: StoreInfo;
}

// Prefer Armenian for the table label (the default storefront locale); fall back cleanly.
function displayName(p: { name?: { hy?: string; ru?: string } }, fallback = ''): string {
  return p.name?.hy || p.name?.ru || fallback;
}

// A variant's own human label, independent of the parent product name.
function variantLabel(v: ProductVariant): string {
  return v.label?.hy || v.label?.ru || v.sku || v.id;
}

export function BulkPrintPanel({ seedProductIds, templates, store }: BulkPrintPanelProps) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [templateId, setTemplateId] = useState<string>('');
  const [languages, setLanguages] = useState<('hy' | 'ru')[]>(['hy']);
  const [query, setQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [jobs, setJobs] = useState<RenderJob[]>([]);
  const [printOpen, setPrintOpen] = useState(false);

  const resolve = useResolvePriceLabels();
  const logPrint = useLogPriceLabelPrint();
  const addedSeed = useRef(false);

  // Default to the template flagged default, else the first available.
  useEffect(() => {
    if (templateId && templates.some((x) => x.id === templateId)) return;
    const preferred = templates.find((x) => x.isDefault) ?? templates[0];
    if (preferred) setTemplateId(preferred.id);
  }, [templates, templateId]);

  const search = useAdminProducts({ q: query || undefined, pageSize: 8 }, pickerOpen);

  const addProduct = useCallback(async (id: string) => {
    setRows((prev) => (prev.some((r) => r.productId === id) ? prev : prev));
    setLoadingId(id);
    try {
      const p: AdminProduct = await api.adminGetProduct(id);
      setRows((prev) => {
        if (prev.some((r) => r.productId === id)) return prev;
        return [...prev, {
          key: `p-${id}`,
          productId: id,
          name: displayName(p, p.sku),
          sku: p.sku ?? '',
          variants: p.variants ?? [],
          scope: 'main',
          selectedVariantIds: [],
          copies: 1,
        }];
      });
    } catch {
      toast.error(t('priceLabels.bulk.addFailed'));
    } finally {
      setLoadingId(null);
    }
  }, [t]);

  // Seed once from products handed over by the catalog directory (§1 navigation).
  useEffect(() => {
    if (addedSeed.current || seedProductIds.length === 0) return;
    addedSeed.current = true;
    void Promise.all(seedProductIds.map((id) => addProduct(id)));
  }, [seedProductIds, addProduct]);

  const patchRow = (key: string, patch: Partial<BulkRow>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const removeRow = (key: string) => setRows((prev) => prev.filter((r) => r.key !== key));
  const moveRow = (index: number, dir: -1 | 1) =>
    setRows((prev) => {
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  const toggleLanguage = (code: 'hy' | 'ru') =>
    setLanguages((prev) => (prev.includes(code) ? prev.filter((l) => l !== code) : [...prev, code]));

  // Which sellables a row expands to (§7: base and variants are distinct, never duplicated).
  const targetsFor = (row: BulkRow): SellableTarget[] => {
    if (row.scope === 'main') return [{ type: 'product', id: Number(row.productId) }];
    if (row.scope === 'all') {
      const active = row.variants.filter((v) => v.isActive !== false);
      if (active.length === 0) return [{ type: 'product', id: Number(row.productId) }];
      return active.map((v) => ({ type: 'variant', id: Number(v.id) }));
    }
    // custom: base + explicitly chosen variants, deduped by key.
    const out: SellableTarget[] = [];
    if (row.selectedVariantIds.includes('__main__')) out.push({ type: 'product', id: Number(row.productId) });
    for (const vid of row.selectedVariantIds) {
      if (vid !== '__main__') out.push({ type: 'variant', id: Number(vid) });
    }
    return out.length ? out : [{ type: 'product', id: Number(row.productId) }];
  };

  const uniqueTargets = useMemo(() => {
    const map = new Map<string, SellableTarget>();
    for (const row of rows) for (const tg of targetsFor(row)) map.set(`${tg.type}:${tg.id}`, tg);
    return [...map.values()];
  }, [rows]);

  const totalLabels = useMemo(() => {
    let count = 0;
    for (const row of rows) count += targetsFor(row).length * Math.max(1, row.copies);
    return count * Math.max(1, languages.length);
  }, [rows, languages]);

  async function handlePreview() {
    if (rows.length === 0) { toast.error(t('priceLabels.bulk.empty')); return; }
    if (languages.length === 0) { toast.error(t('priceLabels.bulk.noLanguage')); return; }
    if (!templateId) { toast.error(t('priceLabels.bulk.noTemplate')); return; }
    if (uniqueTargets.length > 200) { toast.error(t('priceLabels.bulk.tooMany', { max: 200 })); return; }
    try {
      const byKey = await resolve.mutateAsync(uniqueTargets);
      const nextJobs: RenderJob[] = [];
      let skipped = 0;
      for (const row of rows) {
        for (const tg of targetsFor(row)) {
          const data: PriceLabelData | undefined = byKey[`${tg.type}:${tg.id}`];
          // §6: an unresolved sellable must never print a stale/fake sticker.
          if (!data || data.resolved === false) { skipped += 1; continue; }
          for (const locale of languages) {
            for (let c = 0; c < Math.max(1, row.copies); c += 1) {
              nextJobs.push({ data, store, locale });
            }
          }
        }
      }
      if (skipped > 0) toast.warning(t('priceLabels.bulk.skipped', { count: skipped }));
      if (nextJobs.length === 0) { toast.error(t('priceLabels.bulk.noneResolved')); return; }
      setJobs(nextJobs);
      setPrintOpen(true);
    } catch {
      toast.error(t('priceLabels.bulk.resolveFailed'));
    }
  }

  const template = templates.find((x) => x.id === templateId) ?? null;
  const doc = template ? docFromTemplate(template) : null;

  return (
    <div className="space-y-4">
      {/* Run settings */}
      <div className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label className="mb-1 text-xs">{t('priceLabels.bulk.template')}</Label>
          <Select value={templateId} onValueChange={(v) => setTemplateId(v ?? '')}>
            <SelectTrigger className="h-9"><SelectValue placeholder={t('priceLabels.bulk.pickTemplate')} /></SelectTrigger>
            <SelectContent>
              {templates.map((tp) => (
                <SelectItem key={tp.id} value={tp.id}>
                  {tp.name}{tp.isDefault ? ` · ${t('priceLabels.templates.default')}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1 text-xs">{t('priceLabels.bulk.languages')}</Label>
          <div className="flex h-9 items-center gap-4">
            <label className="flex items-center gap-1.5 text-sm"><Checkbox checked={languages.includes('hy')} onCheckedChange={() => toggleLanguage('hy')} />Հայ</label>
            <label className="flex items-center gap-1.5 text-sm"><Checkbox checked={languages.includes('ru')} onCheckedChange={() => toggleLanguage('ru')} />Рус</label>
          </div>
        </div>
        <div className="flex items-end">
          <div className="w-full rounded-md bg-[var(--surface-muted)] px-3 py-1.5 text-xs text-[var(--ink-secondary)]">
            {t('priceLabels.bulk.summary', { products: rows.length, targets: uniqueTargets.length, labels: totalLabels })}
          </div>
        </div>
        <div className="flex items-end">
          <Button className="w-full" onClick={handlePreview} disabled={resolve.isPending || rows.length === 0}>
            <Printer className="size-4" />{resolve.isPending ? t('priceLabels.bulk.resolving') : t('priceLabels.bulk.previewPrint')}
          </Button>
        </div>
      </div>

      {/* Product picker */}
      <div className="relative">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]" />
            <Input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPickerOpen(true); }}
              onFocus={() => setPickerOpen(true)}
              placeholder={t('priceLabels.bulk.searchPlaceholder')}
              className="pl-8"
            />
          </div>
        </div>
        {pickerOpen && query.trim() && (
          <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
            {(search.data?.items ?? []).map((p) => {
              const already = rows.some((r) => r.productId === p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  disabled={already || loadingId === p.id}
                  onClick={() => { void addProduct(p.id); setQuery(''); setPickerOpen(false); }}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-[var(--surface-muted)] disabled:opacity-50"
                >
                  <span className="min-w-0 flex-1 truncate">{displayName(p, p.sku)}</span>
                  <span className="shrink-0 font-mono text-xs text-[var(--ink-muted)]">{p.sku}</span>
                  {already ? <Badge variant="secondary">{t('priceLabels.bulk.added')}</Badge> : <Plus className="size-4" />}
                </button>
              );
            })}
            {search.isLoading && <p className="px-2.5 py-1.5 text-xs text-[var(--ink-muted)]">{t('common.loading')}</p>}
            {!search.isLoading && (search.data?.items.length ?? 0) === 0 && (
              <p className="px-2.5 py-1.5 text-xs text-[var(--ink-muted)]">{t('priceLabels.bulk.noResults')}</p>
            )}
          </div>
        )}
      </div>

      {/* Generation table */}
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border)] py-10 text-center text-sm text-[var(--ink-muted)]">
          {t('priceLabels.bulk.noRows')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-muted)] text-xs uppercase tracking-wide text-[var(--ink-muted)]">
              <tr>
                <th className="w-8 px-2 py-2"></th>
                <th className="px-3 py-2 text-left">{t('priceLabels.bulk.colProduct')}</th>
                <th className="px-3 py-2 text-left">{t('priceLabels.bulk.colScope')}</th>
                <th className="w-24 px-3 py-2 text-left">{t('priceLabels.bulk.colCopies')}</th>
                <th className="w-28 px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.key} className="border-t border-[var(--border)] align-top">
                  <td className="px-2 py-2 text-xs text-[var(--ink-muted)]">{i + 1}</td>
                  <td className="px-3 py-2">
                    <p className="font-medium text-[var(--ink)]">{row.name}</p>
                    {row.sku && <p className="font-mono text-xs text-[var(--ink-muted)]">{row.sku}</p>}
                  </td>
                  <td className="px-3 py-2">
                    <BulkScopeSelect row={row} onPatch={(patch) => patchRow(row.key, patch)} />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="number" min={1} max={999} className="h-8 w-20"
                      value={row.copies}
                      onChange={(e) => patchRow(row.key, { copies: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <IconBtn label={t('priceLabels.bulk.moveUp')} disabled={i === 0} onClick={() => moveRow(i, -1)}><ArrowUp className="size-4" /></IconBtn>
                      <IconBtn label={t('priceLabels.bulk.moveDown')} disabled={i === rows.length - 1} onClick={() => moveRow(i, 1)}><ArrowDown className="size-4" /></IconBtn>
                      <IconBtn label={t('priceLabels.bulk.remove')} onClick={() => removeRow(row.key)} danger><Trash2 className="size-4" /></IconBtn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {doc && (
        <PrintDialog
          open={printOpen}
          onOpenChange={setPrintOpen}
          doc={doc}
          jobs={jobs}
          defaultPrint={resolvePrintPrefs(template?.printPreferences)}
          onPrinted={(labelCount, mode, langs) => {
            logPrint.mutate({ templateId: template?.id ?? null, labelCount, mode, languages: langs });
          }}
        />
      )}
    </div>
  );
}

function BulkScopeSelect({ row, onPatch }: { row: BulkRow; onPatch: (patch: Partial<BulkRow>) => void }) {
  const { t } = useTranslation();
  const hasVariants = row.variants.length > 0;
  return (
    <div className="space-y-1.5">
      <Select value={hasVariants ? row.scope : 'main'} onValueChange={(v) => onPatch({ scope: v as BulkRow['scope'] })} disabled={!hasVariants}>
        <SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="main">{t('priceLabels.bulk.scopeMain')}</SelectItem>
          <SelectItem value="all">{t('priceLabels.bulk.scopeAll')}</SelectItem>
          <SelectItem value="custom">{t('priceLabels.bulk.scopeCustom')}</SelectItem>
        </SelectContent>
      </Select>
      {row.scope === 'custom' && hasVariants && (
        <div className="flex max-w-xs flex-wrap gap-x-3 gap-y-1 rounded-md bg-[var(--surface-muted)] p-2">
          <VariantCheck
            label={t('priceLabels.bulk.mainOption')}
            checked={row.selectedVariantIds.includes('__main__')}
            onToggle={(on) => onPatch({ selectedVariantIds: toggleId(row.selectedVariantIds, '__main__', on) })}
          />
          {row.variants.map((v) => (
            <VariantCheck
              key={v.id}
              label={variantLabel(v)}
              swatch={v.colorHex ?? undefined}
              checked={row.selectedVariantIds.includes(v.id)}
              onToggle={(on) => onPatch({ selectedVariantIds: toggleId(row.selectedVariantIds, v.id, on) })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function VariantCheck({ label, checked, onToggle, swatch }: { label: string; checked: boolean; onToggle: (on: boolean) => void; swatch?: string }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
      <Checkbox checked={checked} onCheckedChange={(c) => onToggle(Boolean(c))} />
      {swatch && <span className="size-3 rounded-full border border-[var(--border)]" style={{ background: swatch }} />}
      <span className="max-w-[10rem] truncate">{label}</span>
    </label>
  );
}

function toggleId(ids: string[], id: string, on: boolean): string[] {
  return on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id);
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={
        'flex size-7 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] disabled:opacity-40 ' +
        (danger ? 'hover:text-[var(--danger,#b91c1c)]' : 'hover:text-[var(--ink)]')
      }
    >
      {children}
    </button>
  );
}
