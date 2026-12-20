import { request } from './client';
import type { Paginated } from './orders';

/**
 * Raw HTTP adapters for the Backend V7 payments / refunds / returns / delivery
 * domain over `/api/v1` (spec §08–§43).
 *
 * Transport only: every function mirrors the frozen V7 resource contract —
 * camelCase keys, string ids, ISO-8601 timestamps and money as INTEGER MINOR
 * units (the V7 contract keeps minor units end-to-end; UIs divide by 100).
 * Nothing here recomputes an amount, a fee or a promised date — the server is
 * the single commercial authority, and a client-submitted figure is never
 * echoed back as authoritative. Evidence file paths and bank references are
 * structurally absent from every projection.
 */

export type Query = Record<string, string | number | boolean | undefined | null>;

// -----------------------------------------------------------------------------
// Backend resource shapes (V7)
// -----------------------------------------------------------------------------

export interface BackendPaymentMethod {
  id: string;
  code: string;
  kind: string;
  name: string | null;
  instructions: string | null;
  isOnline: boolean;
  minAmountMinor: number | null;
  maxAmountMinor: number | null;
  currencies: string[];
  compatibleDeliveryMethods: string[];
  displayOrder: number;
  isActive: boolean;
}

export interface BackendPaymentIntent {
  id: string;
  uuid: string;
  orderId: string;
  orderNumber: string | null;
  amountMinor: number;
  collectedMinor: number;
  refundedMinor: number;
  currency: string;
  methodCode: string;
  status: string;
  statusLabel: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  // Detail channel:
  attempts?: BackendPaymentAttempt[];
  evidenceCount?: number;
  version?: number;
}

export interface BackendPaymentAttempt {
  id: string;
  uuid: string;
  providerCode: string | null;
  amountMinor: number;
  status: string;
  authorizedAt: string | null;
  capturedAt: string | null;
  failedAt: string | null;
  createdAt: string | null;
  // Admin channel only:
  providerRef?: string | null;
  failureReasonCode?: string | null;
}

export interface BackendPaymentTransaction {
  id: string;
  uuid: string;
  orderId: string | null;
  intentId: string | null;
  attemptId: string | null;
  actorId: string | null;
  actorRole: string | null;
  type: string;
  typeLabel: string | null;
  amountMinor: number;
  currency: string;
  status: string;
  providerRef: string | null;
  idempotencyKey: string | null;
  createdAt: string | null;
}

export interface BackendPaymentEvidence {
  id: string;
  uuid: string;
  mimeType: string;
  size: number | null;
  uploadedById: string | null;
  createdAt: string | null;
}

export interface BackendRefund {
  id: string;
  uuid: string;
  orderId: string;
  orderNumber: string | null;
  paymentIntentId: string | null;
  returnRequestId: string | null;
  source: string;
  amountMinor: number;
  currency: string;
  status: string;
  executionMethod: string | null;
  approvedAt: string | null;
  executedAt: string | null;
  createdAt: string | null;
  // Admin channel only:
  providerRef?: string | null;
  approvedById?: string | null;
  executedById?: string | null;
  // Detail channel:
  allocations?: BackendRefundAllocation[];
}

export interface BackendRefundAllocation {
  id: string;
  orderItemId: string;
  sku: string | null;
  quantity: string;
  unitBaseMinor: number;
  unitAppliedMinor: number;
  lineDiscountMinor: number;
  cartAllocationMinor: number;
  taxAllocMinor: number;
  lineTotalMinor: number;
}

/**
 * Return line (ReturnItemResource). Quantities are decimal strings because the
 * columns are decimal(14,3); `orderItemId` is what the authorize/receipt payloads
 * must be keyed by — the engine matches on `order_item_id`, never on the return
 * item id (§35/§36).
 */
export interface BackendReturnItem {
  id: string;
  orderItemId: string;
  sku: string | null;
  /** Snapshot name from the order line, not the current catalog (§32). */
  productName: string | null;
  requestedQty: string;
  approvedQty: string | null;
  receivedQty: string | null;
  lineTotalMinor: number | null;
}

export interface BackendReturnReceipt {
  id: string;
  receivedById: string | null;
  receivedAt: string | null;
}

export interface BackendReturnInspection {
  id: string;
  inspectedById: string | null;
  inspectedAt: string | null;
  /** Rows as stored by ReturnEngine: return_item_id, condition, result, notes. */
  itemsResult: Array<Record<string, unknown>> | null;
  /** The controller wraps the free-text note into { summary } (§36). */
  overallNotes: { summary?: string } | null;
}

