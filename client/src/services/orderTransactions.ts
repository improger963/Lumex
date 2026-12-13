/**
 * Shared order-transaction helpers.
 *
 * Every cancellation, return and restock path — storefront customer, admin
 * single-order, admin bulk — routes stock restoration through the same journal
 * read/write so that a unit is only credited once across all paths. Payment
 * status is never rewritten implicitly; refunds are recorded exclusively
 * through the returns/adjustments workflow.
 */
import type { IDBPTransaction } from 'idb';
import { buildStockMovementEntry, nextVersion } from './mockApiCore';
import type { LumexDB } from './db';
import {
  ApiError,
  type Order,
  type OrderStatus,
  type Product,
  type ReturnRecord,
  type StockMovementReason,
  type User,
} from './types';

export function stockLineKey(productId: string, variantId?: string): string {
  return `${productId}::${variantId ?? ''}`;
}

type RestoreTx = IDBPTransaction<LumexDB, ('orders' | 'products' | 'stockMovements' | 'returns')[], 'readwrite'>;

/**
 * Units that actually left stock for this order, minus what has already been
 * credited back through a prior cancel/return/reception. The stock journal is
 * the source of truth, so a backordered line that never deducted is never
 * credited, and a previously-restored partial never double-credits.
 */
export async function readOutstandingRestock(
  tx: RestoreTx,
  order: Order,
): Promise<Map<string, number>> {
  const [allMovements, allReturns] = await Promise.all([
    tx.objectStore('stockMovements').getAll(),
    tx.objectStore('returns').getAll(),
  ]);
  const scoped = allMovements.filter((movement) => movement.refOrderId === order.id);
  const deducted = new Map<string, number>();
  const alreadyRestored = new Map<string, number>();
  for (const movement of scoped) {
    const key = stockLineKey(movement.productId, movement.variantId);
    if (movement.reason === 'order') {
      deducted.set(key, (deducted.get(key) ?? 0) + Math.abs(movement.delta));
    } else if (
      movement.reason === 'cancel_restore' ||
      movement.reason === 'return_restore'
    ) {
      alreadyRestored.set(key, (alreadyRestored.get(key) ?? 0) + Math.abs(movement.delta));
    }
  }
  // Reserve units that are already committed to an approved/received return
  // record so a subsequent cancellation cannot double-credit the same line.
  const pendingReturnUnits = new Map<string, number>();
  const returns = allReturns as ReturnRecord[];
  for (const ret of returns) {
    if (ret.orderId !== order.id) continue;
    if (ret.status !== 'approved' && ret.status !== 'received') continue;
    for (const line of ret.lines) {
      const src = order.items[line.lineIndex];
      if (!src) continue;
      if (!line.restock) continue;
      const key = stockLineKey(src.productId, src.variantId);
      pendingReturnUnits.set(key, (pendingReturnUnits.get(key) ?? 0) + line.quantity);
    }
  }
  const outstanding = new Map<string, number>();
  for (const item of order.items) {
    const key = stockLineKey(item.productId, item.variantId);
    const net = (deducted.get(key) ?? 0)
      - (alreadyRestored.get(key) ?? 0)
      - (pendingReturnUnits.get(key) ?? 0);
    outstanding.set(key, Math.max(0, Math.min(net, item.qty)));
  }
  return outstanding;
}

export type RestockOutcome = {
  products: Map<string, { prev: Product; next: Product }>;
};

/**
 * Applies the outstanding restoration to product/variant stock inside the
 * caller's transaction. Never mutates `paymentStatus` and never fabricates
 * stock for backordered units that did not actually leave the warehouse.
 */
export async function applyOutstandingRestock(
  tx: RestoreTx,
  order: Order,
  actor: Pick<User, 'id' | 'name'>,
  reason: Extract<StockMovementReason, 'cancel_restore' | 'return_restore'>,
  nowIso: string,
  note?: string,
): Promise<RestockOutcome> {
  const outstanding = await readOutstandingRestock(tx, order);
  const products = new Map<string, { prev: Product; next: Product }>();
  for (const item of order.items) {
    const qty = outstanding.get(stockLineKey(item.productId, item.variantId)) ?? 0;
    if (qty <= 0) continue;
    let entry = products.get(item.productId);
    if (!entry) {
      const fetched = await tx.objectStore('products').get(item.productId);
      if (!fetched) continue;
      entry = {
        prev: fetched,
        next: {
          ...fetched,
          variants: fetched.variants?.map((v) => ({ ...v })),
          version: nextVersion(fetched.version),
        },
      };
      products.set(item.productId, entry);
    }
    const prod = entry.next;
    const variant = item.variantId
      ? prod.variants?.find((v) => v.id === item.variantId)
      : undefined;
    let prevStock = prod.stock;
    let nextStock = prod.stock + qty;
    prod.stock = nextStock;
    if (variant && typeof variant.stock === 'number') {
      prevStock = variant.stock;
      variant.stock += qty;
      nextStock = variant.stock;
    }
    await tx.objectStore('stockMovements').put({
      ...buildStockMovementEntry({
        product: entry.prev,
        delta: qty,
        previousStock: prevStock,
        nextStock,
        reason,
        refOrderId: order.id,
        actorId: actor.id,
        actorName: actor.name,
        variantId: item.variantId,
        createdAt: nowIso,
        note,
      }),
    });
  }
  for (const { next } of products.values()) {
    await tx.objectStore('products').put(next);
  }
  return { products };
}

/**
 * Transitions an order to `cancelled` inside an already-open transaction.
 * Requires a non-blank reason and an explicit expected version when the caller
 * has one, so a stale UI cannot silently cancel a fresh order. Payment status
 * is intentionally left untouched — refunds are recorded separately through
 * the returns/adjustment workflow.
 */
export async function cancelOrderInTx(params: {
  tx: RestoreTx;
  order: Order;
  actor: Pick<User, 'id' | 'name' | 'role'>;
  reason: string;
  expectedVersion?: number;
  nowIso: string;
  actorRole?: User['role'];
  historyNote?: string;
}): Promise<{ updated: Order; products: Map<string, { prev: Product; next: Product }> }> {
  const { tx, order, actor, expectedVersion, nowIso } = params;
  const reasonText = (params.reason ?? '').trim();
  if (reasonText.length < 3) {
    throw new ApiError(400, 'REASON_REQUIRED', 'A cancellation reason is required');
  }
  if (typeof expectedVersion === 'number') {
    const current = typeof order.version === 'number' ? order.version : 1;
    if (current !== expectedVersion) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'This order has been modified in another session', {
        expectedVersion, currentVersion: current, latest: order,
      });
    }
  }
  if (order.status === 'cancelled' || order.status === 'returned' || order.status === 'delivered') {
    throw new ApiError(400, 'INVALID_STATUS_TRANSITION', `Cannot cancel order with status ${order.status}`);
  }
  const statusLine = `Cancelled by ${actor.name} at ${nowIso} — ${reasonText}`;
  const updated: Order = {
    ...order,
    status: 'cancelled' as OrderStatus,
    statusHistory: [
      ...(order.statusHistory ?? []),
      {
        status: 'cancelled' as OrderStatus,
        changedAt: nowIso,
        changedBy: actor.name,
        changedByRole: params.actorRole ?? actor.role,
        note: params.historyNote ?? reasonText,
      },
    ],
    note: order.note ? `${order.note}\n${statusLine}` : statusLine,
    version: nextVersion(order.version),
  };
  await tx.objectStore('orders').put(updated);
  const { products } = await applyOutstandingRestock(tx, order, actor, 'cancel_restore', nowIso, reasonText);
  return { updated, products };
}
