import type { AdminProduct, InventoryChange, LocalizedString, OperationResult, StockMovement, StockMovementReason } from '../types';
import { ApiError } from '../types';
import { adminFetchProduct } from './catalog';
import * as http from './inventory';

/**
 * HTTP transport for the inventory / warehouse slice (V4 §28).
 *
 * Every call goes to the LUMEX backend over `/api/v1` with **no fallback**: a
 * failing backend call is surfaced unchanged. The browser never recomputes
 * authoritative balances — availability and cost come from the server, and
 * confidential cost arrives already `null` when the actor is not entitled to it
 * (§24).
 */

/** Cached default warehouse id — legacy single-stock writes need a target. */
let defaultWarehouseId: string | null = null;
async function resolveDefaultWarehouse(): Promise<string> {
  if (defaultWarehouseId) return defaultWarehouseId;
  const { items } = await http.listWarehouses({ pageSize: 100 });
  // Only an ACTIVE warehouse can hold sellable stock (§21): the backend refuses
  // adjustments into a deactivated warehouse, so targeting one would only
  // produce a rejected write instead of a restock.
  const fallback = items.find((w) => w.isDefault && w.isActive) ?? items.find((w) => w.isActive);
  if (!fallback) {
    throw new ApiError(409, 'WAREHOUSE_NOT_FOUND', 'Create an active warehouse before adjusting stock.');
  }
  defaultWarehouseId = fallback.id;
  return defaultWarehouseId;
}

const ADJUST_REASON: Record<Extract<InventoryChange, { kind: 'adjust' }>['reason'], http.BackendAdjustmentReason> = {
  restock: 'restock',
  damage: 'damaged',
  correction: 'correction',
  deduction: 'other',
};

/** Legacy planning row shape (a bare array) consumed by the planning screen. */
type PlanningRow = {
  productId: string;
  name: LocalizedString;
  sku: string;
  purchases: { id: string; supplierName: string }[];
  available: number;
  incoming: number;
  sold: number;
  leadDays: number;
  threshold: number;
  suggested: number;
  insufficientHistory: boolean;
  assumptions: { lookbackDays: number; coverDays: number; safetyUnits: number };
};

function planningRowToLegacy(row: http.BackendReplenishmentRow): PlanningRow {
  const name: LocalizedString = { hy: row.name, ru: row.name };
  return {
    productId: row.productId,
    name,
    sku: row.sku,
    purchases: row.purchases,
    available: row.available,
    incoming: row.incoming,
    sold: row.sold,
    leadDays: row.leadDays ?? 0,
    threshold: row.threshold,
    suggested: row.suggested,
    insufficientHistory: row.insufficientHistory,
    assumptions: row.assumptions,
  };
}

function movementReason(m: http.BackendInventoryMovement): StockMovementReason {
  switch (m.reason) {
    case 'restock':
      return 'restock';
    case 'damaged':
    case 'lost':
      return 'damage';
    default:
      break;
  }
  switch (m.type) {
    case 'goods_receipt':
      return 'restock';
    case 'customer_return':
      return 'return_restore';
    case 'stock_issue':
      return 'order';
    default:
      return 'correction';
  }
}

function mapMovement(m: http.BackendInventoryMovement): StockMovement {
  return {
    id: m.id,
    productId: m.productId,
    sku: m.sku ?? '',
    productName: m.productName ?? { hy: '', ru: '' },
    delta: m.isPhysical ? m.onHandAfter - m.onHandBefore : 0,
    previousStock: m.onHandBefore,
    nextStock: m.onHandAfter,
    reason: movementReason(m),
    refOrderId: m.referenceType === 'order' ? m.referenceId ?? undefined : undefined,
    refPurchaseId: m.referenceType === 'purchase_order' ? m.referenceId ?? undefined : undefined,
    refReturnId: m.referenceType === 'return' ? m.referenceId ?? undefined : undefined,
    actorId: m.actorId ?? undefined,
    actorName: m.actorName ?? undefined,
    note: m.note ?? undefined,
    variantId: m.variantId ?? undefined,
    createdAt: m.createdAt ?? '',
  };
}

