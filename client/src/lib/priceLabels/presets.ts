import type {
  LabelCanvasLayout,
  LabelElement,
  LabelOrientation,
  PriceLabelPrintPreferences,
} from './types';

/**
 * The eight ready-made, fully editable label templates (§9).
 *
 * They are authored in the same millimetre element model the designer and the
 * print renderer use, so "create from preset" simply seeds a new editable canvas —
 * there is no separate template language and nothing frozen. Every content slot is
 * a `dynamic` reference re-bound to the live product/pricing block at render time
 * (§6), never a hard-coded price. Discount-only elements (crossed original, percent
 * badge, promo name) carry `visibility: 'onlyDiscounted'` so they disappear for a
 * product that is not actually on offer, and optional fields use
 * `'onlyWhenHasData'` so a sticker never prints an empty value.
 *
 * Colours are the LUMEX brand tokens (docs/design/DESIGN_SYSTEM.md) so a preset
 * already looks on-brand without editing; they remain editable hex values.
 */

// Brand palette — the raw hexes that live in `:root`. Presets stay legible in
// black-and-white thermal printing too (Monochrome proves that path explicitly).
const LIME = '#A3E635';
const LIME_DEEP = '#4D7C0F';
const LIME_WASH = '#ECFCCB';
const GRAPHITE = '#18181B';
const INK_SECONDARY = '#52525B';
const SURFACE = '#FFFFFF';
const BORDER = '#E4E4E7';
const DANGER = '#B91C1C';

export interface PriceLabelTemplatePreset {
  id: string;
  /** Stable, un-localised key; the UI shows a translated label next to it. */
  nameKey: string;
  name: string;
  descriptionKey: string;
  widthMm: number;
  heightMm: number;
  orientation: LabelOrientation;
  layout: LabelCanvasLayout;
  elements: LabelElement[];
  printPreferences: PriceLabelPrintPreferences | null;
}

let seq = 0;
/** Element factory — ids are re-generated when a preset is instantiated. */
function el(element: Omit<LabelElement, 'id'>): Omit<LabelElement, 'id'> & { id: string } {
  seq += 1;
  return { id: `p${seq}`, ...element };
}

const DEFAULT_MARGIN = { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 };

