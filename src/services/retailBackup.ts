import { z } from 'zod';
import { ApiError } from './types';
import { canonicalFingerprint } from '../lib/operationIdentity';

export const RETAIL_STORES = ['suppliers', 'purchases', 'purchaseReceipts', 'returns', 'customers', 'financialAdjustments'] as const;
const idRow = z.object({ id: z.string().min(1) }).passthrough();
const line = z.object({ id: z.string(), productId: z.string(), variantId: z.string().optional(),
  quantity: z.number().int().positive().max(1_000_000), received: z.number().int().min(0).max(1_000_000), unitCost: z.number().int().min(0).max(1_000_000_000) }).passthrough();
const versioned = idRow.extend({ version: z.number().int().positive(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() });
const retailSchemas: Record<typeof RETAIL_STORES[number], z.ZodType> = {
  suppliers: versioned.extend({ name: z.string().min(1), contactPerson: z.string(), phone: z.string(), email: z.string(), address: z.string(), notes: z.string(), active: z.boolean() }),
  purchases: versioned.extend({ supplierId: z.string(), supplierName: z.string(), actorId: z.string(), notes: z.string(),
    status: z.enum(['draft', 'ordered', 'partially_received', 'received', 'cancelled']),
    lines: z.array(line.extend({ sku: z.string(), name: z.object({ hy: z.string(), ru: z.string() }) })).min(1).max(200) }),
  purchaseReceipts: idRow.extend({ purchaseId: z.string(), supplierId: z.string(), actorId: z.string(), actorName: z.string(), operationId: z.string(), createdAt: z.iso.datetime(),
    lines: z.array(z.object({ lineId: z.string(), productId: z.string(), variantId: z.string().optional(), quantity: z.number().int().positive().max(1_000_000), unitCost: z.number().int().min(0).max(1_000_000_000) })).min(1).max(200) }),
  customers: versioned.extend({ name: z.string(), phone: z.string(), email: z.string(), notes: z.string(), userId: z.string().optional(), group: z.enum(['new', 'returning', 'wholesale', 'vip']).optional() }),
  returns: versioned.extend({ orderId: z.string(), actorId: z.string(), status: z.enum(['requested', 'approved', 'rejected', 'received']), reason: z.string(), notes: z.string(),
    refundStatus: z.enum(['pending', 'recorded', 'not_required']), history: z.array(z.object({ action: z.string(), actorId: z.string(), createdAt: z.iso.datetime(), note: z.string().optional() })),
    lines: z.array(z.object({ lineIndex: z.number().int().min(0), quantity: z.number().int().positive(), condition: z.enum(['sellable', 'damaged', 'unknown']), restock: z.boolean() })).min(1) }),
  financialAdjustments: idRow.extend({ orderId: z.string(), returnId: z.string().optional(), actorId: z.string(), operationId: z.string(), createdAt: z.iso.datetime(), reason: z.string(),
    kind: z.enum(['refund_approved', 'refund_recorded', 'stock_recovery', 'reversal']), amount: z.number().int().min(0), reversesId: z.string().optional() }),
};

/** Validate the prospective graph before any store is cleared. */
export function validateRetailBackup(incoming: Record<string, unknown[]>, current: Record<string, unknown[]>): void {
  const combined = { ...current, ...incoming };
  const fail = () => { throw new ApiError(400, 'INVALID_BACKUP', 'Backup would orphan or contradict retail history'); };
  const rows = (name: string) => combined[name] ?? [];
  for (const name of RETAIL_STORES) {
    for (const row of rows(name)) if (!retailSchemas[name].safeParse(row).success) fail();
  }
  const ids = (name: string): Set<string> => {
    const result = new Set<string>();
    for (const row of rows(name)) {
      const parsed = idRow.safeParse(row);
      if (!parsed.success || result.has(parsed.data.id)) fail();
      if (parsed.success) result.add(parsed.data.id);
    }
    return result;
  };
  const products = ids('products'), suppliers = ids('suppliers'), orders = ids('orders'), users = ids('users');
  const customers = ids('customers'), returns = ids('returns');
  const purchases = new Map<string, z.infer<typeof line>[]>();
  const purchaseSuppliers = new Map<string, string>();
  const productVariants = new Map(rows('products').map((row) => {
    const product = z.object({ id: z.string(), variants: z.array(z.object({ id: z.string() })).optional() }).passthrough().safeParse(row);
    return product.success ? [product.data.id, new Set(product.data.variants?.map((variant) => variant.id))] as const : ['', new Set<string>()] as const;
  }));
  for (const row of rows('purchases')) {
    const parsed = z.object({ id: z.string(), supplierId: z.string(), lines: z.array(line).min(1) }).passthrough().safeParse(row);
    if (!parsed.success) { fail(); continue; }
    const purchase = parsed.data;
    if (!suppliers.has(purchase.supplierId) || purchases.has(purchase.id)) fail();
    const seen = new Set<string>();
    for (const item of purchase.lines) {
      if (!products.has(item.productId) || item.received > item.quantity || seen.has(item.id)) fail();
      if (item.variantId && !productVariants.get(item.productId)?.has(item.variantId)) fail();
      seen.add(item.id);
    }
    if (!Number.isSafeInteger(purchase.lines.reduce((sum, item) => sum + item.quantity * item.unitCost, 0))) fail();
    purchases.set(purchase.id, purchase.lines);
    purchaseSuppliers.set(purchase.id, purchase.supplierId);
  }
  const received = new Map<string, number>();
  const receiptStock = new Map<string, number>();
  for (const row of rows('purchaseReceipts')) {
    const parsed = z.object({ purchaseId: z.string(), supplierId: z.string(), operationId: z.string(), lines: z.array(z.object({
      lineId: z.string(), productId: z.string(), variantId: z.string().optional(), quantity: z.number().int().positive(), unitCost: z.number().int().min(0),
    })) }).passthrough().safeParse(row);
    if (!parsed.success) { fail(); continue; }
    if (!suppliers.has(parsed.data.supplierId) || purchaseSuppliers.get(parsed.data.purchaseId) !== parsed.data.supplierId) fail();
    for (const item of parsed.data.lines) {
      const original = purchases.get(parsed.data.purchaseId)?.find((entry) => entry.id === item.lineId);
      if (!original || original.productId !== item.productId || original.unitCost !== item.unitCost || original.variantId !== item.variantId) fail();
      const stockKey = JSON.stringify([parsed.data.purchaseId, parsed.data.operationId, item.productId, item.variantId ?? '']);
      receiptStock.set(stockKey, (receiptStock.get(stockKey) ?? 0) + item.quantity);
      const key = `${parsed.data.purchaseId}:${item.lineId}`;
      received.set(key, (received.get(key) ?? 0) + item.quantity);
    }
  }
  const movementStock = new Map<string, number>();
  for (const row of rows('stockMovements')) {
    const parsed = idRow.safeParse(row);
    if (!parsed.success) { fail(); continue; }
    const movement = parsed.data;
    if (typeof movement.refPurchaseId === 'string') {
      if (!purchases.has(movement.refPurchaseId) || movement.reason !== 'restock' || !Number.isSafeInteger(movement.delta) || Number(movement.delta) <= 0) fail();
      const key = JSON.stringify([movement.refPurchaseId, movement.operationId, movement.productId, movement.variantId ?? '']);
      movementStock.set(key, (movementStock.get(key) ?? 0) + Number(movement.delta));
    }
    if (typeof movement.refReturnId === 'string' && !returns.has(movement.refReturnId)) fail();
  }
  for (const [key, quantity] of receiptStock) if (movementStock.get(key) !== quantity) fail();
  for (const key of movementStock.keys()) if (!receiptStock.has(key)) fail();
  for (const [purchaseId, lines] of purchases) {
    for (const item of lines) if (item.received !== (received.get(`${purchaseId}:${item.id}`) ?? 0)) fail();
  }
  for (const name of RETAIL_STORES) {
    ids(name);
    for (const row of rows(name)) {
      const parsed = idRow.safeParse(row);
      if (!parsed.success) { fail(); continue; }
      const data = parsed.data;
      if (typeof data.orderId === 'string' && !orders.has(data.orderId)) fail();
      if (typeof data.replacementOrderId === 'string' && !orders.has(data.replacementOrderId)) fail();
      if (typeof data.userId === 'string' && !users.has(data.userId)) fail();
      if (typeof data.returnId === 'string' && !returns.has(data.returnId)) fail();
    }
  }
  for (const row of rows('orders')) {
    const parsed = idRow.safeParse(row);
    if (parsed.success && typeof parsed.data.customerId === 'string' && !customers.has(parsed.data.customerId)) fail();
  }
  for (const row of rows('products')) {
    const parsed = idRow.safeParse(row);
    if (parsed.success && typeof parsed.data.supplierId === 'string' && !suppliers.has(parsed.data.supplierId)) fail();
  }
  // An old snapshot cannot rewind stock/orders underneath retained receipts.
  const retainsHistory = RETAIL_STORES.some((name) => incoming[name] === undefined && (current[name]?.length ?? 0) > 0);
  if (retainsHistory) {
    for (const name of ['products', 'orders', 'stockMovements', 'meta']) {
      if (incoming[name] !== undefined && canonicalFingerprint(incoming[name]) !== canonicalFingerprint(current[name] ?? [])) fail();
    }
  }
}
