import {
  aggregateFinance,
  buildFinanceReport,
  financeScopeForPeriod,
  normalizeFinanceSettings,
  resolveFinanceSettings,
  simulateMarkupChange,
} from '../lib/finance';
import { getDb } from './db';
import { nextVersion, recordAuditLog, requireAuthorizedSession, simulateNetwork } from './mockApiCore';
import type {
  AdminStatsPeriod,
  FinanceReport,
  FinanceSettings,
  FinanceSimulatorInput,
  FinanceSimulatorResult,
  StoreSettings,
} from './types';

async function loadSettings(): Promise<StoreSettings> {
  const db = await getDb();
  const stored = await db.get('settings', 'default');
  if (stored) {
    const { id: _ignored, ...rest } = stored;
    return {
      ...rest,
      defaultMarkupPercent: rest.defaultMarkupPercent ?? 50,
    };
  }
  const { buildDefaultStoreSettings } = await import('./seed');
  const defaults = buildDefaultStoreSettings();
  await db.put('settings', { id: 'default', ...defaults });
  return defaults;
}

/**
 * Full profitability report for the admin-only Finance section. Everything is
 * computed from real orders (with their frozen finance snapshots) plus the
 * owner-entered Finance settings — no invented numbers.
 */
export async function adminGetFinance(
  period: AdminStatsPeriod = 30,
): Promise<FinanceReport> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin']);
  const db = await getDb();
  const [settings, orders, products, categories, brands] = await Promise.all([
    loadSettings(),
    db.getAll('orders'),
    db.getAll('products'),
    db.getAll('categories'),
    db.getAll('brands'),
  ]);
  return buildFinanceReport({
    orders,
    products,
    categories,
    brands,
    settings,
    period,
    nowMs: Date.now(),
  });
}

/**
 * What-if price simulation for the current period. Read-only: it never writes
 * prices. Uses the same period scope as the report so the numbers line up.
 */
export async function adminSimulatePriceChange(
  input: FinanceSimulatorInput,
  period: AdminStatsPeriod = 30,
): Promise<FinanceSimulatorResult> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin']);
  const db = await getDb();
  const [settings, orders, products] = await Promise.all([
    loadSettings(),
    db.getAll('orders'),
    db.getAll('products'),
  ]);
  const finance = resolveFinanceSettings(settings);
  const nowMs = Date.now();
  const { range, scope, daysInMonth } = financeScopeForPeriod(
    orders,
    settings,
    period,
    nowMs,
  );
  const productsById = new Map(products.map((product) => [product.id, product]));
  const { kpis } = aggregateFinance(
    scope,
    productsById,
    finance,
    range.days,
    daysInMonth,
  );
  return simulateMarkupChange({
    orders: scope,
    productsById,
    finance,
    current: kpis,
    input,
  });
}

/**
 * Saves the owner's cost/tax inputs. Audit-logged, admin-only. The VAT rate is
 * mirrored into the store settings so an order placed right after a change is
 * taxed with exactly the same rate the Finance section uses.
 */
export async function adminUpdateFinanceSettings(
  payload: Partial<FinanceSettings>,
): Promise<StoreSettings> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  const previous = await loadSettings();
  const previousFinance = resolveFinanceSettings(previous);
  const finance = {
    ...normalizeFinanceSettings(payload, previous.vatRate ?? 20),
    updatedAt: new Date().toISOString(),
  };
  const next: StoreSettings = {
    ...previous,
    finance,
    vatRate: finance.taxMode === 'vat' ? finance.vatRate : 0,
    updatedAt: new Date().toISOString(),
    version: nextVersion(previous.version),
  };
  await db.put('settings', { id: 'default', ...next });
  await recordAuditLog(db, {
    actor: user,
    action: 'update_finance_settings',
    entityType: 'settings',
    entityId: 'default',
    summary: 'Updated finance & profitability settings',
    before: {
      taxMode: previousFinance.taxMode,
      vatRate: previousFinance.vatRate,
      turnoverTaxRate: previousFinance.turnoverTaxRate,
      packagingCostPerOrder: previousFinance.packagingCostPerOrder,
      fixedCostsMonthly: previousFinance.fixedMonthlyCosts.reduce(
        (sum, row) => sum + row.amount,
        0,
      ),
      targetMarginPercent: previousFinance.targetMarginPercent,
      version: previous.version ?? 1,
    },
    after: {
      taxMode: finance.taxMode,
      vatRate: finance.vatRate,
      turnoverTaxRate: finance.turnoverTaxRate,
      packagingCostPerOrder: finance.packagingCostPerOrder,
      fixedCostsMonthly: finance.fixedMonthlyCosts.reduce((sum, row) => sum + row.amount, 0),
      targetMarginPercent: finance.targetMarginPercent,
      version: next.version,
    },
  });
  return next;
}