export const TEMPLATE_PRESETS: readonly PriceLabelTemplatePreset[] = [
  {
    id: 'minimal',
    nameKey: 'priceLabels.presets.minimal.name',
    name: 'Minimal',
    descriptionKey: 'priceLabels.presets.minimal.desc',
    widthMm: 60,
    heightMm: 40,
    orientation: 'landscape',
    layout: { backgroundColor: SURFACE, marginMm: DEFAULT_MARGIN },
    elements: [
      el({ type: 'dynamic', field: 'store.name', x: 4, y: 4, width: 30, height: 4, z: 1,
        style: { fontSizeMm: 2.6, fontWeight: 600, color: INK_SECONDARY, letterSpacingMm: 0.15 },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'product.name', x: 4, y: 10, width: 52, height: 12, z: 2,
        style: { fontSizeMm: 5, fontWeight: 700, color: GRAPHITE, lineHeightFactor: 1.1 } }),
      el({ type: 'dynamic', field: 'pricing.current', x: 4, y: 28, width: 34, height: 9, z: 3,
        style: { fontSizeMm: 7.5, fontWeight: 800, color: GRAPHITE } }),
      el({ type: 'dynamic', field: 'product.url', x: 42, y: 24, width: 14, height: 14, z: 4,
        visibility: 'onlyWhenHasData' }),
      el({ type: 'qr', qrSource: 'product', x: 42, y: 24, width: 14, height: 14, z: 5,
        style: { color: GRAPHITE } }),
    ],
    printPreferences: { mode: 'thermal' },
  },
  {
    id: 'premium',
    nameKey: 'priceLabels.presets.premium.name',
    name: 'Premium',
    descriptionKey: 'priceLabels.presets.premium.desc',
    widthMm: 70,
    heightMm: 50,
    orientation: 'landscape',
    layout: { backgroundColor: SURFACE, borderColor: LIME, borderWidthMm: 0.6, marginMm: { top: 4, right: 4, bottom: 4, left: 4 } },
    elements: [
      el({ type: 'dynamic', field: 'product.brand', x: 5, y: 5, width: 40, height: 4, z: 1,
        style: { fontSizeMm: 3, fontWeight: 700, color: LIME_DEEP, textTransform: 'uppercase', letterSpacingMm: 0.4 },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'product.name', x: 5, y: 11, width: 60, height: 13, z: 2,
        style: { fontSizeMm: 6, fontWeight: 700, color: GRAPHITE, lineHeightFactor: 1.12 } }),
      el({ type: 'line', x: 5, y: 27, width: 60, height: 0.4, z: 3,
        box: { strokeColor: BORDER, strokeWidthMm: 0.4 } }),
      el({ type: 'dynamic', field: 'pricing.current', x: 5, y: 32, width: 34, height: 11, z: 4,
        style: { fontSizeMm: 8.5, fontWeight: 800, color: GRAPHITE } }),
      el({ type: 'dynamic', field: 'pricing.original', x: 40, y: 34, width: 24, height: 6, z: 5,
        style: { fontSizeMm: 4, fontWeight: 500, color: INK_SECONDARY, lineThrough: true, align: 'right' },
        visibility: 'onlyDiscounted' }),
      el({ type: 'qr', qrSource: 'product', x: 48, y: 6, width: 16, height: 16, z: 6, style: { color: GRAPHITE } }),
    ],
    printPreferences: { mode: 'standard', paper: 'A6', marginMm: 6, gapMm: 3, blackWhite: false },
  },
  {
    id: 'discount',
    nameKey: 'priceLabels.presets.discount.name',
    name: 'Discount',
    descriptionKey: 'priceLabels.presets.discount.desc',
    widthMm: 60,
    heightMm: 40,
    orientation: 'landscape',
    layout: { backgroundColor: SURFACE, marginMm: DEFAULT_MARGIN },
    elements: [
      el({ type: 'rect', x: 42, y: 2, width: 16, height: 10, z: 1, rotation: 0,
        box: { fillColor: DANGER, radiusMm: 2 }, visibility: 'onlyDiscounted' }),
      el({ type: 'dynamic', field: 'pricing.discountPercent', x: 42, y: 2.5, width: 16, height: 9, z: 2,
        style: { fontSizeMm: 5.5, fontWeight: 800, color: SURFACE, align: 'center' },
        visibility: 'onlyDiscounted' }),
      el({ type: 'dynamic', field: 'product.name', x: 4, y: 6, width: 38, height: 14, z: 3,
        style: { fontSizeMm: 5, fontWeight: 700, color: GRAPHITE, lineHeightFactor: 1.1 } }),
      el({ type: 'dynamic', field: 'pricing.original', x: 4, y: 22, width: 24, height: 5, z: 4,
        style: { fontSizeMm: 3.6, fontWeight: 500, color: INK_SECONDARY, lineThrough: true },
        visibility: 'onlyDiscounted' }),
      el({ type: 'dynamic', field: 'pricing.current', x: 4, y: 27, width: 34, height: 10, z: 5,
        style: { fontSizeMm: 8, fontWeight: 800, color: DANGER } }),
      el({ type: 'qr', qrSource: 'product', x: 44, y: 24, width: 13, height: 13, z: 6, style: { color: GRAPHITE } }),
    ],
    printPreferences: { mode: 'thermal' },
  },
  {
    id: 'product-card',
    nameKey: 'priceLabels.presets.productCard.name',
    name: 'Product Card',
    descriptionKey: 'priceLabels.presets.productCard.desc',
    widthMm: 90,
    heightMm: 50,
    orientation: 'landscape',
    layout: { backgroundColor: SURFACE, borderColor: BORDER, borderWidthMm: 0.4, marginMm: { top: 4, right: 4, bottom: 4, left: 4 } },
    elements: [
      el({ type: 'dynamic', field: 'product.image', x: 5, y: 5, width: 34, height: 34, z: 1,
        image: { fit: 'cover', radiusMm: 1.5 }, visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'product.brand', x: 44, y: 6, width: 40, height: 4, z: 2,
        style: { fontSizeMm: 2.8, fontWeight: 700, color: LIME_DEEP, textTransform: 'uppercase', letterSpacingMm: 0.35 },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'product.name', x: 44, y: 11, width: 41, height: 14, z: 3,
        style: { fontSizeMm: 5, fontWeight: 700, color: GRAPHITE, lineHeightFactor: 1.12 } }),
      el({ type: 'dynamic', field: 'product.category', x: 44, y: 26, width: 41, height: 4, z: 4,
        style: { fontSizeMm: 2.8, fontWeight: 500, color: INK_SECONDARY },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'pricing.current', x: 44, y: 33, width: 28, height: 9, z: 5,
        style: { fontSizeMm: 6.5, fontWeight: 800, color: GRAPHITE } }),
      el({ type: 'dynamic', field: 'pricing.original', x: 72, y: 35, width: 13, height: 5, z: 6,
        style: { fontSizeMm: 3.4, fontWeight: 500, color: INK_SECONDARY, lineThrough: true, align: 'right' },
        visibility: 'onlyDiscounted' }),
      el({ type: 'barcode', barcodeSymbology: 'ean13', barcodeField: 'product.barcode', x: 5, y: 42, width: 34, height: 6, z: 7,
        style: { color: GRAPHITE, fontSizeMm: 2.6 }, visibility: 'onlyWhenHasData' }),
    ],
    printPreferences: { mode: 'standard', paper: 'A4', marginMm: 8, gapMm: 3 },
  },
  {
    id: 'compact',
    nameKey: 'priceLabels.presets.compact.name',
    name: 'Compact',
    descriptionKey: 'priceLabels.presets.compact.desc',
    widthMm: 40,
    heightMm: 25,
    orientation: 'landscape',
    layout: { backgroundColor: SURFACE, marginMm: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
    elements: [
      el({ type: 'dynamic', field: 'product.name', x: 2, y: 2, width: 26, height: 9, z: 1,
        style: { fontSizeMm: 3.4, fontWeight: 700, color: GRAPHITE, lineHeightFactor: 1.05 } }),
      el({ type: 'dynamic', field: 'product.sku', x: 2, y: 12, width: 20, height: 3, z: 2,
        style: { fontSizeMm: 2, fontWeight: 500, color: INK_SECONDARY },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'pricing.current', x: 2, y: 16, width: 26, height: 7, z: 3,
        style: { fontSizeMm: 5.5, fontWeight: 800, color: GRAPHITE } }),
      el({ type: 'qr', qrSource: 'product', x: 28, y: 3, width: 10, height: 10, z: 4, style: { color: GRAPHITE } }),
    ],
    printPreferences: { mode: 'thermal' },
  },
  {
    id: 'showroom',
    nameKey: 'priceLabels.presets.showroom.name',
    name: 'Showroom',
    descriptionKey: 'priceLabels.presets.showroom.desc',
    widthMm: 100,
    heightMm: 150,
    orientation: 'portrait',
    layout: { backgroundColor: SURFACE, marginMm: { top: 6, right: 6, bottom: 6, left: 6 } },
    elements: [
      el({ type: 'dynamic', field: 'store.name', x: 8, y: 8, width: 60, height: 6, z: 1,
        style: { fontSizeMm: 4, fontWeight: 700, color: LIME_DEEP, letterSpacingMm: 0.3 },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'product.image', x: 8, y: 18, width: 84, height: 70, z: 2,
        image: { fit: 'contain' }, visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'product.name', x: 8, y: 92, width: 84, height: 16, z: 3,
        style: { fontSizeMm: 8, fontWeight: 700, color: GRAPHITE, lineHeightFactor: 1.12 } }),
      el({ type: 'dynamic', field: 'product.specs', x: 8, y: 110, width: 84, height: 16, z: 4,
        style: { fontSizeMm: 3.4, fontWeight: 500, color: INK_SECONDARY, lineHeightFactor: 1.3 },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'pricing.current', x: 8, y: 128, width: 50, height: 12, z: 5,
        style: { fontSizeMm: 11, fontWeight: 800, color: GRAPHITE } }),
      el({ type: 'dynamic', field: 'pricing.original', x: 60, y: 131, width: 20, height: 6, z: 6,
        style: { fontSizeMm: 4, fontWeight: 500, color: INK_SECONDARY, lineThrough: true, align: 'right' },
        visibility: 'onlyDiscounted' }),
      el({ type: 'qr', qrSource: 'product', x: 80, y: 124, width: 14, height: 14, z: 7, style: { color: GRAPHITE } }),
    ],
    printPreferences: { mode: 'standard', paper: 'A4', marginMm: 6, gapMm: 2 },
  },
  {
    id: 'monochrome',
    nameKey: 'priceLabels.presets.monochrome.name',
    name: 'Monochrome',
    descriptionKey: 'priceLabels.presets.monochrome.desc',
    widthMm: 60,
    heightMm: 40,
    orientation: 'landscape',
    layout: { backgroundColor: SURFACE, borderColor: GRAPHITE, borderWidthMm: 0.5, marginMm: DEFAULT_MARGIN },
    elements: [
      el({ type: 'dynamic', field: 'product.name', x: 4, y: 5, width: 52, height: 12, z: 1,
        style: { fontSizeMm: 5, fontWeight: 700, color: GRAPHITE, lineHeightFactor: 1.1 } }),
      el({ type: 'dynamic', field: 'product.sku', x: 4, y: 19, width: 30, height: 4, z: 2,
        style: { fontSizeMm: 2.6, fontWeight: 500, color: GRAPHITE },
        visibility: 'onlyWhenHasData' }),
      el({ type: 'dynamic', field: 'pricing.current', x: 4, y: 26, width: 30, height: 10, z: 3,
        style: { fontSizeMm: 8, fontWeight: 800, color: GRAPHITE } }),
      el({ type: 'barcode', barcodeSymbology: 'ean13', barcodeField: 'product.barcode', x: 34, y: 24, width: 22, height: 12, z: 4,
        style: { color: GRAPHITE, fontSizeMm: 2.4 }, visibility: 'onlyWhenHasData' }),
    ],
    printPreferences: { mode: 'thermal', blackWhite: true },
  },
  {
    id: 'blank',
    nameKey: 'priceLabels.presets.blank.name',
    name: 'Blank',
    descriptionKey: 'priceLabels.presets.blank.desc',
    widthMm: 60,
    heightMm: 40,
    orientation: 'landscape',
    layout: { backgroundColor: SURFACE, marginMm: DEFAULT_MARGIN, showGrid: true, gridMm: 5 },
    elements: [],
    printPreferences: { mode: 'thermal' },
  },
];

const BRAND = { LIME, LIME_DEEP, LIME_WASH, GRAPHITE, INK_SECONDARY, SURFACE, BORDER, DANGER };

/** Fresh element ids so instantiating a preset never collides with an existing canvas. */
export function instantiatePreset(preset: PriceLabelTemplatePreset): {
  name: string;
  widthMm: number;
  heightMm: number;
  orientation: LabelOrientation;
  layout: LabelCanvasLayout;
  elements: LabelElement[];
  printPreferences: PriceLabelPrintPreferences | null;
} {
  const stamp = Date.now().toString(36);
  const elements = preset.elements.map((element, index) => ({
    ...element,
    id: `${preset.id}-${stamp}-${index}`,
  }));
  return {
    name: preset.name,
    widthMm: preset.widthMm,
    heightMm: preset.heightMm,
    orientation: preset.orientation,
    layout: { ...preset.layout, ...(preset.layout.marginMm ? { marginMm: { ...preset.layout.marginMm } } : {}) },
    elements,
    printPreferences: preset.printPreferences ? { ...preset.printPreferences } : null,
  };
}

export const PRESET_BRAND_COLORS = BRAND;
