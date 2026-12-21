import type { LocalizedString } from '../types';
import { request } from './client';

/**
 * Inventory / warehouse transport over `/api/v1` (Backend V4 §28).
 *
 * These are the raw HTTP adapters: every function speaks the server's frozen
 * resource contract (camelCase keys, string ids, ISO-8601 timestamps, decimals as
 * numbers). Confidential cost fields arrive as `null` when the actor lacks
 * `products.costPrice` (the server decides — never the browser), so `avgCost` /
 * `unitCost` are typed `number | null` and callers must not treat `null` as zero.
 *
 * Which calls actually use HTTP is decided by `inventoryTransport.ts`, not here,
 * so the IndexedDB demo path stays byte-for-byte intact. Availability is always
 * server-derived (§21); nothing in this module recomputes authoritative stock.
 */

// -----------------------------------------------------------------------------
// Shared envelopes
// -----------------------------------------------------------------------------

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Loose query passthrough; the server ignores unknown keys. */
export type Query = Record<string, string | number | boolean | undefined | null>;

// -----------------------------------------------------------------------------
// Warehouses (§10)
// -----------------------------------------------------------------------------

export interface BackendWarehouse {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  isActive: boolean;
  isDefault: boolean;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface WarehousePayload {
  code?: string;
  name?: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  isActive?: boolean;
  isDefault?: boolean;
  expectedVersion?: number;
}

export function listWarehouses(query: Query = {}): Promise<{ items: BackendWarehouse[] }> {
  return request<{ items: BackendWarehouse[] }>('/admin/warehouses', { query });
}

export function getWarehouse(id: string): Promise<BackendWarehouse> {
  return request<BackendWarehouse>(`/admin/warehouses/${encodeURIComponent(id)}`);
}

export function createWarehouse(payload: WarehousePayload): Promise<BackendWarehouse> {
  return request<BackendWarehouse>('/admin/warehouses', { method: 'POST', body: payload });
}

export function updateWarehouse(id: string, payload: WarehousePayload): Promise<BackendWarehouse> {
  return request<BackendWarehouse>(`/admin/warehouses/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

/** 204 on hard delete; `{ deactivated, reason }` when history forbids removal. */
export function deleteWarehouse(
  id: string,
): Promise<void | { deactivated: boolean; reason: string }> {
  return request<void | { deactivated: boolean; reason: string }>(
    `/admin/warehouses/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

// -----------------------------------------------------------------------------
// Balances + overview (§08 / §25)
// -----------------------------------------------------------------------------

export interface BackendInventoryBalance {
  id: string;
  sellableType: 'product' | 'variant';
  sellableId: string;
  productId: string;
  variantId: string | null;
  sku: string | null;
  productName: LocalizedString | null;
  warehouseId: string;
  warehouseName: string | null;
  /** §21 — a deactivated warehouse holds archived (non-sellable) stock. */
  warehouseIsActive?: boolean;
  onHand: number;
  reserved: number;
  incoming: number;
  available: number;
  reorderQty: number | null;
  minStockQty: number | null;
  maxStockQty: number | null;
  currency: string | null;
  avgCost: number | null;
  isLowStock: boolean;
  isOutOfStock: boolean;
  version: number;
  updatedAt: string | null;
}

export interface BackendInventoryPicture {
  sellableType: 'product' | 'variant';
  sellableId: string;
  sku: string | null;
  name: LocalizedString | null;
  unit: string | null;
  totals: { onHand: number; reserved: number; available: number; incoming: number; strandedOnHand?: number };
  inTransit: number;
  balances: BackendInventoryBalance[];
}

export function listInventory(query: Query = {}): Promise<Paginated<BackendInventoryBalance>> {
  return request<Paginated<BackendInventoryBalance>>('/admin/inventory', { query });
}

export function listLowStock(query: Query = {}): Promise<Paginated<BackendInventoryBalance>> {
  return request<Paginated<BackendInventoryBalance>>('/admin/inventory/low-stock', { query });
}

/** `identifier` accepts `variant:{id}`, `product:{id}` or a SKU. */
export function getInventoryPicture(identifier: string): Promise<BackendInventoryPicture> {
  return request<BackendInventoryPicture>(`/admin/inventory/${encodeURIComponent(identifier)}`);
}

// -----------------------------------------------------------------------------
// Movements (§09)
// -----------------------------------------------------------------------------

export type BackendMovementType =
  | 'opening'
  | 'goods_receipt'
  | 'stock_issue'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'transfer_dispatch'
  | 'transfer_receipt'
  | 'customer_return'
  | 'supplier_return'
  | 'reservation_created'
  | 'reservation_released'
  | 'reservation_consumed';

export interface BackendInventoryMovement {
  id: string;
  type: BackendMovementType;
  isPhysical: boolean;
  sellableType: 'product' | 'variant';
  sellableId: string;
  productId: string;
  variantId: string | null;
  sku: string | null;
  productName: LocalizedString | null;
  warehouseId: string | null;
  warehouseName: string | null;
  quantity: number;
  onHandBefore: number;
  onHandAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  referenceNumber: string | null;
  reason: string | null;
  note: string | null;
  unitCost: number | null;
  currency: string | null;
  actorId: string | null;
  actorName: string | null;
  createdAt: string | null;
}

export function listMovements(query: Query = {}): Promise<Paginated<BackendInventoryMovement>> {
  return request<Paginated<BackendInventoryMovement>>('/admin/inventory/movements', { query });
}

// -----------------------------------------------------------------------------
// Adjustments (§11)
// -----------------------------------------------------------------------------

export type BackendAdjustmentReason =
  | 'opening'
  | 'damaged'
  | 'lost'
  | 'correction'
  | 'restock'
  | 'count'
  | 'other';

export interface AdjustStockPayload {
  warehouseId: number | string;
  sellableType: 'product' | 'variant';
  sellableId: number | string;
  reason: BackendAdjustmentReason;
  quantity: number;
  note?: string | null;
  documentPath?: string | null;
  /** Minor units; only honoured when the actor may see cost. */
  unitCost?: number | null;
  currency?: string | null;
  idempotencyKey?: string | null;
}

export interface AdjustStockResult {
  movement: BackendInventoryMovement;
  replayed: boolean;
}

export function adjustStock(payload: AdjustStockPayload): Promise<AdjustStockResult> {
  return request<AdjustStockResult>('/admin/inventory/adjustments', { method: 'POST', body: payload });
}

// -----------------------------------------------------------------------------
// Reservations (§10)
// -----------------------------------------------------------------------------

export type BackendReservationStatus = 'active' | 'released' | 'consumed' | 'expired';

export interface BackendInventoryReservation {
  id: string;
  sellableType: 'product' | 'variant';
  sellableId: string;
  productId: string;
  variantId: string | null;
  sku: string | null;
  warehouseId: string;
  warehouseName: string | null;
  quantity: number;
  status: BackendReservationStatus;
  referenceType: string | null;
  referenceId: string | null;
  heldBy: string | null;
  expiresAt: string | null;
  releasedAt: string | null;
  consumedAt: string | null;
  expiredAt: string | null;
  version: number;
  createdAt: string | null;
}

export interface ReserveStockPayload {
  warehouseId: number | string;
  sellableType: 'product' | 'variant';
  sellableId: number | string;
  quantity: number;
  expiresInSeconds?: number;
  referenceType?: string;
  referenceId?: string | null;
  idempotencyKey?: string | null;
}

export interface SettleReservationPayload {
  action: 'release' | 'consume';
  expectedVersion?: number;
  idempotencyKey?: string | null;
}

export function listReservations(query: Query = {}): Promise<Paginated<BackendInventoryReservation>> {
  return request<Paginated<BackendInventoryReservation>>('/admin/inventory/reservations', { query });
}

export function createReservation(
  payload: ReserveStockPayload,
): Promise<{ reservation: BackendInventoryReservation; replayed?: boolean }> {
  return request('/admin/inventory/reservations', { method: 'POST', body: payload });
}

export function settleReservation(
  id: string,
  payload: SettleReservationPayload,
): Promise<{ reservation: BackendInventoryReservation; replayed?: boolean }> {
  return request(`/admin/inventory/reservations/${encodeURIComponent(id)}/settle`, {
    method: 'POST',
    body: payload,
  });
}

// -----------------------------------------------------------------------------
// Transfers (§12)
// -----------------------------------------------------------------------------

export type BackendTransferStatus =
  | 'draft'
  | 'approved'
  | 'dispatched'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface BackendTransferItem {
  id: string;
  sellableType: 'product' | 'variant';
  sellableId: string;
  productId: string;
  variantId: string | null;
  sku: string | null;
  productName: LocalizedString | null;
  requestedQty: number;
  dispatchedQty: number;
  receivedQty: number;
  inTransitQty: number;
}

export interface BackendInventoryTransfer {
  id: string;
  referenceNumber: string;
  status: BackendTransferStatus;
  fromWarehouseId: string;
  fromWarehouseName: string | null;
  toWarehouseId: string;
  toWarehouseName: string | null;
  notes: string | null;
  cancellationReason: string | null;
  inTransit: number;
  items: BackendTransferItem[];
  approvedAt: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreateTransferPayload {
  fromWarehouseId: number | string;
  toWarehouseId: number | string;
  notes?: string | null;
  lines: { sellableType: 'product' | 'variant'; sellableId: number | string; requestedQty: number }[];
}

export function listTransfers(query: Query = {}): Promise<Paginated<BackendInventoryTransfer>> {
  return request<Paginated<BackendInventoryTransfer>>('/admin/inventory/transfers', { query });
}

export function getTransfer(id: string): Promise<BackendInventoryTransfer> {
  return request<BackendInventoryTransfer>(`/admin/inventory/transfers/${encodeURIComponent(id)}`);
}

export function createTransfer(payload: CreateTransferPayload): Promise<BackendInventoryTransfer> {
  return request<BackendInventoryTransfer>('/admin/inventory/transfers', { method: 'POST', body: payload });
}

export function approveTransfer(id: string, expectedVersion?: number): Promise<BackendInventoryTransfer> {
  return request(`/admin/inventory/transfers/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: { expectedVersion },
  });
}

export function dispatchTransfer(
  id: string,
  payload: { lines?: Record<string, number>; expectedVersion?: number } = {},
): Promise<BackendInventoryTransfer> {
  return request(`/admin/inventory/transfers/${encodeURIComponent(id)}/dispatch`, {
    method: 'POST',
    body: payload,
  });
}

export function receiveTransfer(
  id: string,
  payload: { lines: Record<string, number>; idempotencyKey?: string | null; expectedVersion?: number },
): Promise<BackendInventoryTransfer> {
  return request(`/admin/inventory/transfers/${encodeURIComponent(id)}/receive`, {
    method: 'POST',
    body: payload,
  });
}

export function cancelTransfer(
  id: string,
  payload: { reason?: string | null; expectedVersion?: number } = {},
): Promise<BackendInventoryTransfer> {
  return request(`/admin/inventory/transfers/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: payload,
  });
}

// -----------------------------------------------------------------------------
// Counts (§13)
// -----------------------------------------------------------------------------

export type BackendCountStatus = 'draft' | 'in_progress' | 'pending_approval' | 'completed' | 'cancelled';

export interface BackendCountItem {
  id: string;
  sellableType: 'product' | 'variant';
  sellableId: string;
  productId: string;
  variantId: string | null;
  sku: string | null;
  productName: LocalizedString | null;
  expectedQty: number;
  countedQty: number;
  differenceQty: number;
  hasDiscrepancy: boolean;
  note: string | null;
}

export interface BackendInventoryCount {
  id: string;
  referenceNumber: string;
  scope: 'full' | 'selected';
  status: BackendCountStatus;
  name: string | null;
  notes: string | null;
  warehouseId: string;
  warehouseName: string | null;
  items: BackendCountItem[];
  startedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreateCountPayload {
  warehouseId: number | string;
  scope?: 'full' | 'selected';
  name?: string | null;
  notes?: string | null;
  lines?: { sellableType: 'product' | 'variant'; sellableId: number | string }[];
}

export interface RecordCountLinesPayload {
  lines: {
    sellableType: 'product' | 'variant';
    sellableId: number | string;
    countedQty: number;
    note?: string | null;
  }[];
}

export function listCounts(query: Query = {}): Promise<Paginated<BackendInventoryCount>> {
  return request<Paginated<BackendInventoryCount>>('/admin/inventory/counts', { query });
}

export function getCount(id: string): Promise<BackendInventoryCount> {
  return request<BackendInventoryCount>(`/admin/inventory/counts/${encodeURIComponent(id)}`);
}

export function createCount(payload: CreateCountPayload): Promise<BackendInventoryCount> {
  return request<BackendInventoryCount>('/admin/inventory/counts', { method: 'POST', body: payload });
}

export function recordCountLines(id: string, payload: RecordCountLinesPayload): Promise<BackendInventoryCount> {
  return request(`/admin/inventory/counts/${encodeURIComponent(id)}/lines`, { method: 'POST', body: payload });
}

export function submitCount(id: string, expectedVersion?: number): Promise<BackendInventoryCount> {
  return request(`/admin/inventory/counts/${encodeURIComponent(id)}/submit`, {
    method: 'POST',
    body: { expectedVersion },
  });
}

export function approveCount(id: string, expectedVersion?: number): Promise<BackendInventoryCount> {
  return request(`/admin/inventory/counts/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: { expectedVersion },
  });
}

export function cancelCount(id: string, reason?: string | null): Promise<BackendInventoryCount> {
  return request(`/admin/inventory/counts/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason } });
}

// -----------------------------------------------------------------------------
// Replenishment / planning (§26)
// -----------------------------------------------------------------------------

export interface BackendReplenishmentRow {
  productId: string;
  name: string;
  sku: string;
  purchases: { id: string; supplierName: string }[];
  available: number;
  incoming: number;
  sold: number;
  leadDays: number | null;
  minOrderQty: number | null;
  threshold: number;
  suggested: number;
  outOfStock: boolean;
  insufficientHistory: boolean;
  assumptions: { lookbackDays: number; coverDays: number; safetyUnits: number };
}

export interface BackendPlanning {
  items: BackendReplenishmentRow[];
  assumptions: { lookbackDays: number; coverDays: number; safetyUnits: number };
}

export type PlanningQuery = {
  warehouseId?: number | string;
  lookbackDays?: number;
  coverDays?: number;
  safetyUnits?: number;
  outOfStockOnly?: boolean;
};

export function getPlanning(query: PlanningQuery = {}): Promise<BackendPlanning> {
  return request<BackendPlanning>('/admin/inventory/planning', { query });
}
