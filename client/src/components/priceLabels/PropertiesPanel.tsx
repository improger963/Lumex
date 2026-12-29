import { useTranslation } from 'react-i18next';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Switch } from '../ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../ui/select';
import { Separator } from '../ui/separator';
import type {
  DynamicFieldKey, LabelElement, VisibilityCondition,
} from '../../lib/priceLabels/types';
import type { DesignerAction, DesignerDoc } from '../../lib/priceLabels/designer';

/**
 * The right-hand properties inspector (§2/§5).
 *
 * Every geometry field is numeric and labelled in millimetres, so the operator always
 * knows a value is a physical measurement. Typography exposes the Armenian/Russian/Latin
 * coverage safely (size, weight, family, case, alignment, colour, line-through/underline);
 * a `dynamic` element lets you rebind the field or change its conditional visibility rule
 * (§6). Nothing here can inject raw HTML/JS — the model only accepts typed, whitelisted
 * values, which the backend validates again on save (§12).
 */

interface PropertiesPanelProps {
  element: LabelElement | null;
  doc: DesignerDoc;
  locale: 'hy' | 'ru';
  onUpdate: (patch: Partial<LabelElement>) => void;
  onGeometry: (g: Pick<LabelElement, 'x' | 'y' | 'width' | 'height'>) => void;
  onDispatch: (a: DesignerAction) => void;
}

const ALL_FIELDS: DynamicFieldKey[] = [
  'product.name', 'product.nameHy', 'product.nameRu', 'product.brand', 'product.category',
  'product.internalCode', 'product.sku', 'product.barcode', 'product.model', 'product.unit', 'product.image',
  'product.url', 'product.variant', 'product.variantSku', 'product.color', 'product.size',
  'product.finish', 'product.specs',
  'pricing.current', 'pricing.original', 'pricing.discountPercent', 'pricing.discountAmount',
  'pricing.currency', 'pricing.promoName', 'pricing.promoEnds',
  'store.logo', 'store.name', 'store.website', 'store.phone', 'store.address',
];

const VISIBILITIES: VisibilityCondition[] = ['always', 'onlyDiscounted', 'onlyNotDiscounted', 'onlyWhenHasData'];

