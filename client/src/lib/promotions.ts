import type {
  AdminProduct,
  LocalizedString,
  ProductDiscount,
  PromoRule,
} from '../services/types';
import { computeRawDiscountedPrice, roundToNearest10 } from './pricing';

/**
 * Promotion read model.
 *
 * Product-level discounts and category/brand promo rules are stored in two
 * separate collections but they are ONE domain concept for the administrator.
 * This module folds both into a single `PromotionRecord` list so the central
 * «Ակցիաներ և զեղչեր» / «Акции и скидки» page, the product editor summary and
 * the conflict detector all read the same shape.
 *
 * Pricing itself never moves here: `resolveProductPricing` remains the single
 * engine. This module only reads the stored terms and the engine output.
 */

export type PromotionKind = 'product' | 'category' | 'brand';

export type PromotionLifecycle =
  | 'draft'
  | 'scheduled'
  | 'active'
  | 'paused'
  | 'finished'
  | 'archived';

export type PromotionPreviewRow = {
  productId: string;
  name: LocalizedString;
  sku: string;
  basePrice: number;
  finalPrice: number;
  discountPercent: number;
  /** False when the terms are invalid for this product (never fake a price). */
  valid: boolean;
  /** Admin-only fields; managers receive cost = 0 from the API. */
  belowCost: boolean;
  marginPercent?: number;
};

export type PromotionRecord = {
  /** `campaignId` for product campaigns, rule id for category/brand rules. */
  id: string;
  kind: PromotionKind;
  name?: LocalizedString;
  discount: ProductDiscount;
  /** Category or brand id for rule records. */
  targetId?: string;
  version?: number;
  productIds: string[];
  products: PromotionPreviewRow[];
  lifecycle: PromotionLifecycle;
  /** Number of affected products that another promotion wins on. */
  conflictCount: number;
};

export type PromotionConflict = {
  productId: string;
  promotionIds: string[];
  winnerId?: string;
  winnerPrice?: number;
};

/** The base (pre-discount) price stored on the product record. */
export function productBasePrice(
  product: Pick<AdminProduct, 'price' | 'originalPrice'>,
): number {
  if (
    typeof product.originalPrice === 'number' &&
    Number.isFinite(product.originalPrice) &&
    product.originalPrice > 0
  ) {
    return Math.max(product.originalPrice, product.price);
  }
  return product.price;
}

/** Stable campaign key for a product-level discount record. */
export function productCampaignKey(
  productId: string,
  discount: ProductDiscount,
): string {
  if (discount.campaignId) return discount.campaignId;
  if (discount.name && (discount.name.hy || discount.name.ru)) {
    return [
      'legacy',
      discount.name.hy,
      discount.name.ru,
      discount.type,
      discount.value,
      discount.startsAt ?? '',
      discount.endsAt ?? '',
    ].join('|');
  }
  return `product:${productId}`;
}

type WindowState = 'before' | 'inside' | 'after';

function windowState(
  discount: Pick<ProductDiscount, 'startsAt' | 'endsAt'>,
  nowMs: number,
): WindowState {
  const startsMs = discount.startsAt ? Date.parse(discount.startsAt) : NaN;
  const endsMs = discount.endsAt ? Date.parse(discount.endsAt) : NaN;
  if (Number.isFinite(endsMs) && nowMs > endsMs) return 'after';
  if (Number.isFinite(startsMs) && nowMs < startsMs) return 'before';
  return 'inside';
}

/**
 * Lifecycle shown in the admin table. `finished` also covers inactive promos
 * whose end date already passed; `paused` is an inactive promo that still has
 * a live/future window and can be resumed.
 */
export function promotionLifecycle(
  discount: ProductDiscount,
  nowMs = Date.now(),
): PromotionLifecycle {
  if (discount.archived) return 'archived';
  if (discount.draft) return 'draft';
  const state = windowState(discount, nowMs);
  if (!discount.active) {
    return state === 'after' ? 'finished' : 'paused';
  }
  if (state === 'before') return 'scheduled';
  if (state === 'after') return 'finished';
  return 'active';
}

