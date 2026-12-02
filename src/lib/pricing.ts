export function roundTo10(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(10, Math.round(value / 10) * 10);
}

export function computeSellingPrice(
  cost: number,
  markupPercent: number,
): number {
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  if (!Number.isFinite(markupPercent) || markupPercent < 0) return 0;
  return roundTo10(cost * (1 + markupPercent / 100));
}

export function computeMargin(
  price: number,
  cost: number,
): { margin: number; marginPercent: number } {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(cost)) {
    return { margin: 0, marginPercent: 0 };
  }
  const margin = price - cost;
  const marginPercent = Math.round(((margin / price) * 100) * 10) / 10;
  return { margin, marginPercent };
}

export function computeMarkupFromPrice(
  sellingPrice: number,
  cost: number,
): number {
  if (
    !Number.isFinite(cost) ||
    cost <= 0 ||
    !Number.isFinite(sellingPrice)
  ) {
    return 0;
  }
  return Math.round((((sellingPrice / cost) - 1) * 100) * 10) / 10;
}
