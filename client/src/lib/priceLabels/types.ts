/**
 * Visual Price Label Designer — shared client types.
 *
 * Everything that persists into a reusable template lives here: millimetre
 * geometry (NEVER pixels — §2/§3), the typed element model the canvas renders and
 * the print surface consumes through one shared renderer, and the shape of the
 * real data block the backend returns for a sellable (§6). Store identity is bound
 * from Store Settings on the client, so it is intentionally not part of the
 * backend product payload.
 */

export type LabelElementType =
  | 'text'
  | 'image'
  | 'dynamic'
  | 'qr'
  | 'barcode'
  | 'line'
  | 'rect'
  | 'circle';

export type LabelOrientation = 'portrait' | 'landscape';

/** The canonical dynamic fields a label can bind to real, live data (§4). */
export type DynamicFieldKey =
  // Product
  | 'product.name'
  | 'product.nameHy'
  | 'product.nameRu'
  | 'product.brand'
  | 'product.category'
  | 'product.internalCode'
  | 'product.sku'
  | 'product.barcode'
  | 'product.model'
  | 'product.unit'
  | 'product.image'
  | 'product.url'
  | 'product.variant'
  | 'product.variantSku'
  | 'product.color'
  | 'product.size'
  | 'product.finish'
  | 'product.specs'
  // Pricing (§6 — the real engine numbers, never a cache)
  | 'pricing.current'
  | 'pricing.original'
  | 'pricing.discountPercent'
  | 'pricing.discountAmount'
  | 'pricing.currency'
  | 'pricing.promoName'
  | 'pricing.promoEnds'
  // Store (bound client-side from Store Settings)
  | 'store.logo'
  | 'store.name'
  | 'store.website'
  | 'store.phone'
  | 'store.address';

/**
 * Conditional visibility (§6). Discount elements (crossed-out original, badge,
 * promo name) are hidden unless the product is actually discounted; a variant
 * block is hidden on a product with no selected variant; "onlyWhenHasData" hides
 * any field that resolves empty so a sticker never prints null/undefined.
 */
export type VisibilityCondition =
  | 'always'
  | 'onlyDiscounted'
  | 'onlyNotDiscounted'
  | 'onlyWhenHasData';

export type TextAlign = 'left' | 'center' | 'right';
export type TextTransform = 'none' | 'uppercase' | 'capitalize';

export interface LabelTextStyle {
  fontFamily?: string;
  /** Physical glyph height in millimetres — a print measurement, not a CSS px. */
  fontSizeMm?: number;
  fontWeight?: number;
  italic?: boolean;
  underline?: boolean;
  lineThrough?: boolean;
  color?: string;
  align?: TextAlign;
  letterSpacingMm?: number;
  lineHeightFactor?: number;
  textTransform?: TextTransform;
}

export interface LabelBoxStyle {
  fillColor?: string;
  strokeColor?: string;
  strokeWidthMm?: number;
  radiusMm?: number;
  opacity?: number;
}

export interface LabelImageStyle {
  fit?: 'contain' | 'cover' | 'fill';
  radiusMm?: number;
  opacity?: number;
}

/**
 * One element on the canvas. Geometry is millimetre-based and relative to the
 * top-left of the label; `rotation` is degrees clockwise about the element centre;
 * `z` is the stacking order. Static `text`/`image` carry their literal content;
 * a `dynamic` element carries a `field` reference re-bound to real data at
 * render/print time (§4/§12).
 */
export interface LabelElement {
  id: string;
  type: LabelElementType;
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  z?: number;
  locked?: boolean;
  groupId?: string | null;
  visible?: boolean;

  // Type-specific content.
  text?: string;                 // type: 'text'
  field?: DynamicFieldKey;       // type: 'dynamic'
  src?: string;                  // type: 'image' — absolute media URL
  qrSource?: 'product' | 'website' | 'custom';   // type: 'qr'
  qrUrl?: string;                // custom/website destination when qrSource != product
  barcodeSymbology?: 'ean13' | 'code128';        // type: 'barcode'
  barcodeValue?: string;         // fixed value; when empty the bound field is used
  barcodeField?: DynamicFieldKey;

