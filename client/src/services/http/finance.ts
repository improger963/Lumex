import type { Paginated, Query } from './inventory';
import { request } from './client';
import type {
  AdminStatsPeriod,
  FinanceReport,
  FinanceSimulatorInput,
  FinanceSimulatorResult,
} from '../types';

/**
 * Backend V8.3 / V8.3.2 finance transport over `/api/v1` (§2 treasury, §4 reports).
 *
 * Raw adapters for the treasury surface (income/expense movements, internal
 * transfers, categories), the authoritative report endpoints and the read-only
 * debt ledgers. Every monetary value is an integer AMD minor unit — the browser
 * never re-derives a total, and never invents one either: unmapped or uncosted
 * rows arrive as null/0 and the UI must show them as such.
 */

export type { Paginated, Query };

// -----------------------------------------------------------------------------
// Treasury categories (§2 income / expense chart)
// -----------------------------------------------------------------------------

export type BackendCategoryKind = 'income' | 'expense';

export interface BackendFinancialCategory {
  id: number;
  uuid: string;
  code: string;
  kind: BackendCategoryKind;
  name: string;
  name_en: string | null;
  ledger_account_id: number | null;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
}

export function listCategories(query: Query = {}): Promise<{ items: BackendFinancialCategory[]; total: number }> {
  return request('/admin/finance/treasury/categories', { query });
}

/** Laravel wraps single resources returned from a controller in `{ data }`. */
function unwrap<T>(payload: T | { data: T }): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

export async function createCategory(payload: {
  code: string;
  kind: BackendCategoryKind;
  name_en: string;
  name_hy?: string | null;
  name_ru?: string | null;
  ledger_account_id?: number | null;
  is_active?: boolean;
  sort_order?: number;
}): Promise<BackendFinancialCategory> {
  return unwrap(await request<{ data: BackendFinancialCategory } | BackendFinancialCategory>(
    '/admin/finance/treasury/categories',
    { method: 'POST', body: payload },
  ));
}

export async function updateCategory(
  id: number,
  payload: Partial<{
    name_en: string;
    name_hy: string | null;
    name_ru: string | null;
    ledger_account_id: number | null;
    is_active: boolean;
    sort_order: number;
  }>,
): Promise<BackendFinancialCategory> {
  return unwrap(await request<{ data: BackendFinancialCategory } | BackendFinancialCategory>(
    `/admin/finance/treasury/categories/${id}`,
    { method: 'PATCH', body: payload },
  ));
}

// -----------------------------------------------------------------------------
// Income / expense movements (§2)
// -----------------------------------------------------------------------------

export type BackendMovementDirection = 'income' | 'expense';
export type BackendMovementStatus = 'recorded' | 'voided';

export interface BackendFinancialMovement {
  id: number;
  uuid: string;
  movement_number: string;
  direction: BackendMovementDirection;
  amount_minor: number;
  currency: string;
  occurred_at: string;
  counterparty: string | null;
  notes: string | null;
  status: BackendMovementStatus;
  category: { id: number; code: string; kind: BackendCategoryKind; name_en: string | null } | null;
  account: { id: number; code: string; kind: string } | null;
  recorded_by: number | null;
  voided_at: string | null;
  created_at: string | null;
}

export function listMovements(query: Query = {}): Promise<Paginated<BackendFinancialMovement>> {
  return request('/admin/finance/treasury/movements', { query });
}

export async function getMovement(id: number): Promise<BackendFinancialMovement> {
  return unwrap(await request<{ data: BackendFinancialMovement } | BackendFinancialMovement>(
    `/admin/finance/treasury/movements/${id}`,
  ));
}

export function createMovement(payload: {
  direction: BackendMovementDirection;
  category_id: number;
  financial_account_id: number;
  amount_minor: number;
  occurred_at: string;
  counterparty?: string | null;
  notes?: string | null;
  idempotency_key?: string;
}): Promise<BackendFinancialMovement> {
  return request<{ data: BackendFinancialMovement } | BackendFinancialMovement>(
    '/admin/finance/treasury/movements',
    { method: 'POST', body: payload },
  ).then(unwrap);
}

/** Void books a compensating journal entry; the original row is never deleted. */
export function voidMovement(id: number, reason: string): Promise<BackendFinancialMovement> {
  return request<{ data: BackendFinancialMovement } | BackendFinancialMovement>(
    `/admin/finance/treasury/movements/${id}/void`,
    { method: 'POST', body: { reason } },
  ).then(unwrap);
}

// -----------------------------------------------------------------------------
// Internal transfers (§2 cash ↔ bank)
// -----------------------------------------------------------------------------

export type BackendTransferStatus = 'pending' | 'posted' | 'cancelled';

