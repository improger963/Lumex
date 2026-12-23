import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  BackendPaymentAttempt,
  BackendPaymentIntent,
  BackendPaymentMethod,
  BackendPaymentTransaction,
  BackendRefund,
  BackendReturnRequest,
  Query,
} from '../../services/http/commerce';
import type { Paginated } from '../../services/http/orders';

/**
 * V8.3.4 §01 — hooks for the Backend V7 commerce consoles: payments, refunds and
 * the RMA pipeline.
 *
 * The transports already existed (V7 shipped them); what was missing was a
 * consumer, so in http mode the admin had no way to collect a payment, approve a
 * refund or walk an RMA. These hooks are the only place those endpoints are
 * reached from. Every query is disabled outside http transport — the IndexedDB
 * demo has no payment intent, no collection attempt and no refund obligation, so
 * a disabled query plus the page's backend-required notice is the honest state
 * (§6: never a silent fall back to demo money).
 *
 * Money stays integer minor end-to-end; the server decides what is captured,
 * owed or restocked, and the client re-reads the projection after every write.
 */


// -----------------------------------------------------------------------------
// Payments (§14–§17)
// -----------------------------------------------------------------------------

/** Configured method catalogue, including inactive rows (admin projection). */
export function usePaymentMethods() {
  return useQuery<{ methods: BackendPaymentMethod[] }>({
    queryKey: queryKeys.admin.commerceOps.methods,
    queryFn: () => api.commerceV7Api.adminListPaymentMethods(),
    staleTime: 5 * 60_000,
  });
}

export function usePaymentIntents(params: Query = {}) {
  return useQuery<Paginated<BackendPaymentIntent>>({
    queryKey: queryKeys.admin.commerceOps.intents(params),
    queryFn: () => api.commerceV7Api.adminListPaymentIntents(params),
    staleTime: 20_000,
  });
}

/** Intent detail carries attempts, evidence counts and the ledger (§15). */
export function usePaymentIntent(id?: string | null) {
  return useQuery<{ intent: BackendPaymentIntent }>({
    queryKey: queryKeys.admin.commerceOps.intent(id ?? undefined),
    queryFn: () => api.commerceV7Api.adminGetPaymentIntent(id as string),
    enabled: !!id,
    staleTime: 10_000,
  });
}

export function usePaymentTransactions(params: Query = {}) {
  return useQuery<Paginated<BackendPaymentTransaction>>({
    queryKey: queryKeys.admin.commerceOps.transactions(params),
    queryFn: () => api.commerceV7Api.adminListTransactions(params),
    staleTime: 20_000,
  });
}

function usePaymentMutation<TVars, TRes>(fn: (vars: TVars) => Promise<TRes>) {
  const queryClient = useQueryClient();
  return useMutation<TRes, unknown, TVars>({
    mutationFn: fn,
    onSuccess: () => invalidateDomain(queryClient, 'paymentChanged'),
  });
}

/** Open a collection attempt at the moment staff start collecting (§12). */
export function useCreatePaymentAttempt() {
  return usePaymentMutation<string, { attempt: BackendPaymentAttempt }>(
    (intentId) => api.commerceV7Api.adminCreateAttempt(intentId),
  );
}

/** Phase 03 — open (or reuse) the order's intent from the order detail page. */
export function useCreatePaymentIntent() {
  return usePaymentMutation<{ orderId: string; methodCode?: string }, { intent: BackendPaymentIntent }>(
    ({ orderId, methodCode }) => api.commerceV7Api.adminCreatePaymentIntent(orderId, methodCode),
  );
}

/** Cash collection is an explicit staff act with a server-checked amount (§08). */
export function useConfirmCash() {
  return usePaymentMutation<{ attemptId: string; amountMinor: number; notes?: string }, { attempt: BackendPaymentAttempt }>(
    ({ attemptId, amountMinor, notes }) =>
      api.commerceV7Api.adminConfirmCash(attemptId, amountMinor, notes),
  );
}

/** Bank confirmation needs the received amount; evidence alone never confirms (§09). */
export function useConfirmBank() {
  return usePaymentMutation<
    { attemptId: string; receivedMinor: number; reference?: string; notes?: string },
    { attempt: BackendPaymentAttempt }
  >(({ attemptId, receivedMinor, reference, notes }) =>
    api.commerceV7Api.adminConfirmBank(attemptId, receivedMinor, reference, notes),
  );
}

