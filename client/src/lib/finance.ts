import type {
  FinancePriceWarning,
  FinanceSettings,
  FinanceTaxMode,
  PaymentMethod,
  ShippingMethod,
  StoreSettings,
} from '../services/types';

/**
 * Phase 03 §6 — owner cost inputs for the catalog margin warnings.
 *
 * The double-entry console, the profitability simulator and the aggregate
 * finance report builders retired with the accounting backend. What remains
 * here is the single surface a retained workflow still needs: the normalized
 * FinanceSettings record (store settings) and the per-product price warning
 * used by ProductsListPage / ProductFormPage. Management estimates only —
 * these are not accounting or tax documents.
 */

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  taxMode: 'vat',
  vatRate: 20,
  turnoverTaxRate: 5,
  shippingCostToUs: {
    yerevan_courier: 1000,
    regions_courier: 1500,
    pickup: 0,
    // Legacy alias used by older orders: treated as Yerevan courier.
    courier: 1000,
  },
  packagingCostPerOrder: 100,
  paymentFeePercent: {
    cash_on_delivery: 0,
    card_on_delivery: 0,
    bank_transfer: 0,
    idram: 1.5,
    telcell: 1.5,
    arca_online: 1.5,
  },
  acquisitionCostMode: 'per_order',
  acquisitionCostPerOrder: 0,
  monthlyAdSpend: 0,
  fixedMonthlyCosts: [],
  targetMarginPercent: 25,
  minProductMarginPercent: 10,
  returnsAllowancePercent: 2,
};

const TAX_MODES: readonly FinanceTaxMode[] = ['vat', 'turnover', 'none'];

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function percent(part: number, base: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(base) || base <= 0) return 0;
  return round1((part / base) * 100);
}

/**
 * Normalizes owner input into a complete, safe FinanceSettings object. Every
 * consumer uses this so a partially filled record can never produce NaN money.
 */
export function normalizeFinanceSettings(
  input?: Partial<FinanceSettings> | null,
  legacyVatRate?: number,
): FinanceSettings {
  const fallbackVat =
    typeof legacyVatRate === 'number' && Number.isFinite(legacyVatRate)
      ? legacyVatRate
      : DEFAULT_FINANCE_SETTINGS.vatRate;
  const shipping: Record<ShippingMethod, number> = {
    ...DEFAULT_FINANCE_SETTINGS.shippingCostToUs,
  };
  const payment: Record<PaymentMethod, number> = {
    ...DEFAULT_FINANCE_SETTINGS.paymentFeePercent,
  };
  if (input?.shippingCostToUs) {
    for (const key of Object.keys(shipping) as ShippingMethod[]) {
      shipping[key] = clampNumber(input.shippingCostToUs[key], 0, 1_000_000, shipping[key]);
    }
  }
  if (input?.paymentFeePercent) {
    for (const key of Object.keys(payment) as PaymentMethod[]) {
      payment[key] = clampNumber(input.paymentFeePercent[key], 0, 100, payment[key]);
    }
  }
  const fixed = Array.isArray(input?.fixedMonthlyCosts)
    ? input.fixedMonthlyCosts
        .filter((row) => row && typeof row.id === 'string')
        .map((row) => ({
          id: row.id,
          name: {
            hy: String(row.name?.hy ?? ''),
            ru: String(row.name?.ru ?? ''),
          },
          amount: clampNumber(row.amount, 0, 100_000_000, 0),
        }))
    : [];

  return {
    taxMode: TAX_MODES.includes(input?.taxMode as FinanceTaxMode)
      ? (input!.taxMode as FinanceTaxMode)
      : 'vat',
    vatRate: clampNumber(input?.vatRate, 0, 100, fallbackVat),
    turnoverTaxRate: clampNumber(input?.turnoverTaxRate, 0, 100, DEFAULT_FINANCE_SETTINGS.turnoverTaxRate),
    shippingCostToUs: shipping,
    packagingCostPerOrder: clampNumber(
      input?.packagingCostPerOrder,
      0,
      1_000_000,
      DEFAULT_FINANCE_SETTINGS.packagingCostPerOrder,
    ),
    paymentFeePercent: payment,
    acquisitionCostMode: input?.acquisitionCostMode === 'monthly' ? 'monthly' : 'per_order',
    acquisitionCostPerOrder: clampNumber(
      input?.acquisitionCostPerOrder,
      0,
      10_000_000,
      DEFAULT_FINANCE_SETTINGS.acquisitionCostPerOrder,
    ),
    monthlyAdSpend: clampNumber(input?.monthlyAdSpend, 0, 1_000_000_000, 0),
    fixedMonthlyCosts: fixed,
    targetMarginPercent: clampNumber(
      input?.targetMarginPercent,
      0,
      100,
      DEFAULT_FINANCE_SETTINGS.targetMarginPercent,
    ),
    minProductMarginPercent: clampNumber(
      input?.minProductMarginPercent,
      0,
      100,
      DEFAULT_FINANCE_SETTINGS.minProductMarginPercent,
    ),
    returnsAllowancePercent: clampNumber(
      input?.returnsAllowancePercent,
      0,
      100,
      DEFAULT_FINANCE_SETTINGS.returnsAllowancePercent,
    ),
    ...(input?.updatedAt ? { updatedAt: input.updatedAt } : {}),
  };
}

export function resolveFinanceSettings(settings: StoreSettings | null | undefined): FinanceSettings {
  return normalizeFinanceSettings(settings?.finance, settings?.vatRate ?? 20);
}

/**
 * Margin guard for a single price/cost pair: after typical shipping, payment
 * brokerage and packaging, is the price loss-making, thin, or fine? Compared
 * against the owner's `minProductMarginPercent`. Pure estimation for the
 * catalog editors — the authoritative product margin is the server's sales
 * report (cost snapshots on fulfilled lines).
 */
export function evaluatePriceWarning(params: {
  price: number;
  cost: number;
  finance: FinanceSettings;
  paymentMethod?: PaymentMethod;
  shippingMethod?: ShippingMethod;
}): FinancePriceWarning {
  const { price, cost, finance } = params;
  const shippingMethod = params.shippingMethod ?? 'yerevan_courier';
  const typicalShipping = finance.shippingCostToUs[shippingMethod] ?? 0;
  const feeRate = finance.paymentFeePercent[params.paymentMethod ?? 'cash_on_delivery'] ?? 0;
  const typicalFee = Math.round((price * feeRate) / 100);
  const packaging = finance.packagingCostPerOrder;
  const grossProfit = price - cost;
  const netContribution = grossProfit - typicalShipping - typicalFee - packaging;
  const netMarginPercent = percent(netContribution, price);
  const level: FinancePriceWarning['level'] =
    netContribution <= 0
      ? 'loss'
      : netMarginPercent < finance.minProductMarginPercent
        ? 'low'
        : 'ok';
  return {
    level,
    price,
    cost,
    grossProfit,
    typicalShipping,
    typicalFee,
    packaging,
    netContribution,
    netMarginPercent,
  };
}