export interface BackendFinancialTransfer {
  id: number;
  uuid: string;
  transfer_number: string;
  amount_minor: number;
  currency: string;
  occurred_at: string;
  notes: string | null;
  status: BackendTransferStatus;
  from_account: { id: number; code: string; kind: string } | null;
  to_account: { id: number; code: string; kind: string } | null;
  created_by: number | null;
  posted_by: number | null;
  posted_at: string | null;
  created_at: string | null;
}

export function listTransfers(query: Query = {}): Promise<Paginated<BackendFinancialTransfer>> {
  return request('/admin/finance/treasury/transfers', { query });
}

export function createTransfer(payload: {
  from_account_id: number;
  to_account_id: number;
  amount_minor: number;
  occurred_at: string;
  notes?: string | null;
  auto_post?: boolean;
  idempotency_key?: string;
}): Promise<BackendFinancialTransfer> {
  return request<{ data: BackendFinancialTransfer } | BackendFinancialTransfer>(
    '/admin/finance/treasury/transfers',
    { method: 'POST', body: payload },
  ).then(unwrap);
}

/** Money only moves when an authorized operator confirms the transfer. */
export function postTransfer(id: number): Promise<BackendFinancialTransfer> {
  return request<{ data: BackendFinancialTransfer } | BackendFinancialTransfer>(
    `/admin/finance/treasury/transfers/${id}/post`,
    { method: 'POST' },
  ).then(unwrap);
}

export function cancelTransfer(id: number): Promise<BackendFinancialTransfer> {
  return request<{ data: BackendFinancialTransfer } | BackendFinancialTransfer>(
    `/admin/finance/treasury/transfers/${id}/cancel`,
    { method: 'POST' },
  ).then(unwrap);
}

// -----------------------------------------------------------------------------
// Settlement accounts (cash registers / bank accounts, read side)
// -----------------------------------------------------------------------------

/**
 * `FinancialAccountResource` projection — camelCase, string ids, exactly as the
 * server emits it. `name` is already locale-resolved by the backend.
 */
export interface BackendFinancialAccount {
  id: string;
  uuid: string;
  code: string;
  name: string | null;
  kind: string;
  currency: string;
  ledgerAccountId: string | null;
  provider: string | null;
  warehouseId: string | null;
  isActive: boolean;
  version: number;
}

export function listFinancialAccounts(
  query: Query = {},
): Promise<{ items: BackendFinancialAccount[] }> {
  return request('/admin/finance/financial-accounts', { query });
}

/**
 * Treasury position per settlement account. These are recorded-row indices
 * (income − expense ± posted transfers); the posted journal stays authoritative,
 * so this is displayed as an index, never as a book balance.
 */
export interface BackendTreasuryBalance {
  accountId: string;
  code: string;
  kind: string;
  currency: string;
  incomeMinor: number;
  expenseMinor: number;
  transferInMinor: number;
  transferOutMinor: number;
  positionMinor: number;
}

export function listTreasuryBalances(): Promise<{ items: BackendTreasuryBalance[]; note: string }> {
  return request('/admin/finance/treasury/balances');
}

// -----------------------------------------------------------------------------
// Debt ledgers (§4 customer / supplier debts — read-only)
// -----------------------------------------------------------------------------

export interface BackendReceivable {
  id: string;
  uuid: string;
  orderId: string;
  orderNumber: string;
  customerId: string | null;
  currency: string;
  recognizedMinor: number;
  outstandingMinor: number;
  advancedMinor: number;
  allocatedMinor: number;
  availableAdvanceMinor: number;
  status: string | null;
  statusLabel: string | null;
  version: number;
  merchandiseMinor?: number;
  deliveryMinor?: number;
  taxMinor?: number;
  cogsMinor?: number;
  dueOn?: string | null;
}

export function listReceivables(query: Query = {}): Promise<Paginated<BackendReceivable>> {
  return request('/admin/finance/receivables', { query });
}

export interface BackendPayable {
  id: string;
  uuid: string;
  supplierId: string;
  supplierName: string | null;
  invoiceId: string;
  currency: string;
  obligatedMinor: number;
  settledMinor: number;
  outstandingMinor: number;
  dueDate: string | null;
  isOverdue: boolean;
  status: string | null;
  statusLabel: string | null;
  version: number;
}

export function listPayables(query: Query = {}): Promise<Paginated<BackendPayable>> {
  return request('/admin/finance/supplier-payables', { query });
}

// -----------------------------------------------------------------------------
// Reports (§4) — date ranges are inclusive ISO `YYYY-MM-DD`
// -----------------------------------------------------------------------------

export interface BackendSalesReport {
  granularity: 'day' | 'month';
  from: string;
  to: string;
  items: Array<{ bucket: string; orders: number; revenue_minor: number }>;
}

