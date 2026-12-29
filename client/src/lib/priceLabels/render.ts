import type { LabelElement, PriceLabelData, StoreInfo, DynamicFieldKey } from './types';
import { normalizeEan13, encodeEan13, encodeCode128 } from './barcode';
import { encodeQr } from './qr';

/**
 * The shared, framework-free render model (§11).
 *
 * Preview, PDF and the physical print surface all consume THIS module and nothing
 * else, so a sticker looks identical on screen and on paper — there is exactly one
 * definition of what an element resolves to and when it is drawn. Every function is
 * pure: given the same template + real data block it always yields the same result,
 * and it never fabricates a value. An absent optional field resolves to `null`, which
 * the canvas uses to hide the element, so `undefined`/`NaN`/empty strings never reach
 * the printed page (§4).
 */

export type LabelLocale = 'hy' | 'ru';

export interface RenderContext {
  /** The live block for this sellable, or null while unresolved / for the blank designer canvas. */
  data: PriceLabelData | null;
  store: StoreInfo;
  locale: LabelLocale;
}

type Localized = { hy?: string | null; ru?: string | null } | null | undefined;

function pick(localized: Localized, locale: LabelLocale): string | null {
  if (!localized) return null;
  const value = localized[locale] ?? localized.hy ?? localized.ru ?? null;
  const text = typeof value === 'string' ? value.trim() : '';
  return text === '' ? null : text;
}

function trimOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = typeof value === 'string' ? value : String(value);
  const out = text.trim();
  return out === '' ? null : out;
}

// --- money formatting -----------------------------------------------------

const CURRENCY_LOCALE: Record<LabelLocale, string> = { hy: 'hy-AM', ru: 'ru-RU' };
// Armenian dram sign is not always emitted by Intl across engines; map the code.
const CURRENCY_SYMBOL: Record<string, string> = { AMD: '֏', RUB: '₽', USD: '$', EUR: '€' };

/**
 * Format an engine-returned major-unit amount for print. Falls back to the bare
 * number + code when a locale cannot format the currency, and returns null for a
 * missing price so the caller hides the element rather than printing "0".
 */
export function formatMoney(major: number | null, currency: string | null, locale: LabelLocale): string | null {
  if (major === null || !Number.isFinite(major)) return null;
  const code = (currency || 'AMD').toUpperCase();
  try {
    const formatted = new Intl.NumberFormat(CURRENCY_LOCALE[locale], {
      style: 'currency',
      currency: code,
      maximumFractionDigits: Number.isInteger(major) ? 0 : 2,
      minimumFractionDigits: 0,
    }).format(major);
    return formatted;
  } catch {
    const symbol = CURRENCY_SYMBOL[code] ?? `${code} `;
    const number = new Intl.NumberFormat(CURRENCY_LOCALE[locale], { maximumFractionDigits: 2 }).format(major);
    return `${number} ${symbol}`.trim();
  }
}

