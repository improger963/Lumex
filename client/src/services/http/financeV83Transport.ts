import { ApiError } from '../types';
import * as crm from './crm';
import * as finance from './finance';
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
 * HTTP transport for the V8.3 / V8.3.2 finance + CRM surfaces (§2, §3, §4).
 *
 * Backend-native by design, exactly like the V7 money domain: the treasury
 * ledger, the posted journal and the CRM follow-ups exist only on the server.
 * A transport failure is never swallowed or substituted — errors surface
 * unchanged.
 */

export const financeV83Transport = {

  // ---- Treasury movements (§2 income / expense) ---------------------------
  listMovements(query: Query = {}): Promise<Paginated<BackendFinancialMovement>> {
    return finance.listMovements(query);
  },
  getMovement(id: number): Promise<BackendFinancialMovement> {
    return finance.getMovement(id);
  },
  createMovement(payload: Parameters<typeof finance.createMovement>[0]): Promise<BackendFinancialMovement> {
    return finance.createMovement(payload);
  },
  voidMovement(id: number, reason: string): Promise<BackendFinancialMovement> {
    return finance.voidMovement(id, reason);
  },

  // ---- Internal transfers (§2 cash ↔ bank) --------------------------------
  listTransfers(query: Query = {}): Promise<Paginated<BackendFinancialTransfer>> {
    return finance.listTransfers(query);
  },
  createTransfer(payload: Parameters<typeof finance.createTransfer>[0]): Promise<BackendFinancialTransfer> {
    return finance.createTransfer(payload);
  },
  postTransfer(id: number): Promise<BackendFinancialTransfer> {
    return finance.postTransfer(id);
  },
  cancelTransfer(id: number): Promise<BackendFinancialTransfer> {
    return finance.cancelTransfer(id);
  },

  // ---- Categories + settlement accounts -----------------------------------
  listCategories(query: Query = {}): Promise<{ items: BackendFinancialCategory[]; total: number }> {
    return finance.listCategories(query);
  },
  createCategory(payload: Parameters<typeof finance.createCategory>[0]): Promise<BackendFinancialCategory> {
    return finance.createCategory(payload);
  },
  updateCategory(id: number, payload: Parameters<typeof finance.updateCategory>[1]): Promise<BackendFinancialCategory> {
    return finance.updateCategory(id, payload);
  },
  listFinancialAccounts(
    query: Query = {},
  ): Promise<{ items: BackendFinancialAccount[] }> {
    return finance.listFinancialAccounts(query);
  },
  listBalances(): Promise<{ items: BackendTreasuryBalance[]; note: string }> {
    return finance.listTreasuryBalances();
  },

  // ---- Debt ledgers (§4) ---------------------------------------------------
  listReceivables(query: Query = {}): Promise<Paginated<BackendReceivable>> {
    return finance.listReceivables(query);
  },
  listPayables(query: Query = {}): Promise<Paginated<BackendPayable>> {
    return finance.listPayables(query);
  },

  // ---- Reports (§4) --------------------------------------------------------
  reportSales(range: ReportRange & { granularity?: 'day' | 'month' } = {}): Promise<BackendSalesReport> {
    return finance.reportSales(range);
  },
  reportProfit(range: ReportRange = {}): Promise<BackendProfitReport> {
    return finance.reportProfit(range);
  },
  reportCashFlow(range: ReportRange = {}): Promise<BackendCashFlowReport> {
    return finance.reportCashFlow(range);
  },
  reportCustomerDebts(range: ReportRange = {}): Promise<BackendDebtReport> {
    return finance.reportCustomerDebts(range);
  },
  reportSupplierDebts(range: ReportRange = {}): Promise<BackendDebtReport> {
    return finance.reportSupplierDebts(range);
  },
  reportInventoryValue(): Promise<BackendInventoryValueReport> {
    return finance.reportInventoryValue();
  },
  reportBestSellers(range: ReportRange = {}): Promise<BackendBestSellersReport> {
    return finance.reportBestSellers(range);
  },
  reportProductProfitability(range: ReportRange = {}): Promise<BackendProfitabilityReport> {
    return finance.reportProductProfitability(range);
  },
  reportCustomerStats(range: ReportRange = {}): Promise<BackendCustomerStatsReport> {
    return finance.reportCustomerStats(range);
  },
};

export const crmTransport = {

  // ---- Customer directory (§3 picker source) --------------------------------
  listCustomers(query: { q?: string } = {}): Promise<{ items: BackendCrmCustomerOption[] }> {
    return crm.listCustomers(query);
  },

  // ---- Notes (§3) ----------------------------------------------------------
  listNotes(customerId: number, query: Query = {}): Promise<Paginated<BackendCustomerNote>> {
    return crm.listNotes(customerId, query);
  },
  createNote(customerId: number, payload: Parameters<typeof crm.createNote>[1]): Promise<BackendCustomerNote> {
    return crm.createNote(customerId, payload);
  },
  pinNote(customerId: number, noteId: number): Promise<BackendCustomerNote> {
    return crm.pinNote(customerId, noteId);
  },
  deleteNote(customerId: number, noteId: number): Promise<void> {
    return crm.deleteNote(customerId, noteId);
  },

  // ---- Tags (§3) -----------------------------------------------------------
  listTags(): Promise<{ items: BackendCustomerTag[]; total: number }> {
    return crm.listTags();
  },
  listCustomerTags(customerId: number): Promise<{ items: BackendCustomerTag[]; total: number }> {
    return crm.listCustomerTags(customerId);
  },
  createTag(payload: Parameters<typeof crm.createTag>[0]): Promise<BackendCustomerTag> {
    return crm.createTag(payload);
  },
  assignTag(customerId: number, tagId: number): Promise<BackendCustomerTag> {
    return crm.assignTag(customerId, tagId);
  },
  detachTag(customerId: number, tagId: number): Promise<void> {
    return crm.detachTag(customerId, tagId);
  },

  // ---- Follow-ups (§3) -----------------------------------------------------
  listFollowups(query: Parameters<typeof crm.listFollowups>[0] = {}): Promise<Paginated<BackendCustomerFollowup>> {
    return crm.listFollowups(query);
  },
  createFollowup(payload: Parameters<typeof crm.createFollowup>[0]): Promise<BackendCustomerFollowup> {
    return crm.createFollowup(payload);
  },
  updateFollowup(id: number, payload: Parameters<typeof crm.updateFollowup>[1]): Promise<BackendCustomerFollowup> {
    return crm.updateFollowup(id, payload);
  },
  deleteFollowup(id: number): Promise<void> {
    return crm.deleteFollowup(id);
  },

  // ---- Profile classification (§3) ----------------------------------------
  getProfile(customerId: number): Promise<BackendCustomerProfile> {
    return crm.getProfile(customerId);
  },
  updateProfile(customerId: number, payload: Parameters<typeof crm.updateProfile>[1]): Promise<BackendCustomerProfile> {
    return crm.updateProfile(customerId, payload);
  },
};