  style?: LabelTextStyle;
  box?: LabelBoxStyle;
  image?: LabelImageStyle;
  visibility?: VisibilityCondition;
  // Optional field reference used by qr/barcode to pick the live value at render.
  fallbackText?: string;
}

export interface LabelCanvasLayout {
  backgroundColor?: string;
  borderColor?: string;
  borderWidthMm?: number;
  radiusMm?: number;
  /** Safe-area insets; content is guided to stay inside these margins (§2). */
  marginMm?: { top: number; right: number; bottom: number; left: number };
  showGrid?: boolean;
  gridMm?: number;
  showCutGuides?: boolean;
}

export interface PriceLabelPrintPreferences {
  mode: 'standard' | 'thermal';
  paper?: string;               // 'A4' | 'A5' | 'A6' | 'A3' | 'custom'
  customWidthMm?: number;
  customHeightMm?: number;
  landscape?: boolean;
  marginMm?: number;
  gapMm?: number;
  perPage?: number;
  offsetXmm?: number;
  offsetYmm?: number;
  blackWhite?: boolean;
}

/** Client mirror of server PriceLabelTemplateResource. */
export interface PriceLabelTemplate {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  orientation: LabelOrientation;
  layout: LabelCanvasLayout;
  elements: LabelElement[];
  printPreferences: PriceLabelPrintPreferences | null;
  isDefault: boolean;
  schemaVersion: number;
  version: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** Payload sent to create/update a template (server snake_case boundary). */
export interface PriceLabelTemplatePayload {
  name: string;
  width_mm: number;
  height_mm: number;
  orientation: LabelOrientation;
  layout: LabelCanvasLayout;
  elements: LabelElement[];
  print_preferences?: PriceLabelPrintPreferences | null;
  is_default?: boolean;
  schema_version?: number;
  expectedVersion?: number;
}

export interface SellableTarget {
  type: 'product' | 'variant';
  id: number;
}

export interface LabelPricing {
  resolved: boolean;
  currency: string | null;
  currentMinor: number | null;
  current: number | null;
  originalMinor: number | null;
  original: number | null;
  discountMinor: number | null;
  discount: number | null;
  discountPercent: number;
  hasDiscount: boolean;
  promo: {
    id: string;
    name: { hy: string; ru: string };
    active: boolean;
    startsAt: string | null;
    endsAt: string | null;
  } | null;
}

/** A single block from POST /admin/price-labels/labels, keyed "type:id". */
export interface PriceLabelData {
  sellableType: 'product' | 'variant';
  sellableId: string;
  productId: string;
  slug: string;
  url: string;
  resolved: boolean;
  product: {
    name: { hy: string; ru: string };
    /** Permanent, admin-only `LX-…` internal code, distinct from the manufacturer SKU. */
    internalCode?: string | null;
    sku: string | null;
    brandName: string | null;
    categoryName: { hy: string; ru: string } | null;
    manufacturerModel: string | null;
    barcode: string | null;
    gtin: string | null;
    unit: string | null;
    imageUrl: string | null;
    imageUrls: string[];
    specs: Array<{ key: { hy: string; ru: string }; value: { hy: string; ru: string } }>;
  };
  variant: {
    id: string;
    sku: string | null;
    label: { hy: string; ru: string };
    combination: Record<string, unknown>;
    colorHex: string | null;
    finish: string | null;
    size: string | null;
    imageUrl: string | null;
  } | null;
  pricing: LabelPricing;
}

export interface StoreInfo {
  logoUrl: string | null;
  name: { hy: string; ru: string };
  website: string;
  phone: string;
  address: { hy: string; ru: string };
}