export function useFailPaymentAttempt() {
  return usePaymentMutation<{ attemptId: string; reasonCode: string }, { attempt: BackendPaymentAttempt }>(
    ({ attemptId, reasonCode }) => api.commerceV7Api.adminFailAttempt(attemptId, reasonCode),
  );
}

/** Reconciliation is recorded server-side as its own row; the client computes nothing. */
export function useReconcilePayment() {
  return usePaymentMutation<string, Awaited<ReturnType<typeof api.commerceV7Api.adminReconcilePayment>>>(
    (intentId) => api.commerceV7Api.adminReconcilePayment(intentId),
  );
}

// -----------------------------------------------------------------------------
// Refund obligations (§38–§40)
// -----------------------------------------------------------------------------

export function useRefunds(params: Query = {}) {
  return useQuery<Paginated<BackendRefund>>({
    queryKey: queryKeys.admin.commerceOps.refunds(params),
    queryFn: () => api.commerceV7Api.adminListRefunds(params),
    staleTime: 20_000,
  });
}

export function useRefund(id?: string | null) {
  return useQuery<{ refund: BackendRefund }>({
    queryKey: queryKeys.admin.commerceOps.refund(id ?? undefined),
    queryFn: () => api.commerceV7Api.adminGetRefund(id as string),
    enabled: !!id,
    staleTime: 10_000,
  });
}

function useRefundMutation<TVars, TRes>(fn: (vars: TVars) => Promise<TRes>) {
  const queryClient = useQueryClient();
  return useMutation<TRes, unknown, TVars>({
    mutationFn: fn,
    onSuccess: () => invalidateDomain(queryClient, 'refundChanged'),
  });
}

export function useCreateRefund() {
  return useRefundMutation<Parameters<typeof api.commerceV7Api.adminCreateRefund>[0], { refund: BackendRefund }>(
    (input) => api.commerceV7Api.adminCreateRefund(input),
  );
}

/** requested → pending_execution (§39). */
export function useApproveRefund() {
  return useRefundMutation<string, { refund: BackendRefund }>(
    (id) => api.commerceV7Api.adminApproveRefund(id),
  );
}

/** pending_execution → succeeded/failed; the journal entry is the server's call. */
export function useExecuteRefund() {
  return useRefundMutation<
    { id: string; executionMethod: 'provider' | 'manual_cash' | 'manual_bank' },
    { refund: BackendRefund }
  >(({ id, executionMethod }) => api.commerceV7Api.adminExecuteRefund(id, executionMethod));
}

export function useCancelRefund() {
  return useRefundMutation<{ id: string; reason?: string }, { refund: BackendRefund }>(
    ({ id, reason }) => api.commerceV7Api.adminCancelRefund(id, reason),
  );
}

// -----------------------------------------------------------------------------
// RMA pipeline (§32–§43)
// -----------------------------------------------------------------------------

export function useRmas(params: Query = {}) {
  return useQuery<Paginated<BackendReturnRequest>>({
    queryKey: queryKeys.admin.commerceOps.rmas(params),
    queryFn: () => api.commerceV7Api.adminListReturns(params),
    staleTime: 15_000,
  });
}

/**
 * RMAs for a single order. Stays disabled until the caller has the NUMERIC order
 * id: `AdminReturnController::index` casts `orderId` to int, so passing the display
 * order number would silently match `order_id = 0` and show an empty list.
 */
export function useOrderRmas(orderId?: string | null) {
  return useQuery<Paginated<BackendReturnRequest>>({
    queryKey: queryKeys.admin.commerceOps.rmas({ orderId, pageSize: 25 }),
    queryFn: () => api.commerceV7Api.adminListReturns({ orderId: orderId as string, pageSize: 25 }),
    enabled: !!orderId,
    staleTime: 15_000,
  });
}

/** Staff detail: items, receipts, inspections, dispositions and the obligation. */
export function useRma(id?: string | null) {
  return useQuery<{ return: BackendReturnRequest }>({
    queryKey: queryKeys.admin.commerceOps.rma(id ?? undefined),
    queryFn: () => api.commerceV7Api.adminGetReturn(id as string),
    enabled: !!id,
    staleTime: 10_000,
  });
}

