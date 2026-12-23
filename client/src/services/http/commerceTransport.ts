import { ApiError } from '../types';
import * as http from './commerce';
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
  DeliveryConfigConflicts,
  DeliveryQuoteInput,
  DeliveryQuoteResult,
  Query,
} from './commerce';
import type { Paginated } from './orders';

/**
 * HTTP transport for the V7 payments / refunds / returns / delivery domain.
 *
 * Backend-native by design: money movement, refund obligations and the RMA
 * lifecycle live exclusively on the server. A transport failure is never
 * silently swallowed or substituted (§43 of the V6 contract carries over
 * verbatim).
 */

export const commerceV7Transport = {

  // ---- Customer payment self-service (§08–§12) ---------------------------
  getPaymentMethods(orderId: string): Promise<{ methods: BackendPaymentMethod[]; bankDetails?: Record<string, string> }> {
    return http.getPaymentMethods(orderId);
  },
  initiatePayment(orderId: string, methodCode: string): Promise<{ intent: BackendPaymentIntent }> {
    return http.initiatePayment(orderId, methodCode);
  },
  listPayments(orderId: string): Promise<{ intents: BackendPaymentIntent[] }> {
    return http.listPayments(orderId);
  },
  uploadPaymentEvidence(orderId: string, file: File, reference?: string): Promise<{ evidence: BackendPaymentEvidence }> {
    return http.uploadPaymentEvidence(orderId, file, reference);
  },

  // ---- Customer return self-service (§32–§35) ----------------------------
  getReturnEligibility(orderId: string): Promise<BackendReturnEligibility> {
    return http.getReturnEligibility(orderId);
  },
  createReturn(orderId: string, input: CreateReturnInput): Promise<{ return: BackendReturnRequest }> {
    return http.createReturn(orderId, input);
  },
  listMyReturns(query: Query = {}): Promise<Paginated<BackendReturnRequest>> {
    return http.listMyReturns(query);
  },
  getMyReturn(id: string): Promise<{ return: BackendReturnRequest }> {
    return http.getMyReturn(id);
  },
  cancelMyReturn(id: string, reason?: string): Promise<{ return: BackendReturnRequest }> {
    return http.cancelMyReturn(id, reason);
  },

  // ---- Checkout delivery quotation (§24) ---------------------------------
  requestDeliveryQuote(sessionUuid: string, input: DeliveryQuoteInput): Promise<DeliveryQuoteResult> {
    return http.requestDeliveryQuote(sessionUuid, input);
  },

  // ---- Admin payments console (§14–§17) ----------------------------------
  adminListPaymentMethods(): Promise<{ methods: BackendPaymentMethod[] }> {
    return http.adminListPaymentMethods();
  },
  adminListPaymentIntents(query: Query = {}): Promise<Paginated<BackendPaymentIntent>> {
    return http.adminListPaymentIntents(query);
  },
  /** Open (or reuse) the order's payment intent so staff can collect (§08/§12). */
  adminCreatePaymentIntent(
    orderId: string | number,
    methodCode?: string,
  ): Promise<{ intent: BackendPaymentIntent }> {
    return http.adminCreatePaymentIntent(orderId, methodCode);
  },
  adminGetPaymentIntent(id: string | number): Promise<{ intent: BackendPaymentIntent }> {
    return http.adminGetPaymentIntent(id);
  },
  adminReconcilePayment(
    id: string | number,
  ): Promise<Awaited<ReturnType<typeof http.adminReconcilePayment>>> {
    return http.adminReconcilePayment(id);
  },
  /** Opens a collection attempt; staff confirm against that attempt (§12). */
  adminCreateAttempt(intentId: string | number): Promise<{ attempt: BackendPaymentAttempt }> {
    return http.adminCreateAttempt(intentId);
  },
  adminListTransactions(query: Query = {}): Promise<Paginated<BackendPaymentTransaction>> {
    return http.adminListTransactions(query);
  },
  adminGetEvidence(id: string | number): Promise<{ evidence: BackendPaymentEvidence }> {
    return http.adminGetEvidence(id);
  },
  adminConfirmCash(attemptId: string | number, amountMinor: number, notes?: string): Promise<{ attempt: BackendPaymentAttempt }> {
    return http.adminConfirmCash(attemptId, amountMinor, notes);
  },
  adminConfirmBank(attemptId: string | number, receivedMinor: number, reference?: string, notes?: string): Promise<{ attempt: BackendPaymentAttempt }> {
    return http.adminConfirmBank(attemptId, receivedMinor, reference, notes);
  },
  adminFailAttempt(attemptId: string | number, reasonCode: string): Promise<{ attempt: BackendPaymentAttempt }> {
    return http.adminFailAttempt(attemptId, reasonCode);
  },

  // ---- Admin refunds console (§38–§40) ------------------------------------
  adminListRefunds(query: Query = {}): Promise<Paginated<BackendRefund>> {
    return http.adminListRefunds(query);
  },
  adminCreateRefund(input: Parameters<typeof http.adminCreateRefund>[0]): Promise<{ refund: BackendRefund }> {
    return http.adminCreateRefund(input);
  },
  adminGetRefund(id: string | number): Promise<{ refund: BackendRefund }> {
    return http.adminGetRefund(id);
  },
  adminApproveRefund(id: string | number): Promise<{ refund: BackendRefund }> {
    return http.adminApproveRefund(id);
  },
  adminExecuteRefund(id: string | number, executionMethod: 'provider' | 'manual_cash' | 'manual_bank'): Promise<{ refund: BackendRefund }> {
    return http.adminExecuteRefund(id, executionMethod);
  },
  adminCancelRefund(id: string | number, reason?: string): Promise<{ refund: BackendRefund }> {
    return http.adminCancelRefund(id, reason);
  },

  // ---- Admin RMA console (§32–§43) ----------------------------------------
  adminListReturns(query: Query = {}): Promise<Paginated<BackendReturnRequest>> {
    return http.adminListReturns(query);
  },
  adminGetReturn(id: string | number): Promise<{ return: BackendReturnRequest }> {
    return http.adminGetReturn(id);
  },
  adminAuthorizeReturn(id: string | number, input: Parameters<typeof http.adminAuthorizeReturn>[1]): Promise<{ return: BackendReturnRequest }> {
    return http.adminAuthorizeReturn(id, input);
  },
  adminRecordReceipt(id: string | number, quantities: Record<string, number>): Promise<{ return: BackendReturnRequest }> {
    return http.adminRecordReceipt(id, quantities);
  },
  adminRecordInspection(id: string | number, items: Parameters<typeof http.adminRecordInspection>[1], overallNotes?: string): Promise<{ return: BackendReturnRequest }> {
    return http.adminRecordInspection(id, items, overallNotes);
  },
  adminRecordDispositions(id: string | number, dispositions: Parameters<typeof http.adminRecordDispositions>[1]): Promise<{ return: BackendReturnRequest }> {
    return http.adminRecordDispositions(id, dispositions);
  },
  adminCompleteReturn(id: string | number): Promise<{ return: BackendReturnRequest }> {
    return http.adminCompleteReturn(id);
  },
  adminCancelReturn(id: string | number, reason?: string): Promise<{ return: BackendReturnRequest }> {
    return http.adminCancelReturn(id, reason);
  },
  adminRestockReturn(
    id: string | number,
    input: Parameters<typeof http.adminRestockReturn>[1],
  ): Promise<Awaited<ReturnType<typeof http.adminRestockReturn>>> {
    return http.adminRestockReturn(id, input);
  },

  // ---- Admin delivery oversight (§18–§24) — read-only ---------------------
  adminListDeliveryMethods(): Promise<{ methods: BackendDeliveryMethod[] }> {
    return http.adminListDeliveryMethods();
  },
  adminGetDeliveryMethod(id: string | number): Promise<{ method: BackendDeliveryMethod & { zones: Array<Record<string, unknown>>; rates: Array<Record<string, unknown>> } }> {
    return http.adminGetDeliveryMethod(id);
  },
  adminListDeliveryQuotes(query: Query = {}): Promise<Paginated<BackendDeliveryQuote>> {
    return http.adminListDeliveryQuotes(query);
  },
  /** BUG-013 — read-only conflict report between settings and legacy sources. */
  adminGetDeliveryConfigConflicts(): Promise<DeliveryConfigConflicts> {
    return http.adminGetDeliveryConfigConflicts();
  },
};