const LIFECYCLE_TAB: Record<PromotionLifecycle, 'active' | 'scheduled' | 'finished' | 'drafts'> = {
  active: 'active',
  scheduled: 'scheduled',
  paused: 'active',
  finished: 'finished',
  archived: 'finished',
  draft: 'drafts',
};

export function lifecycleTab(
  lifecycle: PromotionLifecycle,
): 'active' | 'scheduled' | 'finished' | 'drafts' {
  return LIFECYCLE_TAB[lifecycle];
}

/** Preview one product's price under one set of terms, mirroring the engine. */
export function previewPromotionRow(
  product: Pick<AdminProduct, 'id' | 'name' | 'sku' | 'price' | 'originalPrice' | 'cost'>,
  discount: Pick<ProductDiscount, 'type' | 'value'>,
  nowMs = Date.now(),
): PromotionPreviewRow {
  const basePrice = productBasePrice(product);
  const raw = computeRawDiscountedPrice(basePrice, discount);
  const valid = basePrice > 0 && raw > 0 && raw < basePrice;
  const finalPrice = valid ? raw : basePrice;
  const discountPercent = valid
    ? Math.max(1, Math.round(((basePrice - finalPrice) / basePrice) * 100))
    : 0;
  const belowCost =
    valid &&
    typeof product.cost === 'number' &&
    product.cost > 0 &&
    finalPrice < product.cost;
  const marginPercent =
    product.cost > 0 && finalPrice > 0
      ? Math.round(((finalPrice - product.cost) / finalPrice) * 1000) / 10
      : undefined;
  return {
    productId: product.id,
    name: product.name,
    sku: product.sku,
    basePrice,
    finalPrice,
    discountPercent,
    valid,
    belowCost,
    ...(marginPercent !== undefined ? { marginPercent } : {}),
  };
}

function buildRecordFromProducts(
  id: string,
  members: AdminProduct[],
  discount: ProductDiscount,
  nowMs: number,
): PromotionRecord {
  const rows = members.map((product) => previewPromotionRow(product, discount, nowMs));
  return {
    id,
    kind: 'product',
    ...(discount.name ? { name: discount.name } : {}),
    discount,
    productIds: members.map((product) => product.id),
    products: rows,
    lifecycle: promotionLifecycle(discount, nowMs),
    conflictCount: 0,
  };
}

function buildRecordFromRule(
  rule: PromoRule,
  products: AdminProduct[],
  nowMs: number,
): PromotionRecord {
  const members = products.filter((product) =>
    rule.targetType === 'category'
      ? product.categoryId === rule.targetId
      : product.brandId === rule.targetId,
  );
  const rows = members.map((product) =>
    previewPromotionRow(product, rule.discount, nowMs),
  );
  return {
    id: rule.id,
    kind: rule.targetType,
    ...(rule.discount.name ? { name: rule.discount.name } : {}),
    discount: rule.discount,
    targetId: rule.targetId,
    ...(typeof rule.version === 'number' ? { version: rule.version } : {}),
    productIds: members.map((product) => product.id),
    products: rows,
    lifecycle: promotionLifecycle(rule.discount, nowMs),
    conflictCount: 0,
  };
}

function termsOverlap(
  a: Pick<ProductDiscount, 'startsAt' | 'endsAt'>,
  b: Pick<ProductDiscount, 'startsAt' | 'endsAt'>,
): boolean {
  const aStart = a.startsAt ? Date.parse(a.startsAt) : -Infinity;
  const aEnd = a.endsAt ? Date.parse(a.endsAt) : Infinity;
  const bStart = b.startsAt ? Date.parse(b.startsAt) : -Infinity;
  const bEnd = b.endsAt ? Date.parse(b.endsAt) : Infinity;
  return (Number.isNaN(aStart) ? -Infinity : aStart) < (Number.isNaN(bEnd) ? Infinity : bEnd) &&
    (Number.isNaN(bStart) ? -Infinity : bStart) < (Number.isNaN(aEnd) ? Infinity : aEnd);
}

