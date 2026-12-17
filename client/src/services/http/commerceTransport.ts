import { ApiError } from '../types';
import * as http from './commerce';
import { getApiTransport } from './client';
import type {
  BackendDeliveryMethod,
  BackendDeliveryQuote,
  BackendPaymentAttempt,
  BackendPaymentEvidence,
  BackendPaymentIntent,
  BackendPaymentMethod,
  BackendPaymentTransaction,
  BackendRefund,
  BackendReturnEligibility,
  BackendReturnRequest,
  CreateReturnInput,
  DeliveryQuoteInput,
  DeliveryQuoteResult,
  Query,
} from './commerce';
import type { Paginated } from './orders';

/**
 * Transport selector for the V7 payments / refunds / returns / delivery domain.
 *
 * Backend-native by design: there is NO demo counterpart for money movement,
 * refund obligations or RMA lifecycle — the IndexedDB demo never fabricated a
 * capture, a refund or a return window. In demo mode every V7 method rejects
 * loudly via {@link backendOnly} instead of inventing data, and in http mode a
 * transport failure is never silently swallowed into mock state (§43 of the
 * V6 contract carries over verbatim).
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

export const commerceV7Transport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---- Customer payment self-service (§08–§12) ---------------------------
  getPaymentMethods(orderId: string): Promise<{ methods: BackendPaymentMethod[]; bankDetails?: Record<string, string> }> {
    if (mode() === 'http') return http.getPaymentMethods(orderId);
    return backendOnly<{ methods: BackendPaymentMethod[] }>('Payment methods');
  },
  initiatePayment(orderId: string, methodCode: string): Promise<{ intent: BackendPaymentIntent }> {
    if (mode() === 'http') return http.initiatePayment(orderId, methodCode);
    return backendOnly<{ intent: BackendPaymentIntent }>('Payment initiation');
  },
  listPayments(orderId: string): Promise<{ intents: BackendPaymentIntent[] }> {
    if (mode() === 'http') return http.listPayments(orderId);
    return backendOnly<{ intents: BackendPaymentIntent[] }>('Payment history');
  },
  uploadPaymentEvidence(orderId: string, file: File, reference?: string): Promise<{ evidence: BackendPaymentEvidence }> {
    if (mode() === 'http') return http.uploadPaymentEvidence(orderId, file, reference);
    return backendOnly<{ evidence: BackendPaymentEvidence }>('Payment evidence upload');
  },

  // ---- Customer return self-service (§32–§35) ----------------------------
  getReturnEligibility(orderId: string): Promise<BackendReturnEligibility> {
    if (mode() === 'http') return http.getReturnEligibility(orderId);
    return backendOnly<BackendReturnEligibility>('Return eligibility');
  },
  createReturn(orderId: string, input: CreateReturnInput): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.createReturn(orderId, input);
    return backendOnly<{ return: BackendReturnRequest }>('Return request');
  },
  listMyReturns(query: Query = {}): Promise<Paginated<BackendReturnRequest>> {
    if (mode() === 'http') return http.listMyReturns(query);
    return backendOnly<Paginated<BackendReturnRequest>>('Return history');
  },
  getMyReturn(id: string): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.getMyReturn(id);
    return backendOnly<{ return: BackendReturnRequest }>('Return detail');
  },
  cancelMyReturn(id: string, reason?: string): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.cancelMyReturn(id, reason);
    return backendOnly<{ return: BackendReturnRequest }>('Return cancellation');
  },

  // ---- Checkout delivery quotation (§24) ---------------------------------
  requestDeliveryQuote(sessionUuid: string, input: DeliveryQuoteInput): Promise<DeliveryQuoteResult> {
    if (mode() === 'http') return http.requestDeliveryQuote(sessionUuid, input);
    return backendOnly<DeliveryQuoteResult>('Delivery quotation');
  },

  // ---- Admin payments console (§14–§17) ----------------------------------
  adminListPaymentMethods(): Promise<{ methods: BackendPaymentMethod[] }> {
    if (mode() === 'http') return http.adminListPaymentMethods();
    return backendOnly<{ methods: BackendPaymentMethod[] }>('Admin payment methods');
  },
  adminListPaymentIntents(query: Query = {}): Promise<Paginated<BackendPaymentIntent>> {
    if (mode() === 'http') return http.adminListPaymentIntents(query);
    return backendOnly<Paginated<BackendPaymentIntent>>('Admin payment intents');
  },
  adminGetPaymentIntent(id: string | number): Promise<{ intent: BackendPaymentIntent }> {
    if (mode() === 'http') return http.adminGetPaymentIntent(id);
    return backendOnly<{ intent: BackendPaymentIntent }>('Admin payment intent detail');
  },
  adminReconcilePayment(
    id: string | number,
  ): Promise<Awaited<ReturnType<typeof http.adminReconcilePayment>>> {
    if (mode() === 'http') return http.adminReconcilePayment(id);
    return backendOnly<Awaited<ReturnType<typeof http.adminReconcilePayment>>>('Payment reconciliation');
  },
  /** Opens a collection attempt; staff confirm against that attempt (§12). */
  adminCreateAttempt(intentId: string | number): Promise<{ attempt: BackendPaymentAttempt }> {
    if (mode() === 'http') return http.adminCreateAttempt(intentId);
    return backendOnly<{ attempt: BackendPaymentAttempt }>('Payment attempt creation');
  },
  adminListTransactions(query: Query = {}): Promise<Paginated<BackendPaymentTransaction>> {
    if (mode() === 'http') return http.adminListTransactions(query);
    return backendOnly<Paginated<BackendPaymentTransaction>>('Payment ledger');
  },
  adminGetEvidence(id: string | number): Promise<{ evidence: BackendPaymentEvidence }> {
    if (mode() === 'http') return http.adminGetEvidence(id);
    return backendOnly<{ evidence: BackendPaymentEvidence }>('Payment evidence');
  },
  adminConfirmCash(attemptId: string | number, amountMinor: number, notes?: string): Promise<{ attempt: BackendPaymentAttempt }> {
    if (mode() === 'http') return http.adminConfirmCash(attemptId, amountMinor, notes);
    return backendOnly<{ attempt: BackendPaymentAttempt }>('Cash collection confirmation');
  },
  adminConfirmBank(attemptId: string | number, receivedMinor: number, reference?: string, notes?: string): Promise<{ attempt: BackendPaymentAttempt }> {
    if (mode() === 'http') return http.adminConfirmBank(attemptId, receivedMinor, reference, notes);
    return backendOnly<{ attempt: BackendPaymentAttempt }>('Bank transfer confirmation');
  },
  adminFailAttempt(attemptId: string | number, reasonCode: string): Promise<{ attempt: BackendPaymentAttempt }> {
    if (mode() === 'http') return http.adminFailAttempt(attemptId, reasonCode);
    return backendOnly<{ attempt: BackendPaymentAttempt }>('Payment failure recording');
  },

  // ---- Admin refunds console (§38–§40) ------------------------------------
  adminListRefunds(query: Query = {}): Promise<Paginated<BackendRefund>> {
    if (mode() === 'http') return http.adminListRefunds(query);
    return backendOnly<Paginated<BackendRefund>>('Admin refunds');
  },
  adminCreateRefund(input: Parameters<typeof http.adminCreateRefund>[0]): Promise<{ refund: BackendRefund }> {
    if (mode() === 'http') return http.adminCreateRefund(input);
    return backendOnly<{ refund: BackendRefund }>('Refund obligation');
  },
  adminGetRefund(id: string | number): Promise<{ refund: BackendRefund }> {
    if (mode() === 'http') return http.adminGetRefund(id);
    return backendOnly<{ refund: BackendRefund }>('Refund detail');
  },
  adminApproveRefund(id: string | number): Promise<{ refund: BackendRefund }> {
    if (mode() === 'http') return http.adminApproveRefund(id);
    return backendOnly<{ refund: BackendRefund }>('Refund approval');
  },
  adminExecuteRefund(id: string | number, executionMethod: 'provider' | 'manual_cash' | 'manual_bank'): Promise<{ refund: BackendRefund }> {
    if (mode() === 'http') return http.adminExecuteRefund(id, executionMethod);
    return backendOnly<{ refund: BackendRefund }>('Refund execution');
  },
  adminCancelRefund(id: string | number, reason?: string): Promise<{ refund: BackendRefund }> {
    if (mode() === 'http') return http.adminCancelRefund(id, reason);
    return backendOnly<{ refund: BackendRefund }>('Refund cancellation');
  },

  // ---- Admin RMA console (§32–§43) ----------------------------------------
  adminListReturns(query: Query = {}): Promise<Paginated<BackendReturnRequest>> {
    if (mode() === 'http') return http.adminListReturns(query);
    return backendOnly<Paginated<BackendReturnRequest>>('Admin returns');
  },
  adminGetReturn(id: string | number): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.adminGetReturn(id);
    return backendOnly<{ return: BackendReturnRequest }>('Admin return detail');
  },
  adminAuthorizeReturn(id: string | number, input: Parameters<typeof http.adminAuthorizeReturn>[1]): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.adminAuthorizeReturn(id, input);
    return backendOnly<{ return: BackendReturnRequest }>('Return authorization');
  },
  adminRecordReceipt(id: string | number, quantities: Record<string, number>): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.adminRecordReceipt(id, quantities);
    return backendOnly<{ return: BackendReturnRequest }>('Return receipt');
  },
  adminRecordInspection(id: string | number, items: Parameters<typeof http.adminRecordInspection>[1], overallNotes?: string): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.adminRecordInspection(id, items, overallNotes);
    return backendOnly<{ return: BackendReturnRequest }>('Return inspection');
  },
  adminRecordDispositions(id: string | number, dispositions: Parameters<typeof http.adminRecordDispositions>[1]): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.adminRecordDispositions(id, dispositions);
    return backendOnly<{ return: BackendReturnRequest }>('Return dispositions');
  },
  adminCompleteReturn(id: string | number): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.adminCompleteReturn(id);
    return backendOnly<{ return: BackendReturnRequest }>('Return completion');
  },
  adminCancelReturn(id: string | number, reason?: string): Promise<{ return: BackendReturnRequest }> {
    if (mode() === 'http') return http.adminCancelReturn(id, reason);
    return backendOnly<{ return: BackendReturnRequest }>('Return cancellation');
  },
  adminRestockReturn(
    id: string | number,
    input: Parameters<typeof http.adminRestockReturn>[1],
  ): Promise<Awaited<ReturnType<typeof http.adminRestockReturn>>> {
    if (mode() === 'http') return http.adminRestockReturn(id, input);
    return backendOnly<Awaited<ReturnType<typeof http.adminRestockReturn>>>('Return restock');
  },

  // ---- Admin delivery oversight (§18–§24) — read-only ---------------------
  adminListDeliveryMethods(): Promise<{ methods: BackendDeliveryMethod[] }> {
    if (mode() === 'http') return http.adminListDeliveryMethods();
    return backendOnly<{ methods: BackendDeliveryMethod[] }>('Admin delivery methods');
  },
  adminGetDeliveryMethod(id: string | number): Promise<{ method: BackendDeliveryMethod & { zones: Array<Record<string, unknown>>; rates: Array<Record<string, unknown>> } }> {
    if (mode() === 'http') return http.adminGetDeliveryMethod(id);
    return backendOnly('Admin delivery method detail');
  },
  adminListDeliveryQuotes(query: Query = {}): Promise<Paginated<BackendDeliveryQuote>> {
    if (mode() === 'http') return http.adminListDeliveryQuotes(query);
    return backendOnly<Paginated<BackendDeliveryQuote>>('Admin delivery quotes');
  },
};