export interface BackendReturnDisposition {
  id: string;
  /** Dispositions are keyed by the RETURN item id, unlike receipt/approve. */
  returnItemId: string;
  dispositionType: string;
  quantity: string;
  decidedById: string | null;
  decidedAt: string | null;
  /** Json column, but the endpoint writes a plain string. */
  notes: string | null;
  /** V8.3.2 §2 — set once InventoryEngine took the row back into stock. */
  restockedAt: string | null;
}

export interface BackendReturnRequest {
  id: string;
  uuid: string;
  rmaNumber: string;
  orderId: string;
  orderNumber: string | null;
  returnType: string;
  reasonCode: string | null;
  description: string | null;
  resolutionRequested: string | null;
  status: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  createdAt: string | null;
  approvedAt: string | null;
  completedAt: string | null;
  rejectionReasonCode: string | null;
  // Detail channel (admin):
  items?: BackendReturnItem[];
  receipts?: BackendReturnReceipt[];
  inspections?: BackendReturnInspection[];
  dispositions?: BackendReturnDisposition[];
  /** Latest linked refund obligation, admin detail only (§38). */
  refund?: BackendRefund | null;
}

export interface BackendReturnEligibility {
  eligible: boolean;
  reason: string | null;
  returnWindowDays: number;
  refundableMinor: number;
}

export interface BackendDeliveryMethod {
  id: string;
  code: string;
  kind: string;
  name: string | null;
  description: string | null;
  minOrderMinor: number | null;
  maxWeightKg: number | null;
  leadTimeDays: number | null;
  isActive: boolean;
  displayOrder: number;
}

export interface BackendDeliveryQuote {
  id: string;
  uuid: string;
  deliveryMethodId: number;
  deliveryZoneId: number | null;
  feeMinor: number;
  freeByThreshold: boolean;
  freeByBenefit: boolean;
  promisedMinDate: string | null;
  promisedMaxDate: string | null;
  promisedMode: string;
  restrictions: Record<string, unknown> | null;
  revision: number;
  expiresAt: string | null;
  createdAt: string | null;
}

export interface DeliveryQuoteInput {
  methodCode: string;
  address?: { country?: string; region?: string; city?: string; locality?: string };
}

export interface DeliveryQuoteResult {
  quote: BackendDeliveryQuote;
  available: boolean;
  reason: string | null;
}

/** BUG-013 — one disagreement between the authoritative settings document and a legacy source. */
export interface DeliveryConfigConflict {
  scope: 'settings_vs_config' | 'settings_vs_delivery_engine';
  method: string;
  field: 'enabled' | 'fee_minor' | 'free_above_minor';
  settings: boolean | number;
  config?: boolean | number;
  deliveryEngine?: boolean | number;
  authoritative: 'settings';
}

export interface DeliveryConfigConflicts {
  checkedAt: string;
  conflicts: DeliveryConfigConflict[];
}

export interface CreateReturnInput {
  returnType: 'commercial' | 'defective' | 'damaged_delivery' | 'incorrect_product' | 'warranty';
  reasonCode: string;
  items: Array<{ orderItemId: number; requestedQty: number }>;
  resolutionRequested?: 'refund' | 'exchange';
  description?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
}

// -----------------------------------------------------------------------------
// Customer payment self-service (§08–§12)
// -----------------------------------------------------------------------------

export async function getPaymentMethods(orderId: string): Promise<{
  methods: BackendPaymentMethod[];
  bankDetails?: Record<string, string>;
}> {
  return request(`/account/orders/${orderId}/payment-methods`);
}

export async function initiatePayment(orderId: string, methodCode: string): Promise<{ intent: BackendPaymentIntent }> {
  return request(`/account/orders/${orderId}/payments`, { method: 'POST', body: { methodCode } });
}

export async function listPayments(orderId: string): Promise<{ intents: BackendPaymentIntent[] }> {
  return request(`/account/orders/${orderId}/payments`);
}

/** Private bank-transfer proof (§09). The file path never comes back. */
export async function uploadPaymentEvidence(
  orderId: string,
  file: File,
  reference?: string,
): Promise<{ evidence: BackendPaymentEvidence }> {
  const form = new FormData();
  form.append('file', file);
  if (reference) form.append('reference', reference);
  return request(`/account/orders/${orderId}/payments/evidence`, { method: 'POST', body: form });
}

// -----------------------------------------------------------------------------
// Customer return self-service (§32–§35)
// -----------------------------------------------------------------------------

export async function getReturnEligibility(orderId: string): Promise<BackendReturnEligibility> {
  return request(`/account/orders/${orderId}/return-eligibility`);
}

export async function createReturn(orderId: string, input: CreateReturnInput): Promise<{ return: BackendReturnRequest }> {
  return request(`/account/orders/${orderId}/returns`, { method: 'POST', body: input });
}

