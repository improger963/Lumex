import { ApiError } from '../types';
import * as crm from './crm';
import * as finance from './finance';
import { getApiTransport } from './client';
import type {
  BackendCashFlowReport,
  BackendCustomerStatsReport,
  BackendDebtReport,
  BackendFinancialAccount,
  BackendFinancialCategory,
  BackendFinancialMovement,
  BackendFinancialTransfer,
  BackendInventoryValueReport,
  BackendBestSellersReport,
  BackendProfitabilityReport,
  BackendProfitReport,
  BackendReceivable,
  BackendPayable,
  BackendSalesReport,
  BackendTreasuryBalance,
} from './finance';
import type {
  BackendCrmCustomerOption,
  BackendCustomerFollowup,
  BackendCustomerNote,
  BackendCustomerProfile,
  BackendCustomerTag,
} from './crm';
import type { Paginated, Query, ReportRange } from './finance';

/**
 * Transport selector for the V8.3 / V8.3.2 finance + CRM surfaces (§2, §3, §4).
 *
 * Backend-native by design, exactly like the V7 money domain: the IndexedDB demo
 * has no treasury ledger, no posted journal and no CRM follow-ups, so there is
 * nothing honest to fall back to. In demo mode every method rejects loudly via
 * {@link backendOnly} instead of inventing rows, and in http mode a transport
 * failure is never swallowed into mock state.
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

function backendOnly<T>(what: string): Promise<T> {
  return Promise.reject(
    new ApiError(
      mode() === 'http' ? 500 : 501,
      'NOT_IMPLEMENTED',
      mode() === 'http'
        ? `${what} reached the backend unexpectedly`
        : `${what} requires VITE_API_TRANSPORT=http`,
    ),
  );
}

export const financeV83Transport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---- Treasury movements (§2 income / expense) ---------------------------
  listMovements(query: Query = {}): Promise<Paginated<BackendFinancialMovement>> {
    if (mode() === 'http') return finance.listMovements(query);
    return backendOnly<Paginated<BackendFinancialMovement>>('Treasury movements');
  },
  getMovement(id: number): Promise<BackendFinancialMovement> {
    if (mode() === 'http') return finance.getMovement(id);
    return backendOnly<BackendFinancialMovement>('Treasury movement detail');
  },
  createMovement(payload: Parameters<typeof finance.createMovement>[0]): Promise<BackendFinancialMovement> {
    if (mode() === 'http') return finance.createMovement(payload);
    return backendOnly<BackendFinancialMovement>('Income/expense recording');
  },
  voidMovement(id: number, reason: string): Promise<BackendFinancialMovement> {
    if (mode() === 'http') return finance.voidMovement(id, reason);
    return backendOnly<BackendFinancialMovement>('Movement void');
  },

  // ---- Internal transfers (§2 cash ↔ bank) --------------------------------
  listTransfers(query: Query = {}): Promise<Paginated<BackendFinancialTransfer>> {
    if (mode() === 'http') return finance.listTransfers(query);
    return backendOnly<Paginated<BackendFinancialTransfer>>('Internal transfers');
  },
  createTransfer(payload: Parameters<typeof finance.createTransfer>[0]): Promise<BackendFinancialTransfer> {
    if (mode() === 'http') return finance.createTransfer(payload);
    return backendOnly<BackendFinancialTransfer>('Transfer creation');
  },
  postTransfer(id: number): Promise<BackendFinancialTransfer> {
    if (mode() === 'http') return finance.postTransfer(id);
    return backendOnly<BackendFinancialTransfer>('Transfer posting');
  },
  cancelTransfer(id: number): Promise<BackendFinancialTransfer> {
    if (mode() === 'http') return finance.cancelTransfer(id);
    return backendOnly<BackendFinancialTransfer>('Transfer cancellation');
  },

  // ---- Categories + settlement accounts -----------------------------------
  listCategories(query: Query = {}): Promise<{ items: BackendFinancialCategory[]; total: number }> {
    if (mode() === 'http') return finance.listCategories(query);
    return backendOnly<{ items: BackendFinancialCategory[]; total: number }>('Income/expense categories');
  },
  createCategory(payload: Parameters<typeof finance.createCategory>[0]): Promise<BackendFinancialCategory> {
    if (mode() === 'http') return finance.createCategory(payload);
    return backendOnly<BackendFinancialCategory>('Category creation');
  },
  updateCategory(id: number, payload: Parameters<typeof finance.updateCategory>[1]): Promise<BackendFinancialCategory> {
    if (mode() === 'http') return finance.updateCategory(id, payload);
    return backendOnly<BackendFinancialCategory>('Category update');
  },
  listFinancialAccounts(
    query: Query = {},
  ): Promise<{ items: BackendFinancialAccount[] }> {
    if (mode() === 'http') return finance.listFinancialAccounts(query);
    return backendOnly<{ items: BackendFinancialAccount[] }>('Settlement accounts');
  },
  listBalances(): Promise<{ items: BackendTreasuryBalance[]; note: string }> {
    if (mode() === 'http') return finance.listTreasuryBalances();
    return backendOnly<{ items: BackendTreasuryBalance[]; note: string }>('Treasury positions');
  },

  // ---- Debt ledgers (§4) ---------------------------------------------------
  listReceivables(query: Query = {}): Promise<Paginated<BackendReceivable>> {
    if (mode() === 'http') return finance.listReceivables(query);
    return backendOnly<Paginated<BackendReceivable>>('Customer receivables');
  },
  listPayables(query: Query = {}): Promise<Paginated<BackendPayable>> {
    if (mode() === 'http') return finance.listPayables(query);
    return backendOnly<Paginated<BackendPayable>>('Supplier payables');
  },

  // ---- Reports (§4) --------------------------------------------------------
  reportSales(range: ReportRange & { granularity?: 'day' | 'month' } = {}): Promise<BackendSalesReport> {
    if (mode() === 'http') return finance.reportSales(range);
    return backendOnly<BackendSalesReport>('Sales report');
  },
  reportProfit(range: ReportRange = {}): Promise<BackendProfitReport> {
    if (mode() === 'http') return finance.reportProfit(range);
    return backendOnly<BackendProfitReport>('Profit report');
  },
  reportCashFlow(range: ReportRange = {}): Promise<BackendCashFlowReport> {
    if (mode() === 'http') return finance.reportCashFlow(range);
    return backendOnly<BackendCashFlowReport>('Cash flow report');
  },
  reportCustomerDebts(range: ReportRange = {}): Promise<BackendDebtReport> {
    if (mode() === 'http') return finance.reportCustomerDebts(range);
    return backendOnly<BackendDebtReport>('Customer debts report');
  },
  reportSupplierDebts(range: ReportRange = {}): Promise<BackendDebtReport> {
    if (mode() === 'http') return finance.reportSupplierDebts(range);
    return backendOnly<BackendDebtReport>('Supplier debts report');
  },
  reportInventoryValue(): Promise<BackendInventoryValueReport> {
    if (mode() === 'http') return finance.reportInventoryValue();
    return backendOnly<BackendInventoryValueReport>('Inventory value report');
  },
  reportBestSellers(range: ReportRange = {}): Promise<BackendBestSellersReport> {
    if (mode() === 'http') return finance.reportBestSellers(range);
    return backendOnly<BackendBestSellersReport>('Best sellers report');
  },
  reportProductProfitability(range: ReportRange = {}): Promise<BackendProfitabilityReport> {
    if (mode() === 'http') return finance.reportProductProfitability(range);
    return backendOnly<BackendProfitabilityReport>('Product profitability report');
  },
  reportCustomerStats(range: ReportRange = {}): Promise<BackendCustomerStatsReport> {
    if (mode() === 'http') return finance.reportCustomerStats(range);
    return backendOnly<BackendCustomerStatsReport>('Customer statistics report');
  },
};

export const crmTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---- Customer directory (§3 picker source) --------------------------------
  listCustomers(query: { q?: string } = {}): Promise<{ items: BackendCrmCustomerOption[] }> {
    if (mode() === 'http') return crm.listCustomers(query);
    return backendOnly<{ items: BackendCrmCustomerOption[] }>('Customer directory lookup');
  },

  // ---- Notes (§3) ----------------------------------------------------------
  listNotes(customerId: number, query: Query = {}): Promise<Paginated<BackendCustomerNote>> {
    if (mode() === 'http') return crm.listNotes(customerId, query);
    return backendOnly<Paginated<BackendCustomerNote>>('Customer notes');
  },
  createNote(customerId: number, payload: Parameters<typeof crm.createNote>[1]): Promise<BackendCustomerNote> {
    if (mode() === 'http') return crm.createNote(customerId, payload);
    return backendOnly<BackendCustomerNote>('Note creation');
  },
  pinNote(customerId: number, noteId: number): Promise<BackendCustomerNote> {
    if (mode() === 'http') return crm.pinNote(customerId, noteId);
    return backendOnly<BackendCustomerNote>('Note pin');
  },
  deleteNote(customerId: number, noteId: number): Promise<void> {
    if (mode() === 'http') return crm.deleteNote(customerId, noteId);
    return backendOnly<void>('Note deletion');
  },

  // ---- Tags (§3) -----------------------------------------------------------
  listTags(): Promise<{ items: BackendCustomerTag[]; total: number }> {
    if (mode() === 'http') return crm.listTags();
    return backendOnly<{ items: BackendCustomerTag[]; total: number }>('Customer tags');
  },
  listCustomerTags(customerId: number): Promise<{ items: BackendCustomerTag[]; total: number }> {
    if (mode() === 'http') return crm.listCustomerTags(customerId);
    return backendOnly<{ items: BackendCustomerTag[]; total: number }>('Assigned customer tags');
  },
  createTag(payload: Parameters<typeof crm.createTag>[0]): Promise<BackendCustomerTag> {
    if (mode() === 'http') return crm.createTag(payload);
    return backendOnly<BackendCustomerTag>('Tag creation');
  },
  assignTag(customerId: number, tagId: number): Promise<BackendCustomerTag> {
    if (mode() === 'http') return crm.assignTag(customerId, tagId);
    return backendOnly<BackendCustomerTag>('Tag assignment');
  },
  detachTag(customerId: number, tagId: number): Promise<void> {
    if (mode() === 'http') return crm.detachTag(customerId, tagId);
    return backendOnly<void>('Tag removal');
  },

  // ---- Follow-ups (§3) -----------------------------------------------------
  listFollowups(query: Parameters<typeof crm.listFollowups>[0] = {}): Promise<Paginated<BackendCustomerFollowup>> {
    if (mode() === 'http') return crm.listFollowups(query);
    return backendOnly<Paginated<BackendCustomerFollowup>>('Follow-ups');
  },
  createFollowup(payload: Parameters<typeof crm.createFollowup>[0]): Promise<BackendCustomerFollowup> {
    if (mode() === 'http') return crm.createFollowup(payload);
    return backendOnly<BackendCustomerFollowup>('Follow-up creation');
  },
  updateFollowup(id: number, payload: Parameters<typeof crm.updateFollowup>[1]): Promise<BackendCustomerFollowup> {
    if (mode() === 'http') return crm.updateFollowup(id, payload);
    return backendOnly<BackendCustomerFollowup>('Follow-up update');
  },
  deleteFollowup(id: number): Promise<void> {
    if (mode() === 'http') return crm.deleteFollowup(id);
    return backendOnly<void>('Follow-up deletion');
  },

  // ---- Profile classification (§3) ----------------------------------------
  getProfile(customerId: number): Promise<BackendCustomerProfile> {
    if (mode() === 'http') return crm.getProfile(customerId);
    return backendOnly<BackendCustomerProfile>('Customer profile read');
  },
  updateProfile(customerId: number, payload: Parameters<typeof crm.updateProfile>[1]): Promise<BackendCustomerProfile> {
    if (mode() === 'http') return crm.updateProfile(customerId, payload);
    return backendOnly<BackendCustomerProfile>('Customer profile update');
  },
};
