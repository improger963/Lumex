import type { ProductSpec } from '../services/types';

/**
 * Deterministic product-to-product ranking.
 *
 * Everything here is a pure function over already-loaded data: no I/O, no
 * randomness, no clock. That keeps the storefront rails reproducible (the same
 * catalog always yields the same order) and lets the honesty rules be unit
 * tested instead of eyeballed.
 *
 * The ranking never invents a signal. A candidate is only promoted for a reason
 * the catalog actually exposes — shared taxonomy, shared spec values, a
 * comparable price, or co-occurrence in a real order. `RecommendationReason`
 * carries that justification back to the caller.
 */

/** Why a candidate sits next to the product it was paired with. */
export type RecommendationReason =
  | 'same-category'
  | 'same-brand'
  | 'shared-spec'
  | 'price-adjacent';

/** The minimum a product must expose to take part in ranking. */
export type RecommendationSubject = {
  id: string;
  categoryId: string;
  brandId: string;
  specs: ReadonlyArray<ProductSpec>;
  price: number;
};

export type ScoredRecommendation<T extends RecommendationSubject> = {
  item: T;
  score: number;
  reasons: RecommendationReason[];
};

const WEIGHTS = {
  sameCategory: 40,
  sameBrand: 24,
  sharedSpecValue: 10,
  sharedSpecValueCap: 30,
  sharedSpecKey: 3,
  sharedSpecKeyCap: 9,
  priceAdjacent: 6,
} as const;

/** How close two unit prices must be to count as comparable (relative band). */
const PRICE_ADJACENT_BAND = 0.35;

/** Co-purchase is only advertised once at least this many orders agree. */
export const MIN_CO_PURCHASE_ORDERS = 2;

/** The best-seller rail needs at least this many products with real sales. */
export const MIN_BEST_SELLER_PRODUCTS = 4;

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase();
}

/** Attribute dimension -> the distinct values the product declares for it. */
function specIndex(specs: ReadonlyArray<ProductSpec>): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const spec of specs) {
    const key = normalize(spec.key.hy);
    if (!key) continue;
    const bucket = index.get(key) ?? new Set<string>();
    const value = normalize(spec.value.hy);
    if (value) bucket.add(value);
    index.set(key, bucket);
  }
  return index;
}

function relativePriceGap(a: number, b: number): number {
  const denominator = Math.max(a, b, 1);
  return Math.abs(a - b) / denominator;
}

function scoreCandidate<T extends RecommendationSubject>(
  target: RecommendationSubject,
  candidate: T,
): ScoredRecommendation<T> {
  const reasons: RecommendationReason[] = [];
  let score = 0;

  if (candidate.categoryId === target.categoryId) {
    score += WEIGHTS.sameCategory;
    reasons.push('same-category');
  }
  if (candidate.brandId && candidate.brandId === target.brandId) {
    score += WEIGHTS.sameBrand;
    reasons.push('same-brand');
  }

  const targetSpecs = specIndex(target.specs);
  let sharedKeys = 0;
  let sharedValues = 0;
  for (const [key, values] of specIndex(candidate.specs)) {
    const targetValues = targetSpecs.get(key);
    if (!targetValues) continue;
    sharedKeys += 1;
    for (const value of values) {
      if (targetValues.has(value)) {
        sharedValues += 1;
        break;
      }
    }
  }
  if (sharedValues > 0) {
    score += Math.min(sharedValues * WEIGHTS.sharedSpecValue, WEIGHTS.sharedSpecValueCap);
    reasons.push('shared-spec');
  }
  score += Math.min(sharedKeys * WEIGHTS.sharedSpecKey, WEIGHTS.sharedSpecKeyCap);

  if (
    target.price > 0 &&
    candidate.price > 0 &&
    relativePriceGap(target.price, candidate.price) <= PRICE_ADJACENT_BAND
  ) {
    score += WEIGHTS.priceAdjacent;
    reasons.push('price-adjacent');
  }

  return { item: candidate, score, reasons };
}

/**
 * Ranks candidates against a target; strongest evidence first.
 *
 * Ties break on product id so the result is stable across renders and tabs.
 * Candidates with no shared signal score 0 and only fill a short list.
 */
export function rankRelated<T extends RecommendationSubject>(
  target: RecommendationSubject,
  candidates: ReadonlyArray<T>,
  limit: number,
): T[] {
  const scored = candidates
    .filter((candidate) => candidate.id !== target.id)
    .map((candidate) => scoreCandidate(target, candidate))
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.item);
}

export type OrderLineLike = { productId: string; qty?: number };

export type CoPurchaseCounter = {
  productId: string;
  /** Distinct orders in which this product appeared alongside the target. */
  orders: number;
};

/**
 * Counts, per product, how many orders bundled it with `productId`.
 *
 * One order counts once regardless of line quantity — the question is "do these
 * two get bought together", not "how many units moved".
 */
export function coPurchaseCounts(
  orders: ReadonlyArray<{ items: ReadonlyArray<OrderLineLike> }>,
  productId: string,
): CoPurchaseCounter[] {
  const counts = new Map<string, number>();
  for (const order of orders) {
    const ids = new Set(order.items.map((item) => item.productId).filter(Boolean));
    if (!ids.has(productId)) continue;
    for (const id of ids) {
      if (id === productId) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ productId: id, orders: count }))
    .sort((a, b) => b.orders - a.orders || a.productId.localeCompare(b.productId));
}

export type SalesCounter = {
  productId: string;
  /** Units sold across every qualifying order. */
  units: number;
};

/** Aggregates units sold per product. Callers pass only non-reversed orders. */
export function countUnitsSold(
  orders: ReadonlyArray<{ items: ReadonlyArray<OrderLineLike> }>,
): SalesCounter[] {
  const units = new Map<string, number>();
  for (const order of orders) {
    for (const item of order.items) {
      if (!item.productId) continue;
      units.set(item.productId, (units.get(item.productId) ?? 0) + Math.max(1, item.qty ?? 1));
    }
  }
  return [...units.entries()]
    .map(([id, count]) => ({ productId: id, units: count }))
    .sort((a, b) => b.units - a.units || a.productId.localeCompare(b.productId));
}
