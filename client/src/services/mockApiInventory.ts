import { z } from 'zod';
import { canViewCostPrice } from '../lib/permissions';
import { getStoreDateKey } from '../lib/delivery';
import { buildStockMovementEntry, nextVersion, requireAuthorizedSession, simulateNetwork, toAdminProduct } from './mockApiCore';
import { processBackInStockRestock } from './mockApiCommunication';
import { adjustProductQuantity, identifier, requireVersion, runOperation, text, validate } from './operationCore';
import { ApiError, type AdminProduct, type OperationInput, type OperationResult, type Product } from './types';

export type InventoryChange =
  | { kind: 'adjust'; delta: number; reason: 'restock' | 'deduction' | 'damage' | 'correction'; note: string; variantId?: string }
  | { kind: 'threshold'; threshold: number }
  | { kind: 'supplier'; supplierId?: string; supplierProductCode: string };
const changeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('adjust'), delta: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0),
    reason: z.enum(['restock', 'deduction', 'damage', 'correction']), note: text(500).refine((value) => value.trim().length >= 3), variantId: identifier.optional() }).strict(),
  z.object({ kind: z.literal('threshold'), threshold: z.number().int().min(0).max(1_000_000) }).strict(),
  z.object({ kind: z.literal('supplier'), supplierId: identifier.optional(), supplierProductCode: text(100) }).strict(),
]);

export async function adminCommitInventory(input: OperationInput & { productId: string; change: InventoryChange }): Promise<OperationResult<AdminProduct>> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const productId = validate(identifier, input.productId);
  const change = validate(changeSchema, input.change);
  let restock: { before: Product; after: Product } | undefined;
  const result = await runOperation(db, user, 'inventory_change', input, { productId, change }, async (tx, now) => {
    const product = await tx.objectStore('products').get(productId);
    if (!product) throw new ApiError(404, 'NOT_FOUND', 'Product not found');
    requireVersion(product, input.expectedVersion);
    let value: Product;
    if (change.kind === 'adjust') {
      if ((change.reason === 'restock' && change.delta < 0) ||
        (['damage', 'deduction'].includes(change.reason) && change.delta > 0)) {
        throw new ApiError(400, 'INVALID_STOCK', 'Quantity direction does not match the reason');
      }
      const adjusted = adjustProductQuantity(product, change.delta, change.variantId);
      value = adjusted.product;
      await tx.objectStore('stockMovements').put({ ...buildStockMovementEntry({ product, delta: change.delta,
        previousStock: adjusted.previousStock, nextStock: adjusted.nextStock, reason: change.reason, note: change.note,
        variantId: change.variantId, actorId: user.id, actorName: user.name, createdAt: now }), operationId: input.operationId });
      if (change.delta > 0) restock = { before: product, after: value };
    } else if (change.kind === 'threshold') {
      value = { ...product, lowStockThreshold: change.threshold, version: nextVersion(product.version) };
    } else {
      if (change.supplierId) {
        const supplier = await tx.objectStore('suppliers').get(change.supplierId);
        if (!supplier?.active) throw new ApiError(400, 'INVALID_SUPPLIER', 'Select an active supplier');
      }
      value = { ...product, supplierId: change.supplierId, supplierProductCode: change.supplierProductCode, version: nextVersion(product.version) };
    }
    await tx.objectStore('products').put(value);
    return { value, entityId: value.id, productIds: [value.id] };
  });
  if (!result.replayed && restock) {
    await processBackInStockRestock(db, restock.after, restock.before.stock, restock.after.stock, user).catch(() => undefined);
  }
  return { ...result, value: toAdminProduct(result.value, Date.now(), await db.getAll('promoRules'), canViewCostPrice(user.role)) };
}

export type InventoryAssumptions = { lookbackDays: number; coverDays: number; safetyUnits: number };
const assumptionsSchema = z.object({ lookbackDays: z.number().int().min(1).max(366),
  coverDays: z.number().int().min(1).max(365), safetyUnits: z.number().int().min(0).max(10000) });
export async function adminGetInventoryPlanning(assumptions: InventoryAssumptions = { lookbackDays: 30, coverDays: 14, safetyUnits: 0 }) {
  await simulateNetwork(false);
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  const inputs = validate(assumptionsSchema, assumptions);
  const tx = db.transaction(['products', 'orders', 'purchases', 'returns', 'settings'], 'readonly');
  const [products, orders, purchases, returns, settings] = await Promise.all([
    tx.objectStore('products').getAll(), tx.objectStore('orders').getAll(), tx.objectStore('purchases').getAll(),
    tx.objectStore('returns').getAll(), tx.objectStore('settings').get('default'),
  ]);
  await tx.done;
  const today = getStoreDateKey(new Date(), settings);
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - inputs.lookbackDays + 1);
  const fromKey = from.toISOString().slice(0, 10);
  const demand = new Map<string, number>();
  for (const order of orders) {
    const day = getStoreDateKey(new Date(order.createdAt), settings);
    if (order.status !== 'delivered' || day < fromKey || day > today) continue;
    order.items.forEach((item, index) => {
      const returned = returns.filter((record) => record.orderId === order.id && record.status === 'received')
        .flatMap((record) => record.lines).filter((line) => line.lineIndex === index).reduce((sum, line) => sum + line.quantity, 0);
      demand.set(item.productId, (demand.get(item.productId) ?? 0) + Math.max(0, item.qty - returned));
    });
  }
  const incoming = new Map<string, number>();
  for (const purchase of purchases.filter((entry) => ['ordered', 'partially_received'].includes(entry.status))) {
    for (const line of purchase.lines) incoming.set(line.productId, (incoming.get(line.productId) ?? 0) + line.quantity - line.received);
  }
  return products.filter((product) => !product.archivedAt).map((product) => {
    const sold = demand.get(product.id) ?? 0;
    const leadDays = product.leadTimeDays?.max ?? settings?.delivery?.defaultSupplierLeadTime.max ?? 0;
    const threshold = product.lowStockThreshold ?? settings?.defaultLowStockThreshold ?? 3;
    const expected = incoming.get(product.id) ?? 0;
    const target = Math.max(threshold, Math.ceil(sold / inputs.lookbackDays * (leadDays + inputs.coverDays)) + inputs.safetyUnits);
    return { productId: product.id, name: product.name, sku: product.sku,
      purchases: purchases.filter((purchase) => ['ordered', 'partially_received'].includes(purchase.status) &&
        purchase.lines.some((line) => line.productId === product.id && line.received < line.quantity))
        .map((purchase) => ({ id: purchase.id, supplierName: purchase.supplierName })),
      available: product.stock, incoming: expected, sold, leadDays,
      threshold, suggested: Math.max(0, target - product.stock - expected), insufficientHistory: sold === 0, assumptions: inputs };
  });
}