export const inventoryTransport = {

  // ---- Warehouses (§10) — backend-only ----
  listWarehouses(query: http.Query = {}): Promise<{ items: http.BackendWarehouse[] }> {
    return http.listWarehouses(query);
  },

  getWarehouse(id: string): Promise<http.BackendWarehouse> {
    return http.getWarehouse(id);
  },

  createWarehouse(payload: http.WarehousePayload): Promise<http.BackendWarehouse> {
    return http.createWarehouse(payload);
  },

  updateWarehouse(id: string, payload: http.WarehousePayload): Promise<http.BackendWarehouse> {
    return http.updateWarehouse(id, payload);
  },

  deleteWarehouse(id: string): Promise<void | { deactivated: boolean; reason: string }> {
    return http.deleteWarehouse(id);
  },

  // ---- Balances + overview (§08 / §25) — backend-only ----
  listBalances(query: http.Query = {}): Promise<http.Paginated<http.BackendInventoryBalance>> {
    return http.listInventory(query);
  },

  listLowStock(query: http.Query = {}): Promise<http.Paginated<http.BackendInventoryBalance>> {
    return http.listLowStock(query);
  },

  getPicture(identifier: string): Promise<http.BackendInventoryPicture> {
    return http.getInventoryPicture(identifier);
  },

  // ---- Movements (§09) — backend-only ----
  listMovements(query: http.Query = {}): Promise<http.Paginated<http.BackendInventoryMovement>> {
    return http.listMovements(query);
  },

  // Legacy ledger shape (bare array) sourced from the server movement ledger.
  async serverMovements(productId?: string): Promise<StockMovement[]> {
    const page = await http.listMovements(productId ? { productId, pageSize: 100 } : { pageSize: 100 });
    return page.items.map(mapMovement);
  },

  // ---- Adjustments (§11) ----
  adjustStock(payload: http.AdjustStockPayload): Promise<http.AdjustStockResult> {
    return http.adjustStock(payload);
  },

  // ---- Reservations (§10) — backend-only ----
  listReservations(query: http.Query = {}): Promise<http.Paginated<http.BackendInventoryReservation>> {
    return http.listReservations(query);
  },

  createReservation(payload: http.ReserveStockPayload): Promise<{ reservation: http.BackendInventoryReservation; replayed?: boolean }> {
    return http.createReservation(payload);
  },

  settleReservation(id: string, payload: http.SettleReservationPayload): Promise<{ reservation: http.BackendInventoryReservation; replayed?: boolean }> {
    return http.settleReservation(id, payload);
  },

  // ---- Transfers (§12) — backend-only ----
  listTransfers(query: http.Query = {}): Promise<http.Paginated<http.BackendInventoryTransfer>> {
    return http.listTransfers(query);
  },

  getTransfer(id: string): Promise<http.BackendInventoryTransfer> {
    return http.getTransfer(id);
  },

  createTransfer(payload: http.CreateTransferPayload): Promise<http.BackendInventoryTransfer> {
    return http.createTransfer(payload);
  },

  approveTransfer(id: string, expectedVersion?: number): Promise<http.BackendInventoryTransfer> {
    return http.approveTransfer(id, expectedVersion);
  },

  dispatchTransfer(id: string, payload: { lines?: Record<string, number>; expectedVersion?: number } = {}): Promise<http.BackendInventoryTransfer> {
    return http.dispatchTransfer(id, payload);
  },

  receiveTransfer(id: string, payload: { lines: Record<string, number>; idempotencyKey?: string | null; expectedVersion?: number }): Promise<http.BackendInventoryTransfer> {
    return http.receiveTransfer(id, payload);
  },

  cancelTransfer(id: string, payload: { reason?: string | null; expectedVersion?: number } = {}): Promise<http.BackendInventoryTransfer> {
    return http.cancelTransfer(id, payload);
  },

  // ---- Counts (§13) — backend-only ----
  listCounts(query: http.Query = {}): Promise<http.Paginated<http.BackendInventoryCount>> {
    return http.listCounts(query);
  },

  getCount(id: string): Promise<http.BackendInventoryCount> {
    return http.getCount(id);
  },

  createCount(payload: http.CreateCountPayload): Promise<http.BackendInventoryCount> {
    return http.createCount(payload);
  },

  recordCountLines(id: string, payload: http.RecordCountLinesPayload): Promise<http.BackendInventoryCount> {
    return http.recordCountLines(id, payload);
  },

  submitCount(id: string, expectedVersion?: number): Promise<http.BackendInventoryCount> {
    return http.submitCount(id, expectedVersion);
  },

  approveCount(id: string, expectedVersion?: number): Promise<http.BackendInventoryCount> {
    return http.approveCount(id, expectedVersion);
  },

  cancelCount(id: string, reason?: string | null): Promise<http.BackendInventoryCount> {
    return http.cancelCount(id, reason);
  },

  // ---- Replenishment / planning (§26) ----
  replenishment(query: http.PlanningQuery = {}): Promise<http.BackendPlanning> {
    return http.getPlanning(query);
  },

  // Legacy demo-shaped planning list (bare array), backed by /inventory/planning.
  adminGetInventoryPlanning(
    assumptions: { lookbackDays: number; coverDays: number; safetyUnits: number } = { lookbackDays: 30, coverDays: 14, safetyUnits: 0 },
  ): Promise<PlanningRow[]> {
    return http.getPlanning({ ...assumptions }).then((payload) => payload.items.map(planningRowToLegacy));
  },

  // Legacy single-stock write, mapped onto the warehouse adjustment endpoint.
  // V4 screens call `adjustStock` directly; this keeps older callers working in
  // backend mode without ever fabricating a balance.
  async adminCommitInventory(
    input: { operationId: string; expectedVersion?: number; productId: string; change: InventoryChange },
  ): Promise<OperationResult<AdminProduct>> {
    if (input.change.kind !== 'adjust') {
      throw new ApiError(501, 'NOT_IMPLEMENTED', 'Threshold/supplier edits live on the product endpoint against the backend.');
    }
    const warehouseId = await resolveDefaultWarehouse();
    const sellable = input.change.variantId
      ? { sellableType: 'variant' as const, sellableId: input.change.variantId }
      : { sellableType: 'product' as const, sellableId: input.productId };
    const result = await http.adjustStock({
      warehouseId,
      ...sellable,
      reason: ADJUST_REASON[input.change.reason],
      quantity: input.change.delta,
      note: input.change.note,
      idempotencyKey: input.operationId || null,
    });
    // Re-read the authoritative product after the InventoryEngine commit so the
    // caller gets a real product projection (id/version/availability) instead of
    // an invented stock number or undefined.
    const product = await adminFetchProduct(input.productId);
    return { value: product, replayed: result.replayed, productIds: [input.productId] };
  },
};