export interface BackendProfitReport {
  from: string;
  to: string;
  revenue_minor: number;
  tax_minor: number;
  cogs_minor: number;
  gross_profit_minor: number;
  recorded_expenses_minor: number;
  recorded_other_income_minor: number;
  net_operating_profit_minor: number;
}

export interface BackendCashFlowReport {
  from: string;
  to: string;
  income_minor: number;
  expense_minor: number;
  net_minor: number;
  items: Array<{ day: string; income_minor: number; expense_minor: number }>;
}

export interface BackendDebtRow {
  order_id?: number;
  order_number?: string;
  supplier?: { id: number; name: string } | null;
  customer?: { id: number; name: string } | null;
  recognized_minor?: number;
  obligated_minor?: number;
  collected_minor?: number;
  settled_minor?: number;
  outstanding_minor: number;
  due_date?: string | null;
  status: string;
}

export interface BackendDebtReport {
  from: string;
  to: string;
  total_outstanding_minor: number;
  items: BackendDebtRow[];
}

export interface BackendInventoryValueReport {
  total_value_minor: number;
  note: string;
  items: Array<{ sellable_type: string; sellable_id: number; qty: string | number; value_minor: number }>;
}

export interface BackendBestSellersReport {
  from: string;
  to: string;
  items: Array<{
    product_id: number;
    sku: string | null;
    name_hy: string | null;
    name_ru: string | null;
    units_sold: string | number;
    revenue_minor: number;
  }>;
}

export interface BackendProfitabilityReport {
  from: string;
  to: string;
  items: Array<{
    product_id: number;
    sku: string | null;
    revenue_minor: number;
    cost_minor: number;
    margin_minor: number;
    costed: boolean;
  }>;
}

export interface BackendCustomerStatsReport {
  from: string;
  to: string;
  items: Array<{ user_id: number; orders: number; revenue_minor: number }>;
  customers: { total: number; with_segment: number };
}

export type ReportRange = { from?: string; to?: string };

export function reportSales(range: ReportRange & { granularity?: 'day' | 'month' } = {}): Promise<BackendSalesReport> {
  return request('/admin/finance/reports/sales', { query: range });
}

export function reportProfit(range: ReportRange = {}): Promise<BackendProfitReport> {
  return request('/admin/finance/reports/profit', { query: range });
}

export function reportCashFlow(range: ReportRange = {}): Promise<BackendCashFlowReport> {
  return request('/admin/finance/reports/cash-flow', { query: range });
}

export function reportCustomerDebts(range: ReportRange = {}): Promise<BackendDebtReport> {
  return request('/admin/finance/reports/customer-debts', { query: range });
}

export function reportSupplierDebts(range: ReportRange = {}): Promise<BackendDebtReport> {
  return request('/admin/finance/reports/supplier-debts', { query: range });
}

export function reportInventoryValue(): Promise<BackendInventoryValueReport> {
  return request('/admin/finance/reports/inventory-value');
}

export function reportBestSellers(range: ReportRange = {}): Promise<BackendBestSellersReport> {
  return request('/admin/finance/reports/best-sellers', { query: range });
}

export function reportProductProfitability(range: ReportRange = {}): Promise<BackendProfitabilityReport> {
  return request('/admin/finance/reports/product-profitability', { query: range });
}

export function reportCustomerStats(range: ReportRange = {}): Promise<BackendCustomerStatsReport> {
  return request('/admin/finance/reports/customer-stats', { query: range });
}

// -----------------------------------------------------------------------------
// Admin profitability report + what-if simulator (§4) — server-authoritative
// -----------------------------------------------------------------------------

/**
 * Encodes the admin period selector into the query shape the server reads:
 * `period=today` | `period=<days>` | `from`+`to`. The server never re-derives a
 * range the client did not ask for.
 */
function periodQuery(period: AdminStatsPeriod): Record<string, string> {
  if (period === 'today') {
    return { period: 'today' };
  }
  if (typeof period === 'number') {
    return { period: String(period) };
  }

  return { from: period.from, to: period.to };
}

/**
 * The full admin profitability projection. Every figure is derived server-side
 * from real orders and the owner's finance settings — the browser only renders.
 */
export function reportFinance(period: AdminStatsPeriod = 30): Promise<FinanceReport> {
  return request<FinanceReport>('/admin/finance/reports/finance', { query: periodQuery(period) });
}

/**
 * Read-only what-if markup simulation. The server projects contribution and
 * break-even for a scoped delta; it never writes prices and never invents rows.
 */
export function simulateFinance(
  input: FinanceSimulatorInput,
  period: AdminStatsPeriod = 30,
): Promise<FinanceSimulatorResult> {
  return request<FinanceSimulatorResult>('/admin/finance/reports/finance/simulate', {
    query: { ...periodQuery(period), ...input },
  });
}