export async function listMyReturns(query: Query = {}): Promise<Paginated<BackendReturnRequest>> {
  return request('/account/returns', { query });
}

export async function getMyReturn(id: string): Promise<{ return: BackendReturnRequest }> {
  return request(`/account/returns/${id}`);
}

export async function cancelMyReturn(id: string, reason?: string): Promise<{ return: BackendReturnRequest }> {
  return request(`/account/returns/${id}/cancel`, { method: 'POST', body: { reason } });
}

// -----------------------------------------------------------------------------
// Checkout delivery quotation (§24) — authoritative fee/window, guest-capable
// -----------------------------------------------------------------------------

export async function requestDeliveryQuote(sessionUuid: string, input: DeliveryQuoteInput): Promise<DeliveryQuoteResult> {
  return request(`/checkout/${sessionUuid}/delivery-quote`, { method: 'POST', body: input });
}

// -----------------------------------------------------------------------------
// Admin payments console (§14–§17)
// -----------------------------------------------------------------------------

export async function adminListPaymentMethods(): Promise<{ methods: BackendPaymentMethod[] }> {
  return request('/admin/payments/methods');
}

/** Admin: open (or reuse) a payment intent for an order (§08/§12). */
export async function adminCreatePaymentIntent(
  orderId: string | number,
  methodCode?: string,
): Promise<{ intent: BackendPaymentIntent }> {
  return request('/admin/payments/intents', {
    method: 'POST',
    body: { orderId, ...(methodCode ? { methodCode } : {}) },
  });
}

export async function adminListPaymentIntents(query: Query = {}): Promise<Paginated<BackendPaymentIntent>> {
  return request('/admin/payments/intents', { query });
}

export async function adminGetPaymentIntent(id: string | number): Promise<{ intent: BackendPaymentIntent }> {
  return request(`/admin/payments/intents/${id}`);
}

export async function adminReconcilePayment(id: string | number): Promise<{
  balanced: boolean;
  outstandingMinor: number;
  refundedMinor: number;
  discrepancies: Array<Record<string, unknown>>;
  reconciliationId: string;
}> {
  return request(`/admin/payments/intents/${id}/reconcile`, { method: 'POST' });
}

export async function adminListTransactions(query: Query = {}): Promise<Paginated<BackendPaymentTransaction>> {
  return request('/admin/payments/transactions', { query });
}

export async function adminGetEvidence(id: string | number): Promise<{ evidence: BackendPaymentEvidence }> {
  return request(`/admin/payments/evidence/${id}`);
}

/** Open a collection attempt (§12) — staff work at the moment collection begins. */
export async function adminCreateAttempt(intentId: string | number): Promise<{ attempt: BackendPaymentAttempt }> {
  return request(`/admin/payments/intents/${intentId}/attempts`, { method: 'POST' });
}

/** Explicit cash collection (§08) — staff work, amount from the obligation. */
export async function adminConfirmCash(attemptId: string | number, amountMinor: number, notes?: string): Promise<{ attempt: BackendPaymentAttempt }> {
  return request(`/admin/payments/attempts/${attemptId}/confirm-cash`, {
    method: 'POST',
    body: { amountMinor, notes },
  });
}

/** Explicit bank reconciliation (§09) — evidence upload alone never confirms. */
export async function adminConfirmBank(
  attemptId: string | number,
  receivedMinor: number,
  reference?: string,
  notes?: string,
): Promise<{ attempt: BackendPaymentAttempt }> {
  return request(`/admin/payments/attempts/${attemptId}/confirm-bank`, {
    method: 'POST',
    body: { receivedMinor, reference, notes },
  });
}

export async function adminFailAttempt(attemptId: string | number, reasonCode: string): Promise<{ attempt: BackendPaymentAttempt }> {
  return request(`/admin/payments/attempts/${attemptId}/fail`, { method: 'POST', body: { reasonCode } });
}

// -----------------------------------------------------------------------------
// Admin refunds console (§38–§40) — obligation lifecycle
// -----------------------------------------------------------------------------

export async function adminListRefunds(query: Query = {}): Promise<Paginated<BackendRefund>> {
  return request('/admin/refunds', { query });
}

export async function adminCreateRefund(input: {
  orderId: number;
  source: 'cancellation' | 'customer_return' | 'correction' | 'overcollection' | 'failed_delivery';
  amountMinor: number;
  returnRequestId?: number;
}): Promise<{ refund: BackendRefund }> {
  return request('/admin/refunds', { method: 'POST', body: input });
}

export async function adminGetRefund(id: string | number): Promise<{ refund: BackendRefund }> {
  return request(`/admin/refunds/${id}`);
}