function useRmaMutation<TVars, TRes>(fn: (vars: TVars) => Promise<TRes>) {
  const queryClient = useQueryClient();
  return useMutation<TRes, unknown, TVars>({
    mutationFn: fn,
    onSuccess: () => {
      // `returnChanged` keeps the demo console in step in mock mode; the backend
      // rows live under commerceOps and are busted by both payment and refund
      // domains too, because completing an RMA can raise an obligation.
      invalidateDomain(queryClient, 'returnChanged');
      invalidateDomain(queryClient, 'refundChanged');
      invalidateDomain(queryClient, 'stockChanged');
    },
  });
}

/** Approve or reject with per-item approved quantities (§35). */
export function useAuthorizeRma() {
  return useRmaMutation<
    { id: string; input: Parameters<typeof api.commerceV7Api.adminAuthorizeReturn>[1] },
    { return: BackendReturnRequest }
  >(({ id, input }) => api.commerceV7Api.adminAuthorizeReturn(id, input));
}

export function useRecordRmaReceipt() {
  return useRmaMutation<{ id: string; quantities: Record<string, number> }, { return: BackendReturnRequest }>(
    ({ id, quantities }) => api.commerceV7Api.adminRecordReceipt(id, quantities),
  );
}

export function useRecordRmaInspection() {
  return useRmaMutation<
    {
      id: string;
      items: Parameters<typeof api.commerceV7Api.adminRecordInspection>[1];
      overallNotes?: string;
    },
    { return: BackendReturnRequest }
  >(({ id, items, overallNotes }) => api.commerceV7Api.adminRecordInspection(id, items, overallNotes));
}

export function useRecordRmaDispositions() {
  return useRmaMutation<
    { id: string; dispositions: Parameters<typeof api.commerceV7Api.adminRecordDispositions>[1] },
    { return: BackendReturnRequest }
  >(({ id, dispositions }) => api.commerceV7Api.adminRecordDispositions(id, dispositions));
}

/** Restock writes stock through InventoryEngine only; the client sends ids. */
export function useRestockRma() {
  return useRmaMutation<{ id: string; input: Parameters<typeof api.commerceV7Api.adminRestockReturn>[1] }, Awaited<ReturnType<typeof api.commerceV7Api.adminRestockReturn>>>(
    ({ id, input }) => api.commerceV7Api.adminRestockReturn(id, input),
  );
}

export function useCompleteRma() {
  return useRmaMutation<string, { return: BackendReturnRequest }>(
    (id) => api.commerceV7Api.adminCompleteReturn(id),
  );
}

export function useCancelRma() {
  return useRmaMutation<{ id: string; reason?: string }, { return: BackendReturnRequest }>(
    ({ id, reason }) => api.commerceV7Api.adminCancelReturn(id, reason),
  );
}

/**
 * Staff-opened RMA (§34). There is no admin create endpoint: the server exposes
 * return creation only through the account route, which `OrderPolicy::view` also
 * grants to staff holding `orders`, so an operator filing on a customer's behalf
 * uses the same audited path and the same eligibility rules.
 */
export function useCreateRma() {
  return useRmaMutation<
    { orderId: string; input: Parameters<typeof api.commerceV7Api.createReturn>[1] },
    { return: BackendReturnRequest }
  >(({ orderId, input }) => api.commerceV7Api.createReturn(orderId, input));
}

/**
 * Server-side view of the return window, so the UI never invents an eligibility
 * rule. Named apart from `useAdminReturns`' `useReturnEligibility`, which answers a
 * different question: which demo order LINES still have claimable quantity.
 */
export function useServerReturnEligibility(orderId?: string | null) {
  return useQuery({
    queryKey: [...queryKeys.admin.commerceOps.order(orderId ?? undefined), 'eligibility'] as const,
    queryFn: () => api.commerceV7Api.getReturnEligibility(orderId as string),
    enabled: !!orderId,
    staleTime: 30_000,
  });
}

/**
 * Raw backend order. Needed wherever a screen must address server rows rather than
 * the storefront projection: the numeric order id for `?orderId=` filters, and the
 * `order_items.id` values the RMA contract is keyed on.
 */
export function useBackendOrder(id?: string | null) {
  return useQuery({
    queryKey: queryKeys.admin.commerceOps.order(id ?? undefined),
    queryFn: () => api.commerceApi.rawAdminOrder(id as string),
    enabled: !!id,
    staleTime: 30_000,
  });
}
