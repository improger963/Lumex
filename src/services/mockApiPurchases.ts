import { z } from 'zod';
import { canViewCostPrice } from '../lib/permissions';
import { buildStockMovementEntry, nextVersion, requireAuthorizedSession, simulateNetwork, toAdminProduct } from './mockApiCore';
import { processBackInStockRestock } from './mockApiCommunication';
import { adjustProductQuantity, identifier, moneyAmount, positiveQuantity, requireVersion, runOperation, text, validate } from './operationCore';
import {
  ApiError, type AdminProduct, type OperationInput, type OperationResult, type Product,
  type Purchase, type PurchasePayload, type PurchaseReceipt, type PurchaseReceiptView,
  type PurchaseView, type Supplier, type SupplierPayload,
} from './types';

const supplierSchema = z.object({
  name: text(160).refine((value) => value.length > 0), contactPerson: text(160),
  phone: text(40), email: z.union([z.literal(''), z.string().email().max(160)]),
  address: text(300), notes: text(1000), active: z.boolean(),
}).strict();
const purchaseSchema = z.object({
  supplierId: identifier,
  lines: z.array(z.object({ productId: identifier, variantId: identifier.optional(),
    quantity: positiveQuantity, unitCost: moneyAmount }).strict()).min(1).max(200),
  notes: text(1000).optional(),
}).strict().refine((purchase) => Number.isSafeInteger(purchase.lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0)));

function projectPurchase(purchase: Purchase, costs: boolean): PurchaseView {
  return { ...purchase, lines: purchase.lines.map(({ unitCost, ...line }) => ({ ...line, ...(costs ? { unitCost } : {}) })) };
}
function projectReceipt(receipt: PurchaseReceipt, costs: boolean): PurchaseReceiptView {
  return { ...receipt, lines: receipt.lines.map(({ unitCost, ...line }) => ({ ...line, ...(costs ? { unitCost } : {}) })) };
}

export async function adminGetSuppliers(): Promise<Supplier[]> {
  await simulateNetwork(false);
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  return (await db.getAll('suppliers')).sort((a, b) => a.name.localeCompare(b.name));
}