export async function adminApproveRefund(id: string | number): Promise<{ refund: BackendRefund }> {
  return request(`/admin/refunds/${id}/approve`, { method: 'POST' });
}

export async function adminExecuteRefund(
  id: string | number,
  executionMethod: 'provider' | 'manual_cash' | 'manual_bank',
): Promise<{ refund: BackendRefund }> {
  return request(`/admin/refunds/${id}/execute`, { method: 'POST', body: { executionMethod } });
}

export async function adminCancelRefund(id: string | number, reason?: string): Promise<{ refund: BackendRefund }> {
  return request(`/admin/refunds/${id}/cancel`, { method: 'POST', body: { reason } });
}

// -----------------------------------------------------------------------------
// Admin RMA console (§32–§43) — one call per lifecycle verb
// -----------------------------------------------------------------------------

export async function adminListReturns(query: Query = {}): Promise<Paginated<BackendReturnRequest>> {
  return request('/admin/returns', { query });
}

export async function adminGetReturn(id: string | number): Promise<{ return: BackendReturnRequest }> {
  return request(`/admin/returns/${id}`);
}

export async function adminAuthorizeReturn(
  id: string | number,
  input: { approved: boolean; rejectionReasonCode?: string; approvedQuantities?: Record<string, number> },
): Promise<{ return: BackendReturnRequest }> {
  return request(`/admin/returns/${id}/authorize`, { method: 'POST', body: input });
}

export async function adminRecordReceipt(
  id: string | number,
  quantities: Record<string, number>,
): Promise<{ return: BackendReturnRequest }> {
  return request(`/admin/returns/${id}/receipt`, { method: 'POST', body: { quantities } });
}

export async function adminRecordInspection(
  id: string | number,
  items: Array<{ returnItemId: string | number; condition: string; result: 'resellable' | 'repairable' | 'write_off'; notes?: string }>,
  overallNotes?: string,
): Promise<{ return: BackendReturnRequest }> {
  return request(`/admin/returns/${id}/inspection`, { method: 'POST', body: { items, overallNotes } });
}

export async function adminRecordDispositions(
  id: string | number,
  dispositions: Array<{ returnItemId: string | number; dispositionType: string; quantity: number; notes?: string }>,
): Promise<{ return: BackendReturnRequest }> {
  return request(`/admin/returns/${id}/dispositions`, { method: 'POST', body: { dispositions } });
}

export async function adminCompleteReturn(id: string | number): Promise<{ return: BackendReturnRequest }> {
  return request(`/admin/returns/${id}/complete`, { method: 'POST' });
}

export async function adminCancelReturn(id: string | number, reason?: string): Promise<{ return: BackendReturnRequest }> {
  return request(`/admin/returns/${id}/cancel`, { method: 'POST', body: { reason } });
}

/**
 * POST /admin/returns/{return}/restock — put dispositioned units back into a
 * warehouse through InventoryEngine (§31). The server answers with the restocked
 * quantity, its cost and the movement ids; the client never recomputes them.
 *
 * `restocked_qty` is a JSON number (`RestockReturnItems` accumulates a float) and
 * `restock_cost_minor` is always an integer — but note it is a *sum*, so uncosted
 * order lines contribute 0 rather than null. A zero therefore cannot be read as
 * "this stock was free"; callers must not present it as a valuation.
 */
export async function adminRestockReturn(
  id: string | number,
  input: { dispositionIds: Array<string | number>; warehouseId?: number },
): Promise<{
  restocked_qty: number;
  restock_cost_minor: number;
  movement_ids: Array<string | number>;
  return: BackendReturnRequest;
}> {
  return request(`/admin/returns/${id}/restock`, { method: 'POST', body: input });
}

// -----------------------------------------------------------------------------
// Admin delivery oversight (§18–§24) — read-only
// -----------------------------------------------------------------------------

export async function adminListDeliveryMethods(): Promise<{ methods: BackendDeliveryMethod[] }> {
  return request('/admin/delivery/methods');
}

export async function adminGetDeliveryMethod(id: string | number): Promise<{
  method: BackendDeliveryMethod & { zones: Array<Record<string, unknown>>; rates: Array<Record<string, unknown>> };
}> {
  return request(`/admin/delivery/methods/${id}`);
}

export async function adminListDeliveryQuotes(query: Query = {}): Promise<Paginated<BackendDeliveryQuote>> {
  return request('/admin/delivery/quotes', { query });
}

/** BUG-013 — settings-vs-legacy-source conflict report (read-only, never writes). */
export async function adminGetDeliveryConfigConflicts(): Promise<DeliveryConfigConflicts> {
  return request('/admin/delivery/config-conflicts');
}