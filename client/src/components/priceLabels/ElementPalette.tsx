import { useTranslation } from 'react-i18next';
import { Barcode, Circle, Image as ImageIcon, QrCode, RectangleHorizontal, Square, Type, Zap } from 'lucide-react';
import type { DynamicFieldKey, LabelElementType } from '../../lib/priceLabels/types';

/**
 * The left element palette (§4).
 *
 * Every entry creates a millimetre element through `onAdd`; the "dynamic" group
 * pre-seeds the element with a real field reference so a bound label can never be
 * empty by construction. Nothing here invents content — the values arrive from the
 * backend at render time (§6).
 */

interface ElementPaletteProps {
  onAdd: (type: LabelElementType, patch?: Partial<import('../../lib/priceLabels/types').LabelElement>) => void;
}

const BASIC: Array<{ type: LabelElementType; icon: typeof Type; key: string }> = [
  { type: 'text', icon: Type, key: 'text' },
  { type: 'image', icon: ImageIcon, key: 'image' },
  { type: 'rect', icon: RectangleHorizontal, key: 'rect' },
  { type: 'circle', icon: Circle, key: 'circle' },
  { type: 'line', icon: Square, key: 'line' },
  { type: 'qr', icon: QrCode, key: 'qr' },
  { type: 'barcode', icon: Barcode, key: 'barcode' },
];

const DYNAMIC_GROUPS: Array<{ group: string; items: Array<{ field: DynamicFieldKey; key: string }> }> = [
  {
    group: 'product',
    items: [
      { field: 'product.name', key: 'productName' },
      { field: 'product.brand', key: 'brand' },
      { field: 'product.category', key: 'category' },
      { field: 'product.internalCode', key: 'internalCode' },
      { field: 'product.sku', key: 'sku' },
      { field: 'product.model', key: 'model' },
      { field: 'product.unit', key: 'unit' },
      { field: 'product.image', key: 'image' },
      { field: 'product.variant', key: 'variant' },
      { field: 'product.color', key: 'color' },
      { field: 'product.size', key: 'size' },
      { field: 'product.specs', key: 'specs' },
    ],
  },
  {
    group: 'pricing',
    items: [
      { field: 'pricing.current', key: 'current' },
      { field: 'pricing.original', key: 'original' },
      { field: 'pricing.discountPercent', key: 'discountPercent' },
      { field: 'pricing.discountAmount', key: 'discountAmount' },
      { field: 'pricing.promoName', key: 'promoName' },
    ],
  },
  {
    group: 'store',
    items: [
      { field: 'store.name', key: 'storeName' },
      { field: 'store.phone', key: 'phone' },
      { field: 'store.website', key: 'website' },
      { field: 'store.address', key: 'address' },
      { field: 'store.logo', key: 'logo' },
    ],
  },
];

export function ElementPalette({ onAdd }: ElementPaletteProps) {
  const { t } = useTranslation();
  const title = (key: string) => t(`priceLabels.elements.${key}`);

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
          <Zap className="size-3" /> {t('priceLabels.designer.dynamic')}
        </p>
        {DYNAMIC_GROUPS.map((group) => (
          <div key={group.group} className="mb-2">
            <p className="mb-1 text-[10px] font-medium uppercase text-[var(--ink-subtle, #71717A)]">{title(`group_${group.group}`)}</p>
            <div className="flex flex-wrap gap-1">
              {group.items.map((item) => (
                <button
                  key={item.field}
                  type="button"
                  onClick={() => {
                    const isImage = item.field === 'product.image' || item.field === 'store.logo';
                    onAdd('dynamic', { field: item.field, ...(isImage ? { image: { fit: 'contain' } } : {}), visibility: 'onlyWhenHasData' });
                  }}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-[11px] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-focus)] hover:text-[var(--ink)]"
                >
                  {title(item.key)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <Separator />

      <div>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.designer.shapes')}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {BASIC.map(({ type, icon: Icon, key }) => (
            <button
              key={type}
              type="button"
              onClick={() => onAdd(type)}
              className="flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-focus)] hover:text-[var(--ink)]"
            >
              <Icon className="size-3.5" /> {title(key)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Local tiny separator to avoid importing the UI separator into a presentational list.
function Separator() {
  return <div className="h-px bg-[var(--border)]" />;
}