function formatDate(iso: string | null, locale: LabelLocale): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(CURRENCY_LOCALE[locale], { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
}

/** Resolve a variant colour/size from its combination when first-class fields are empty. */
function combinationValue(variant: PriceLabelData['variant'], key: string, locale: LabelLocale): string | null {
  const raw = variant?.combination?.[key];
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') return pick(raw as Localized, locale);
  return trimOrNull(raw);
}

// --- field resolution -----------------------------------------------------

/**
 * The one place a dynamic field becomes text. Returns null when the underlying
 * real data is missing (never a placeholder), which drives conditional visibility.
 */
export function resolveFieldValue(field: DynamicFieldKey, ctx: RenderContext): string | null {
  const { data, store, locale } = ctx;
  switch (field) {
    case 'store.logo':
      return trimOrNull(store.logoUrl);
    case 'store.name':
      return pick(store.name, locale);
    case 'store.website':
      return trimOrNull(store.website);
    case 'store.phone':
      return trimOrNull(store.phone);
    case 'store.address':
      return pick(store.address, locale);
    default:
      break;
  }

  // Everything below needs a resolved product block.
  if (data === null || !data.resolved) return null;
  const product = data.product;
  const variant = data.variant;
  const pricing = data.pricing;

  switch (field) {
    case 'product.name':
      return pick(product.name, locale) ?? pick(product.name, locale === 'hy' ? 'ru' : 'hy');
    case 'product.nameHy':
      return pick(product.name, 'hy');
    case 'product.nameRu':
      return pick(product.name, 'ru');
    case 'product.brand':
      return trimOrNull(product.brandName);
    case 'product.category':
      return pick(product.categoryName, locale);
    case 'product.internalCode':
      return trimOrNull(product.internalCode);
    case 'product.sku':
      return trimOrNull(variant?.sku ?? product.sku);
    case 'product.barcode':
      return normalizeEan13(product.barcode ?? product.gtin) ?? trimOrNull(product.barcode ?? product.gtin);
    case 'product.model':
      return trimOrNull(product.manufacturerModel);
    case 'product.unit':
      return trimOrNull(product.unit);
    case 'product.image':
      return trimOrNull(variant?.imageUrl ?? product.imageUrl);
    case 'product.url':
      return trimOrNull(data.url);
    case 'product.variant':
      return pick(variant?.label, locale);
    case 'product.variantSku':
      return trimOrNull(variant?.sku);
    case 'product.color':
      return trimOrNull(variant?.colorHex) ?? combinationValue(variant, 'color', locale) ?? combinationValue(variant, 'colour', locale);
    case 'product.size':
      return trimOrNull(variant?.size) ?? combinationValue(variant, 'size', locale);
    case 'product.finish':
      return trimOrNull(variant?.finish) ?? combinationValue(variant, 'finish', locale);
    case 'product.specs':
      return specsToText(product.specs, locale);
    case 'pricing.current':
      return formatMoney(pricing.current, pricing.currency, locale);
    case 'pricing.original':
      return pricing.hasDiscount ? formatMoney(pricing.original, pricing.currency, locale) : null;
    case 'pricing.discountPercent':
      return pricing.hasDiscount && pricing.discountPercent > 0 ? `−${Math.round(pricing.discountPercent)}%` : null;
    case 'pricing.discountAmount':
      return pricing.hasDiscount ? formatMoney(pricing.discount, pricing.currency, locale) : null;
    case 'pricing.currency': {
      const code = (pricing.currency || '').toUpperCase();
      return code === '' ? null : (CURRENCY_SYMBOL[code] ?? code);
    }
    case 'pricing.promoName':
      return pricing.promo ? pick(pricing.promo.name, locale) : null;
    case 'pricing.promoEnds':
      return pricing.promo ? formatDate(pricing.promo.endsAt, locale) : null;
    default:
      return null;
  }
}

function specsToText(specs: PriceLabelData['product']['specs'], locale: LabelLocale): string | null {
  if (!specs || specs.length === 0) return null;
  const lines = specs
    .map((s) => {
      const key = pick(s.key, locale);
      const value = pick(s.value, locale);
      return key && value ? `${key}: ${value}` : null;
    })
    .filter((l): l is string => l !== null);
  return lines.length > 0 ? lines.join('\n') : null;
}

// --- conditional visibility ----------------------------------------------

/** Whether an element should be drawn for this data block (§6 conditional rules). */
export function isElementVisible(element: LabelElement, ctx: RenderContext): boolean {
  if (element.visible === false) return false;
  const condition = element.visibility ?? 'always';
  const hasDiscount = Boolean(ctx.data?.pricing?.hasDiscount);
  const pricingResolved = Boolean(ctx.data?.pricing?.resolved);

  switch (condition) {
    case 'always':
      return true;
    case 'onlyDiscounted':
      // A discount element is meaningless (and forbidden) without a real, resolved discount.
      return hasDiscount && pricingResolved;
    case 'onlyNotDiscounted':
      return pricingResolved && !hasDiscount;
    case 'onlyWhenHasData':
      return hasElementContent(element, ctx);
    default:
      return true;
  }
}

/** True when the element resolves to something printable — used to hide empty slots. */
export function hasElementContent(element: LabelElement, ctx: RenderContext): boolean {
  switch (element.type) {
    case 'text':
      return trimOrNull(element.text) !== null;
    case 'dynamic':
      if (!element.field) return false;
      if (element.field === 'product.image' || element.field === 'store.logo') {
        return resolveImageSrc(element, ctx) !== null;
      }
      return resolveFieldValue(element.field, ctx) !== null;
    case 'image':
      return trimOrNull(element.src) !== null;
    case 'qr':
      return resolveQrValue(element, ctx) !== null;
    case 'barcode':
      return resolveBarcodeValue(element, ctx) !== null;
    case 'line':
    case 'rect':
    case 'circle':
      return true;
    default:
      return true;
  }
}

/** The destination a QR element encodes (§8 default = the real public product URL). */
export function resolveQrValue(element: LabelElement, ctx: RenderContext): string | null {
  const source = element.qrSource ?? 'product';
  if (source === 'product') return trimOrNull(ctx.data?.url) ?? trimOrNull(element.qrUrl);
  if (source === 'website') return trimOrNull(ctx.store.website) ?? trimOrNull(element.qrUrl);
  return trimOrNull(element.qrUrl) ?? trimOrNull(element.fallbackText);
}

/** The value a barcode element encodes — validated, never invented (§8). */
export function resolveBarcodeValue(element: LabelElement, ctx: RenderContext): string | null {
  const fixed = trimOrNull(element.barcodeValue);
  if (fixed !== null) return element.barcodeSymbology === 'ean13' ? normalizeEan13(fixed) : fixed;
  const fromField = element.barcodeField ? resolveFieldValue(element.barcodeField, ctx) : null;
  const candidate = fromField ?? resolveFieldValue('product.barcode', ctx);
  return element.barcodeSymbology === 'ean13' ? normalizeEan13(candidate) : candidate;
}

/** The image URL a `dynamic`/`image` element resolves to, or null to hide it. */
export function resolveImageSrc(element: LabelElement, ctx: RenderContext): string | null {
  if (element.type === 'image') return trimOrNull(element.src);
  if (element.type === 'dynamic' && (element.field === 'product.image' || element.field === 'store.logo')) {
    return resolveFieldValue(element.field, ctx);
  }
  return null;
}

/**
 * Pre-compute the QR matrix for a value so the renderer and the print path share one
 * encoding pass and never re-encode inside a render loop. Returns null when the value
 * is missing or the payload is too long, so the caller hides the element honestly.
 */
export function qrMatrixFor(value: string | null) {
  if (value === null) return null;
  try {
    return encodeQr(value, 'M');
  } catch {
    return null;
  }
}

/** Encode a barcode pattern, honouring the chosen symbology; null if unencodable. */
export function barcodePatternFor(symbology: 'ean13' | 'code128', value: string | null) {
  if (value === null) return null;
  return symbology === 'ean13' ? encodeEan13(value) : encodeCode128(value);
}