/** Documented precedence: product-level wins ties against category/brand rules. */
function precedenceRank(kind: PromotionKind): number {
  return kind === 'product' ? 0 : kind === 'category' ? 1 : 2;
}

/**
 * Detects promotions that compete for the same product. The pricing engine
 * always picks the lowest final price, and a product-level discount wins an
 * exact tie — that rule is documented and surfaced, never silently applied.
 */
export function analyzePromotionConflicts(
  records: PromotionRecord[],
): { conflicts: PromotionConflict[]; conflictCountById: Record<string, number> } {
  const byProduct = new Map<string, PromotionRecord[]>();
  for (const record of records) {
    if (record.lifecycle !== 'active' && record.lifecycle !== 'scheduled') continue;
    for (const productId of record.productIds) {
      const list = byProduct.get(productId);
      if (list) list.push(record);
      else byProduct.set(productId, [record]);
    }
  }

  const conflicts: PromotionConflict[] = [];
  const conflictCountById: Record<string, number> = {};

  for (const [productId, candidates] of byProduct) {
    const competing: { record: PromotionRecord; row: PromotionPreviewRow }[] = [];
    for (const record of candidates) {
      const row = record.products.find((r) => r.productId === productId);
      if (!row || !row.valid) continue;
      if (competing.some((c) => !termsOverlap(c.record.discount, record.discount))) {
        continue;
      }
      competing.push({ record, row });
    }
    if (competing.length < 2) continue;

    competing.sort((a, b) => {
      if (a.row.finalPrice !== b.row.finalPrice) {
        return a.row.finalPrice - b.row.finalPrice;
      }
      return precedenceRank(a.record.kind) - precedenceRank(b.record.kind);
    });
    const winner = competing[0];

    conflicts.push({
      productId,
      promotionIds: competing.map((c) => c.record.id),
      winnerId: winner.record.id,
      winnerPrice: winner.row.finalPrice,
    });
    for (const c of competing) {
      conflictCountById[c.record.id] = (conflictCountById[c.record.id] ?? 0) + 1;
    }
  }

  return { conflicts, conflictCountById };
}

export type BuildPromotionRecordsInput = {
  products: AdminProduct[];
  rules: PromoRule[];
  nowMs?: number;
};

/** Folds product discounts + promo rules into the unified admin list. */
export function buildPromotionRecords({
  products,
  rules,
  nowMs = Date.now(),
}: BuildPromotionRecordsInput): {
  records: PromotionRecord[];
  conflicts: PromotionConflict[];
} {
  const groups = new Map<string, { discount: ProductDiscount; members: AdminProduct[] }>();
  for (const product of products) {
    if (!product.discount) continue;
    const key = productCampaignKey(product.id, product.discount);
    const existing = groups.get(key);
    if (existing) {
      existing.members.push(product);
    } else {
      groups.set(key, { discount: product.discount, members: [product] });
    }
  }

  const records: PromotionRecord[] = [];
  for (const [id, group] of groups) {
    records.push(buildRecordFromProducts(id, group.members, group.discount, nowMs));
  }
  for (const rule of rules) {
    records.push(buildRecordFromRule(rule, products, nowMs));
  }

  const { conflicts, conflictCountById } = analyzePromotionConflicts(records);
  for (const record of records) {
    record.conflictCount = conflictCountById[record.id] ?? 0;
  }

  return { records, conflicts };
}

