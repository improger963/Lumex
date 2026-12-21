import type { LocalizedString } from '../types';
import type { Paginated, Query } from './inventory';
import { request, requestAllPages } from './client';

/**
 * Procurement transport over `/api/v1` (Backend V4 §28).
 *
 * Raw HTTP adapters for suppliers, supplier→product links, the purchase-order
 * lifecycle, goods receipts and supplier returns. Responses are the server's
 * camelCase resources. Monetary totals and unit costs are confidential
 * commercial figures (§24): they arrive as `null` unless the actor holds
 * `products.costPrice`, so the browser never has to (and must not) hide them.
 *
 * Note the supplier upsert contract uses snake_case body keys
 * (`legal_name`, `tax_id`, `is_active`, …) — that mirrors `UpsertSupplierRequest`
 * on the server exactly; do not "fix" it to camelCase.
 */

export type { Paginated, Query };

// -----------------------------------------------------------------------------
// Suppliers (§14)
// -----------------------------------------------------------------------------

export interface BackendSupplierContact {
  id: string;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  isPrimary: boolean;
  note: string | null;
}

export interface BackendSupplier {
  id: string;
  code: string | null;
  name: string;
  legalName: string | null;
  taxId: string | null;
  registrationInfo: string | null;
  countryCode: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  paymentTerms: string | null;
  defaultCurrency: string | null;
  leadTimeDaysMin: number | null;
  leadTimeDaysMax: number | null;
  active: boolean;
  notes: string | null;
  contactPerson: string;
  contacts: BackendSupplierContact[];
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

/** Body keys are snake_case to match `UpsertSupplierRequest` on the server. */
export interface SupplierUpsertPayload {
  name?: string;
  code?: string | null;
  legal_name?: string | null;
  tax_id?: string | null;
  registration_info?: string | null;
  country_code?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  payment_terms?: string | null;
  default_currency?: string | null;
  lead_time_days_min?: number | null;
  lead_time_days_max?: number | null;
  is_active?: boolean;
  notes?: string | null;
  contacts?: {
    name: string;
    role?: string | null;
    phone?: string | null;
    email?: string | null;
    isPrimary?: boolean;
    note?: string | null;
  }[];
}

export function listSuppliers(query: Query = {}): Promise<Paginated<BackendSupplier>> {
  return requestAllPages<BackendSupplier>('/admin/suppliers', query);
}

export function getSupplier(id: string): Promise<BackendSupplier> {
  return request<BackendSupplier>(`/admin/suppliers/${encodeURIComponent(id)}`);
}

export function createSupplier(payload: SupplierUpsertPayload): Promise<BackendSupplier> {
  return request<BackendSupplier>('/admin/suppliers', { method: 'POST', body: payload });
}

export function updateSupplier(id: string, payload: SupplierUpsertPayload): Promise<BackendSupplier> {
  return request<BackendSupplier>(`/admin/suppliers/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

/** 204 on delete; guarded server-side (`SUPPLIER_HAS_HISTORY` → 422). */
export function deleteSupplier(id: string): Promise<void> {
  return request<void>(`/admin/suppliers/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// -----------------------------------------------------------------------------
// Supplier → product links (§15)
// -----------------------------------------------------------------------------

export interface BackendSupplierProduct {
  id: string;
  supplierId: string;
  supplierName: string | null;
  sellableType: 'product' | 'variant';
  sellableId: string;
  productId: string;
  variantId: string | null;
  sku: string | null;
  supplierSku: string | null;
  supplierModel: string | null;
  currency: string | null;
  purchasePrice: number | null;
  lastPurchasePrice: number | null;
  minOrderQty: number;
  packageQty: number;
  leadTimeDays: number | null;
  isActive: boolean;
  isPreferred: boolean;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SupplierProductPayload {
  supplierId?: number | string;
  sellableType?: 'product' | 'variant';
  sellableId?: number | string;
  supplierSku?: string | null;
  supplierModel?: string | null;
  purchasePrice?: number | null;
  currency?: string | null;
  minOrderQty?: number | null;
  packageQty?: number | null;
  leadTimeDays?: number | null;
  isActive?: boolean;
  isPreferred?: boolean;
}

export function listSupplierProducts(query: Query = {}): Promise<Paginated<BackendSupplierProduct>> {
  return request<Paginated<BackendSupplierProduct>>('/admin/supplier-products', { query });
}

export function createSupplierProduct(payload: SupplierProductPayload): Promise<BackendSupplierProduct> {
  return request<BackendSupplierProduct>('/admin/supplier-products', { method: 'POST', body: payload });
}

export function updateSupplierProduct(
  id: string,
  payload: SupplierProductPayload,
): Promise<BackendSupplierProduct> {
  return request<BackendSupplierProduct>(`/admin/supplier-products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function deleteSupplierProduct(id: string): Promise<void | { deactivated: boolean; reason: string }> {
  return request(`/admin/supplier-products/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// -----------------------------------------------------------------------------
// Purchase orders (§16)
// -----------------------------------------------------------------------------

export type BackendPurchaseOrderStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'ordered'
  | 'partially_received'
  | 'received'
  | 'cancelled'
  | 'closed';

export interface BackendPurchaseOrderLine {
  id: string;
  productId: string;
  variantId: string | null;
  sellableType: 'product' | 'variant';
  sellableId: string;
  sku: string | null;
  name: LocalizedString | null;
  quantity: number;
  received: number;
  outstanding: number;
  unitCost: number | null;
  taxRate: number;
}

export interface BackendPurchaseOrder {
  id: string;
  poNumber: string;
  status: BackendPurchaseOrderStatus;
  supplierId: string;
  supplierName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  currency: string;
  exchangeRate: number;
  orderDate: string | null;
  expectedDate: string | null;
  notes: string | null;
  cancellationReason: string | null;
  subtotal: number | null;
  discount: number | null;
  tax: number | null;
  shipping: number | null;
  total: number | null;
  lines: BackendPurchaseOrderLine[];
  actorId: string | null;
  approvedAt: string | null;
  orderedAt: string | null;
  receivedAt: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreatePurchaseOrderPayload {
  supplierId: number | string;
  warehouseId: number | string;
  currency?: string | null;
  orderDate?: string | null;
  expectedDate?: string | null;
  notes?: string | null;
  discountMinor?: number;
  taxMinor?: number;
  shippingMinor?: number;
  lines: {
    sellableType: 'product' | 'variant';
    sellableId: number | string;
    qty: number;
    unitPrice?: number | null;
    discountMinor?: number;
    taxRate?: number | null;
    supplierProductId?: number | null;
  }[];
}

export type UpdatePurchaseOrderPayload = Partial<Omit<CreatePurchaseOrderPayload, 'supplierId' | 'warehouseId'>>;

export function listPurchaseOrders(query: Query = {}): Promise<Paginated<BackendPurchaseOrder>> {
  return requestAllPages<BackendPurchaseOrder>('/admin/purchase-orders', query);
}

export function getPurchaseOrder(id: string): Promise<BackendPurchaseOrder> {
  return request<BackendPurchaseOrder>(`/admin/purchase-orders/${encodeURIComponent(id)}`);
}

export function createPurchaseOrder(payload: CreatePurchaseOrderPayload): Promise<BackendPurchaseOrder> {
  return request<BackendPurchaseOrder>('/admin/purchase-orders', { method: 'POST', body: payload });
}

export function updatePurchaseOrder(
  id: string,
  payload: UpdatePurchaseOrderPayload & { expectedVersion?: number },
): Promise<BackendPurchaseOrder> {
  return request<BackendPurchaseOrder>(`/admin/purchase-orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function submitPurchaseOrder(id: string, expectedVersion?: number): Promise<BackendPurchaseOrder> {
  return request(`/admin/purchase-orders/${encodeURIComponent(id)}/submit`, { method: 'POST', body: { expectedVersion } });
}

export function approvePurchaseOrder(
  id: string,
  payload: { exchangeRate?: string | null; expectedVersion?: number } = {},
): Promise<BackendPurchaseOrder> {
  return request(`/admin/purchase-orders/${encodeURIComponent(id)}/approve`, { method: 'POST', body: payload });
}

export function orderPurchaseOrder(
  id: string,
  payload: { expectedDate?: string | null; expectedVersion?: number } = {},
): Promise<BackendPurchaseOrder> {
  return request(`/admin/purchase-orders/${encodeURIComponent(id)}/order`, { method: 'POST', body: payload });
}

export function cancelPurchaseOrder(
  id: string,
  payload: { reason?: string | null; expectedVersion?: number } = {},
): Promise<BackendPurchaseOrder> {
  return request(`/admin/purchase-orders/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: payload });
}

export function closePurchaseOrder(id: string, expectedVersion?: number): Promise<BackendPurchaseOrder> {
  return request(`/admin/purchase-orders/${encodeURIComponent(id)}/close`, { method: 'POST', body: { expectedVersion } });
}

// -----------------------------------------------------------------------------
// Goods receipts (§17)
// -----------------------------------------------------------------------------

export type BackendReceiptStatus = 'posted' | 'cancelled';

export interface BackendGoodsReceiptItem {
  id: string;
  purchaseOrderItemId: string;
  sellableType: 'product' | 'variant';
  sellableId: string;
  /** the product the purchase-order line belongs to (variant lines included) */
  productId?: string | null;
  sku: string | null;
  qtyReceived: number;
  qtyAccepted: number;
  qtyRejected: number;
  rejectionReason: string | null;
  unitCost: number | null;
}

export interface BackendGoodsReceipt {
  id: string;
  receiptNumber: string;
  status: BackendReceiptStatus;
  purchaseOrderId: string;
  warehouseId: string;
  warehouseName: string | null;
  supplierDeliveryRef: string | null;
  notes: string | null;
  items: BackendGoodsReceiptItem[];
  receivedBy: string | null;
  receiverName: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  createdAt: string | null;
}

export interface PostReceiptPayload {
  lines: {
    poItemId: number | string;
    qtyReceived: number;
    qtyAccepted?: number | null;
    rejectionReason?: string | null;
  }[];
  supplierDeliveryRef?: string | null;
  notes?: string | null;
  receivedAt?: string | null;
  idempotencyKey?: string | null;
  expectedVersion?: number;
}

export function postReceipt(
  purchaseOrderId: string,
  payload: PostReceiptPayload,
): Promise<BackendGoodsReceipt & { replayed: boolean }> {
  return request(`/admin/purchase-orders/${encodeURIComponent(purchaseOrderId)}/receipts`, {
    method: 'POST',
    body: payload,
  });
}

export function listPurchaseOrderReceipts(
  purchaseOrderId: string,
  query: Query = {},
): Promise<{ items: BackendGoodsReceipt[] }> {
  return request(`/admin/purchase-orders/${encodeURIComponent(purchaseOrderId)}/receipts`, { query });
}

export function listGoodsReceipts(query: Query = {}): Promise<Paginated<BackendGoodsReceipt>> {
  return request<Paginated<BackendGoodsReceipt>>('/admin/goods-receipts', { query });
}

export function getGoodsReceipt(id: string): Promise<BackendGoodsReceipt> {
  return request<BackendGoodsReceipt>(`/admin/goods-receipts/${encodeURIComponent(id)}`);
}

export function cancelGoodsReceipt(id: string, reason?: string | null): Promise<BackendGoodsReceipt> {
  return request(`/admin/goods-receipts/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason } });
}

// -----------------------------------------------------------------------------
// Supplier returns (§18)
// -----------------------------------------------------------------------------

export type BackendSupplierReturnStatus = 'issued' | 'cancelled';

export interface BackendSupplierReturnItem {
  id: string;
  goodsReceiptItemId: string | null;
  sellableType: 'product' | 'variant';
  sellableId: string;
  sku: string | null;
  quantity: number;
  reason: string | null;
}

export interface BackendSupplierReturn {
  id: string;
  returnNumber: string;
  status: BackendSupplierReturnStatus;
  supplierId: string;
  supplierName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  goodsReceiptId: string | null;
  reason: string | null;
  notes: string | null;
  items: BackendSupplierReturnItem[];
  issuedBy: string | null;
  issuerName: string | null;
  issuedAt: string | null;
  createdAt: string | null;
}

export interface IssueSupplierReturnPayload {
  supplierId: number | string;
  warehouseId: number | string;
  goodsReceiptId?: number | string | null;
  reason?: string | null;
  notes?: string | null;
  idempotencyKey?: string | null;
  lines: { goodsReceiptItemId: number | string; qty: number; reason?: string | null }[];
}

export function listSupplierReturns(query: Query = {}): Promise<Paginated<BackendSupplierReturn>> {
  return request<Paginated<BackendSupplierReturn>>('/admin/supplier-returns', { query });
}

export function getSupplierReturn(id: string): Promise<BackendSupplierReturn> {
  return request<BackendSupplierReturn>(`/admin/supplier-returns/${encodeURIComponent(id)}`);
}

export function createSupplierReturn(payload: IssueSupplierReturnPayload): Promise<BackendSupplierReturn> {
  return request<BackendSupplierReturn>('/admin/supplier-returns', { method: 'POST', body: payload });
}

export function cancelSupplierReturn(id: string, reason?: string | null): Promise<BackendSupplierReturn> {
  return request(`/admin/supplier-returns/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason } });
}