export function PropertiesPanel({ element, onUpdate, onGeometry }: PropertiesPanelProps) {
  const { t } = useTranslation();
  const fieldLabel = (f: string) => t(`priceLabels.fields.${f}`);

  if (element === null) {
    return (
      <p className="px-1 py-8 text-center text-xs text-[var(--ink-muted)]">{t('priceLabels.props.emptyHint')}</p>
    );
  }

  const num = (v: string, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };

  return (
    <div className="space-y-4">
      {/* Identity */}
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.element')}</p>
        <Input value={element.name ?? ''} placeholder={t(`priceLabels.elements.${element.type}`)} className="h-8 text-sm"
          onChange={(e) => onUpdate({ name: e.target.value })} />
      </div>

      {/* Geometry (§2 — always millimetres) */}
      <section>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.geometry')}</p>
        <div className="grid grid-cols-2 gap-2">
          {(['x', 'y', 'width', 'height'] as const).map((k) => (
            <label key={k} className="text-xs text-[var(--ink-secondary)]">
              {t(`priceLabels.props.${k}`)} (mm)
              <Input type="number" step={0.5} className="mt-1 h-8" value={element[k]}
                onChange={(e) => onGeometry({ x: element.x, y: element.y, width: element.width, height: element.height, [k]: num(e.target.value, element[k]) })} />
            </label>
          ))}
        </div>
        <label className="mt-2 block text-xs text-[var(--ink-secondary)]">
          {t('priceLabels.props.rotation')} (°)
          <Input type="number" step={5} min={-180} max={180} className="mt-1 h-8" value={element.rotation ?? 0}
            onChange={(e) => onUpdate({ rotation: num(e.target.value, 0) })} />
        </label>
      </section>

      <Separator />

      {/* Type-specific content */}
      <TypeFields element={element} onUpdate={onUpdate} fieldLabel={fieldLabel} />

      {/* Text styling */}
      {(element.type === 'text' || element.type === 'dynamic') && (
        <section>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.typography')}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.fontSizeMm')}
              <Input type="number" step={0.5} min={1} max={60} className="mt-1 h-8" value={element.style?.fontSizeMm ?? 5}
                onChange={(e) => onUpdate({ style: { ...element.style, fontSizeMm: num(e.target.value, 5) } })} />
            </label>
            <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.weight')}
              <Select value={String(element.style?.fontWeight ?? 400)} onValueChange={(v) => onUpdate({ style: { ...element.style, fontWeight: Number(v) } })}>
                <SelectTrigger className="mt-1 h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[400, 500, 600, 700, 800].map((w) => <SelectItem key={w} value={String(w)}>{w}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.align')}
              <Select value={element.style?.align ?? 'left'} onValueChange={(v) => onUpdate({ style: { ...element.style, align: v as 'left' | 'center' | 'right' } })}>
                <SelectTrigger className="mt-1 h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="left">{t('priceLabels.props.alignLeft')}</SelectItem>
                  <SelectItem value="center">{t('priceLabels.props.alignCenter')}</SelectItem>
                  <SelectItem value="right">{t('priceLabels.props.alignRight')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.case')}
              <Select value={element.style?.textTransform ?? 'none'} onValueChange={(v) => onUpdate({ style: { ...element.style, textTransform: v as 'none' | 'uppercase' | 'capitalize' } })}>
                <SelectTrigger className="mt-1 h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('priceLabels.props.caseNone')}</SelectItem>
                  <SelectItem value="uppercase">{t('priceLabels.props.caseUpper')}</SelectItem>
                  <SelectItem value="capitalize">{t('priceLabels.props.caseCap')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <label className="flex items-center gap-1 text-xs text-[var(--ink-secondary)]"><Switch checked={Boolean(element.style?.lineThrough)} onCheckedChange={(c) => onUpdate({ style: { ...element.style, lineThrough: c } })} /> {t('priceLabels.props.strike')}</label>
            <label className="flex items-center gap-1 text-xs text-[var(--ink-secondary)]"><Switch checked={Boolean(element.style?.underline)} onCheckedChange={(c) => onUpdate({ style: { ...element.style, underline: c } })} /> {t('priceLabels.props.underline')}</label>
            <label className="flex items-center gap-1 text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.color')}
              <Input type="color" className="h-7 w-10 p-0.5" value={element.style?.color ?? '#18181B'} onChange={(e) => onUpdate({ style: { ...element.style, color: e.target.value } })} />
            </label>
          </div>
        </section>
      )}

      {/* Box styling for shapes */}
      {(element.type === 'rect' || element.type === 'circle' || element.type === 'line') && (
        <section>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.appearance')}</p>
          <div className="grid grid-cols-2 gap-2">
            {element.type !== 'line' && (
              <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.fill')}
                <Input type="color" className="mt-1 h-8 w-full p-0.5" value={element.box?.fillColor ?? '#FFFFFF'} onChange={(e) => onUpdate({ box: { ...element.box, fillColor: e.target.value } })} />
              </label>
            )}
            <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.stroke')}
              <Input type="color" className="mt-1 h-8 w-full p-0.5" value={element.box?.strokeColor ?? '#18181B'} onChange={(e) => onUpdate({ box: { ...element.box, strokeColor: e.target.value } })} />
            </label>
            <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.strokeWidthMm')}
              <Input type="number" step={0.1} min={0} max={10} className="mt-1 h-8" value={element.box?.strokeWidthMm ?? 0.4} onChange={(e) => onUpdate({ box: { ...element.box, strokeWidthMm: num(e.target.value, 0.4) } })} />
            </label>
            {element.type === 'rect' && (
              <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.props.radiusMm')}
                <Input type="number" step={0.5} min={0} max={100} className="mt-1 h-8" value={element.box?.radiusMm ?? 0} onChange={(e) => onUpdate({ box: { ...element.box, radiusMm: num(e.target.value, 0) } })} />
              </label>
            )}
          </div>
        </section>
      )}

      <Separator />

      {/* Conditional visibility (§6) */}
      <section>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.visibility')}</p>
        <Select value={element.visibility ?? 'always'} onValueChange={(v) => onUpdate({ visibility: v as VisibilityCondition })}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            {VISIBILITIES.map((v) => <SelectItem key={v} value={v}>{t(`priceLabels.visibility.${v}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="mt-1 text-[11px] leading-snug text-[var(--ink-muted)]">{t('priceLabels.props.visibilityHint')}</p>
        <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-secondary)]">
          <Switch checked={element.locked ?? false} onCheckedChange={(c) => onUpdate({ locked: c })} /> {t('priceLabels.props.lock')}
        </label>
      </section>
    </div>
  );
}

function TypeFields({ element, onUpdate, fieldLabel }: { element: LabelElement; onUpdate: (p: Partial<LabelElement>) => void; fieldLabel: (f: string) => string }) {
  const { t } = useTranslation();
  if (element.type === 'text') {
    return (
      <section>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.content')}</p>
        <Textarea rows={2} value={element.text ?? ''} className="text-sm" onChange={(e) => onUpdate({ text: e.target.value })} />
      </section>
    );
  }
  if (element.type === 'dynamic') {
    return (
      <section>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.boundField')}</p>
        <Select value={element.field ?? 'product.name'} onValueChange={(v) => onUpdate({ field: v as DynamicFieldKey })}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            {ALL_FIELDS.map((f) => <SelectItem key={f} value={f}>{fieldLabel(f)}</SelectItem>)}
          </SelectContent>
        </Select>
      </section>
    );
  }
  if (element.type === 'image') {
    return (
      <section>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.imageUrl')}</p>
        <Input value={element.src ?? ''} placeholder="https://…" className="h-8 text-sm" onChange={(e) => onUpdate({ src: e.target.value })} />
      </section>
    );
  }
  if (element.type === 'qr') {
    return (
      <section className="space-y-2">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.qrTarget')}</p>
        <Select value={element.qrSource ?? 'product'} onValueChange={(v) => onUpdate({ qrSource: v as 'product' | 'website' | 'custom' })}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="product">{t('priceLabels.props.qrProduct')}</SelectItem>
            <SelectItem value="website">{t('priceLabels.props.qrWebsite')}</SelectItem>
            <SelectItem value="custom">{t('priceLabels.props.qrCustom')}</SelectItem>
          </SelectContent>
        </Select>
        {(element.qrSource ?? 'product') === 'custom' && (
          <Input value={element.qrUrl ?? ''} placeholder="https://…" className="h-8 text-sm" onChange={(e) => onUpdate({ qrUrl: e.target.value })} />
        )}
      </section>
    );
  }
  if (element.type === 'barcode') {
    return (
      <section className="space-y-2">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.props.barcode')}</p>
        <Select value={element.barcodeSymbology ?? 'ean13'} onValueChange={(v) => onUpdate({ barcodeSymbology: v as 'ean13' | 'code128' })}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ean13">EAN-13</SelectItem>
            <SelectItem value="code128">Code 128</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-[11px] text-[var(--ink-muted)]">{t('priceLabels.props.barcodeHint')}</p>
        <Input value={element.barcodeValue ?? ''} placeholder={element.barcodeSymbology === 'code128' ? 'SKU' : '4006381333931'} className="h-8 text-sm" onChange={(e) => onUpdate({ barcodeValue: e.target.value })} />
      </section>
    );
  }
  return null;
}