export async function adminGetProductReceipts(productId: string) {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  validate(identifier, productId);
  return (await db.getAll('purchaseReceipts')).filter((receipt) => receipt.lines.some((line) => line.productId === productId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((receipt) => projectReceipt({ ...receipt, lines: receipt.lines.filter((line) => line.productId === productId) }, canViewCostPrice(user.role)));
}

export async function adminSaveSupplier(input: OperationInput & { id?: string; supplier: SupplierPayload }): Promise<OperationResult<Supplier>> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const payload = validate(supplierSchema, input.supplier);
  if (input.id !== undefined) validate(identifier, input.id);
  return runOperation(db, user, 'supplier_save', input, { id: input.id, payload }, async (tx, now) => {
    const previous = input.id ? await tx.objectStore('suppliers').get(input.id) : undefined;
    if (input.id && !previous) throw new ApiError(404, 'NOT_FOUND', 'Supplier not found');
    if (previous) requireVersion(previous, input.expectedVersion);
    const value: Supplier = { ...payload, id: previous?.id ?? `sup-${crypto.randomUUID()}`,
      createdAt: previous?.createdAt ?? now, updatedAt: now, version: previous ? nextVersion(previous.version) : 1 };
    await tx.objectStore('suppliers').put(value);
    return { value, entityId: value.id };
  });
}

export async function adminGetPurchases(): Promise<PurchaseView[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  return (await db.getAll('purchases')).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((purchase) => projectPurchase(purchase, canViewCostPrice(user.role)));
}

export async function adminGetPurchase(id: string): Promise<{ purchase: PurchaseView; receipts: PurchaseReceiptView[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const purchase = await db.get('purchases', id);
  if (!purchase) throw new ApiError(404, 'NOT_FOUND', 'Purchase not found');
  const costs = canViewCostPrice(user.role);
  const receipts = await db.getAllFromIndex('purchaseReceipts', 'by-purchase', id);
  return { purchase: projectPurchase(purchase, costs), receipts: receipts.map((entry) => projectReceipt(entry, costs)) };
}

export async function adminSavePurchase(input: OperationInput & { id?: string; purchase: PurchasePayload }): Promise<OperationResult<PurchaseView>> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  const payload = validate(purchaseSchema, input.purchase);
  if (input.id !== undefined) validate(identifier, input.id);
  const result = await runOperation(db, user, 'purchase_save', input, { id: input.id, payload }, async (tx, now) => {
    const supplier = await tx.objectStore('suppliers').get(payload.supplierId);
    if (!supplier?.active) throw new ApiError(400, 'INVALID_SUPPLIER', 'Select an active supplier');
    const previous = input.id ? await tx.objectStore('purchases').get(input.id) : undefined;
    if (input.id && !previous) throw new ApiError(404, 'NOT_FOUND', 'Purchase not found');
    if (previous) {
      requireVersion(previous, input.expectedVersion);
      if (previous.status !== 'draft') throw new ApiError(409, 'PURCHASE_LOCKED', 'Only drafts can be edited');
    }
    const lines: Purchase['lines'] = [];
    const seen = new Set<string>();
    for (const line of payload.lines) {
      const key = `${line.productId}:${line.variantId ?? ''}`;
      if (seen.has(key)) throw new ApiError(400, 'DUPLICATE_LINE', 'Consolidate repeated purchase lines');
      seen.add(key);
      const product = await tx.objectStore('products').get(line.productId);
      if (!product || product.archivedAt) throw new ApiError(400, 'PRODUCT_UNAVAILABLE', 'Product is unavailable');
      adjustProductQuantity(product, 1, line.variantId);
      lines.push({ ...line, id: `line-${crypto.randomUUID()}`, sku: product.sku, name: product.name, received: 0 });
    }
    const value: Purchase = { id: previous?.id ?? `pur-${crypto.randomUUID()}`, supplierId: supplier.id,
      supplierName: supplier.name, status: 'draft', lines, notes: payload.notes ?? '', actorId: user.id,
      version: previous ? nextVersion(previous.version) : 1, createdAt: previous?.createdAt ?? now, updatedAt: now };
    await tx.objectStore('purchases').put(value);
    return { value, entityId: value.id };
  });
  return { ...result, value: projectPurchase(result.value, true) };
}

export async function adminSetPurchaseStatus(input: OperationInput & { id: string; status: 'ordered' | 'cancelled' }): Promise<OperationResult<PurchaseView>> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  validate(z.object({ id: identifier, status: z.enum(['ordered', 'cancelled']) }), input);
  const result = await runOperation(db, user, 'purchase_status', input, { id: input.id, status: input.status }, async (tx, now) => {
    const purchase = await tx.objectStore('purchases').get(input.id);
    if (!purchase) throw new ApiError(404, 'NOT_FOUND', 'Purchase not found');
    requireVersion(purchase, input.expectedVersion);
    const supplier = await tx.objectStore('suppliers').get(purchase.supplierId);
    if (input.status === 'ordered' && (purchase.status !== 'draft' || !supplier?.active)) {
      throw new ApiError(409, 'PURCHASE_LOCKED', 'Only a draft for an active supplier can be ordered');
    }
    if (input.status === 'cancelled' && ['received', 'cancelled'].includes(purchase.status)) {
      throw new ApiError(409, 'PURCHASE_LOCKED', 'Purchase is already closed');
    }
    const value: Purchase = { ...purchase, status: input.status, updatedAt: now, version: nextVersion(purchase.version) };
    await tx.objectStore('purchases').put(value);
    return { value, entityId: value.id };
  });
  return { ...result, value: projectPurchase(result.value, true) };
}

