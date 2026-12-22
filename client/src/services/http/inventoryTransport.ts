import type { AdminProduct, InventoryChange, OperationResult, StockMovement, StockMovementReason } from '../types';
import { adminFetchProduct } from './catalog';
import * as http from './inventory';

/**
 * HTTP transport for the simplified stock slice (Phase 02).
 *
 * Every call goes to the LUMEX backend over `/api/v1` with **no fallback**: a
 * failing backend call is surfaced unchanged. The browser never recomputes
 * authoritative balances — availability and cost come from the server, and
 * confidential cost arrives already `null` when the actor is not entitled to it.
 *
 * Warehouse management, transfers, counts, imports, manual reservations and
 * replenishment planning were retired with the warehouse architecture; the
 * single logical balance is the only stock surface left.
 */

const ADJUST_REASON: Record<InventoryChange['reason'], http.BackendAdjustmentReason> = {
  restock: 'restock',
  damage: 'damaged',
  correction: 'correction',
  deduction: 'other',
};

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
    refReturnId: m.referenceType === 'return' ? m.referenceId ?? undefined : undefined,
    actorId: m.actorId ?? undefined,
    actorName: m.actorName ?? undefined,
    note: m.note ?? undefined,
    variantId: m.variantId ?? undefined,
    createdAt: m.createdAt ?? '',
  };
}

export const inventoryTransport = {

  // ---- Per-sellable picture (§08) — backend-only ----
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

  // Legacy single-stock write, mapped onto the adjustment endpoint against the
  // single logical balance. V4 screens call `adjustStock` directly; this keeps
  // older callers working without ever fabricating a balance.
  async adminCommitInventory(
    input: { operationId: string; expectedVersion?: number; productId: string; change: InventoryChange },
  ): Promise<OperationResult<AdminProduct>> {
    const sellable = input.change.variantId
      ? { sellableType: 'variant' as const, sellableId: input.change.variantId }
      : { sellableType: 'product' as const, sellableId: input.productId };
    const result = await http.adjustStock({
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