import type { LocalizedString } from '../types';
import { request } from './client';

/**
 * Inventory transport over `/api/v1` (Phase 02 simplification).
 *
 * Raw HTTP adapters for the single logical stock balance: the per-sellable
 * picture, authorized adjustments and the append-only movement ledger. The
 * warehouse console, transfers, counts, imports, manual reservations and the
 * planning screen were retired together with warehouse management — nothing
 * here recomputes authoritative stock; availability is always server-derived.
 *
 * Confidential cost fields arrive as `null` when the actor lacks
 * `products.costPrice` (the server decides — never the browser), so `unitCost`
 * is typed `number | null` and callers must not treat `null` as zero.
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
// Per-sellable picture (§08)
// -----------------------------------------------------------------------------

export interface BackendInventoryPicture {
  sellableType: 'product' | 'variant';
  sellableId: string;
  sku: string | null;
  name: LocalizedString | null;
  unit: string | null;
  /** Optimistic-lock version of the underlying balance; null when no stock exists yet. */
  version: number | null;
  totals: { onHand: number; reserved: number; available: number };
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
  | 'customer_return'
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