export async function adminReceivePurchase(input: OperationInput & {
  id: string; lines: { lineId: string; quantity: number }[];
}): Promise<OperationResult<PurchaseView>> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const payload = validate(z.object({ id: identifier,
    lines: z.array(z.object({ lineId: identifier, quantity: positiveQuantity }).strict()).min(1).max(200),
  }), input);
  const restocked: { before: Product; after: Product }[] = [];
  const result = await runOperation(db, user, 'purchase_receive', input, payload, async (tx, now) => {
    const purchase = await tx.objectStore('purchases').get(payload.id);
    if (!purchase) throw new ApiError(404, 'NOT_FOUND', 'Purchase not found');
    requireVersion(purchase, input.expectedVersion);
    if (!['ordered', 'partially_received'].includes(purchase.status)) throw new ApiError(409, 'PURCHASE_LOCKED', 'Purchase is not awaiting goods');
    const value: Purchase = { ...purchase, lines: purchase.lines.map((line) => ({ ...line })), version: nextVersion(purchase.version), updatedAt: now };
    const receipt: PurchaseReceipt = { id: `receipt-${crypto.randomUUID()}`, purchaseId: value.id,
      supplierId: value.supplierId, lines: [], operationId: input.operationId, actorId: user.id, actorName: user.name, createdAt: now };
    const seen = new Set<string>();
    for (const requested of payload.lines) {
      const line = value.lines.find((entry) => entry.id === requested.lineId);
      if (seen.has(requested.lineId) || !line || requested.quantity > line.quantity - line.received) {
        throw new ApiError(409, 'RECEIPT_EXCEEDS_REMAINING', 'Receipt exceeds outstanding quantity');
      }
      seen.add(requested.lineId);
      const product = await tx.objectStore('products').get(line.productId);
      if (!product) throw new ApiError(404, 'NOT_FOUND', 'Product not found');
      const adjusted = adjustProductQuantity(product, requested.quantity, line.variantId);
      await tx.objectStore('products').put(adjusted.product);
      await tx.objectStore('stockMovements').put({ ...buildStockMovementEntry({ product, delta: requested.quantity,
        previousStock: adjusted.previousStock, nextStock: adjusted.nextStock, reason: 'restock', variantId: line.variantId,
        actorId: user.id, actorName: user.name, createdAt: now }), refPurchaseId: value.id, operationId: input.operationId });
      line.received += requested.quantity;
      receipt.lines.push({ lineId: line.id, productId: line.productId, variantId: line.variantId, quantity: requested.quantity, unitCost: line.unitCost });
      restocked.push({ before: product, after: adjusted.product });
    }
    value.status = value.lines.every((line) => line.received === line.quantity) ? 'received' : 'partially_received';
    await tx.objectStore('purchaseReceipts').put(receipt);
    await tx.objectStore('purchases').put(value);
    return { value, entityId: value.id, productIds: receipt.lines.map((line) => line.productId) };
  });
  if (!result.replayed) {
    for (const { before, after } of restocked) {
      await processBackInStockRestock(db, after, before.stock, after.stock, user).catch(() => undefined);
    }
  }
  return { ...result, value: projectPurchase(result.value, canViewCostPrice(user.role)) };
}

export async function adminApplyPurchaseCost(input: OperationInput & {
  receiptId: string; lineId: string;
}): Promise<OperationResult<AdminProduct>> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  validate(z.object({ receiptId: identifier, lineId: identifier }), input);
  const result = await runOperation(db, user, 'purchase_cost', input, { receiptId: input.receiptId, lineId: input.lineId }, async (tx) => {
    const receipt = await tx.objectStore('purchaseReceipts').get(input.receiptId);
    const line = receipt?.lines.find((entry) => entry.lineId === input.lineId);
    const product = line ? await tx.objectStore('products').get(line.productId) : undefined;
    if (!line || !product) throw new ApiError(404, 'NOT_FOUND', 'Receipt line or product not found');
    requireVersion(product, input.expectedVersion);
    if (line.unitCost <= 0) throw new ApiError(400, 'INVALID_COST', 'A positive current cost is required');
    const value: Product = { ...product, cost: line.unitCost, version: nextVersion(product.version) };
    await tx.objectStore('products').put(value);
    return { value, entityId: value.id, productIds: [value.id] };
  });
  const rules = await db.getAll('promoRules');
  return { ...result, value: toAdminProduct(result.value, Date.now(), rules, true) };
}