/** Final price for the editor preview (rounded exactly like the engine). */
export function previewFinalPrice(
  basePrice: number,
  type: ProductDiscount['type'],
  value: number,
): { finalPrice: number; discountPercent: number; valid: boolean } {
  if (!Number.isFinite(basePrice) || basePrice <= 0) {
    return { finalPrice: 0, discountPercent: 0, valid: false };
  }
  if (!Number.isFinite(value) || value <= 0) {
    return { finalPrice: basePrice, discountPercent: 0, valid: false };
  }
  const finalPrice =
    type === 'percent'
      ? roundToNearest10(basePrice * (1 - value / 100))
      : roundToNearest10(basePrice - value);
  const valid = finalPrice > 0 && finalPrice < basePrice;
  return {
    finalPrice: valid ? finalPrice : basePrice,
    discountPercent: valid
      ? Math.max(1, Math.round(((basePrice - finalPrice) / basePrice) * 100))
      : 0,
    valid,
  };
}

export type PromotionValidationCode =
  | 'invalid_value'
  | 'invalid_start'
  | 'invalid_end'
  | 'end_before_start'
  | 'invalid_fixed'
  | 'empty_targets';

export function validatePromotionTerms(params: {
  type: ProductDiscount['type'];
  value: number;
  startsAt?: string;
  endsAt?: string;
  basePrice?: number;
}): PromotionValidationCode | null {
  const { type, value, startsAt, endsAt, basePrice } = params;
  if (!Number.isFinite(value) || value <= 0) return 'invalid_value';
  if (type === 'percent') {
    if (!Number.isInteger(value) || value > 100) return 'invalid_value';
  } else if (typeof basePrice === 'number' && value >= basePrice) {
    return 'invalid_fixed';
  }
  const startMs = startsAt ? Date.parse(startsAt) : NaN;
  const endMs = endsAt ? Date.parse(endsAt) : NaN;
  if (startsAt && !Number.isFinite(startMs)) return 'invalid_start';
  if (endsAt && !Number.isFinite(endMs)) return 'invalid_end';
  if (
    Number.isFinite(startMs) &&
    Number.isFinite(endMs) &&
    endMs <= startMs
  ) {
    return 'end_before_start';
  }
  return null;
}

export type PromotionAction =
  | 'activate'
  | 'pause'
  | 'resume'
  | 'finish'
  | 'archive'
  | 'restore';

/** Maps a lifecycle action onto the stored discount flags (never deletes terms). */
export function nextPromotionDiscount(
  discount: ProductDiscount,
  action: PromotionAction,
  nowMs = Date.now(),
): ProductDiscount {
  switch (action) {
    case 'activate':
      return { ...discount, active: true, draft: false, archived: false };
    case 'pause':
      return { ...discount, active: false };
    case 'resume':
      return { ...discount, active: true, archived: false };
    case 'finish':
      return {
        ...discount,
        active: false,
        endsAt: new Date(nowMs).toISOString(),
      };
    case 'archive':
      return { ...discount, active: false, archived: true };
    case 'restore':
      return { ...discount, active: false, archived: false, draft: false };
    default:
      return discount;
  }
}

/** Human fallback for a promoted product name (used by the table + editor). */
export function promotionRecordName(
  record: PromotionRecord,
  fallback: LocalizedString,
): LocalizedString {
  if (record.name && (record.name.hy || record.name.ru)) return record.name;
  return fallback;
}

export type BulkDiscountOutcome = {
  /** Everything the operator selected actually moved. */
  kind: 'applied' | 'partial' | 'noop';
  changed: number;
  refused: number;
};

/**
 * Classifies a bulk lifecycle reply so the screen reports the saved result.
 *
 * The engine answers with the rows it re-read after the write plus a machine reason
 * per refused row, so "success" can only mean "these rows actually changed". Treating
 * the call itself as success let a fully refused batch toast as if it had applied
 * (BUG-017).
 */
export function describeBulkDiscountOutcome(result: {
  updated: readonly unknown[];
  failed: readonly unknown[];
}): BulkDiscountOutcome {
  const changed = result.updated.length;
  const refused = result.failed.length;
  if (changed === 0) return { kind: 'noop', changed, refused };
  if (refused > 0) return { kind: 'partial', changed, refused };
  return { kind: 'applied', changed, refused };
}
