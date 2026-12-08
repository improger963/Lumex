import type { IDBPDatabase, IDBPTransaction } from 'idb';
import { z } from 'zod';
import { sanitizePlainText } from '../lib/notifications';
import type { LumexDB } from './db';
import { nextVersion, requireAuthorizedSession } from './mockApiCore';
import { canonicalFingerprint } from '../lib/operationIdentity';
export { canonicalFingerprint } from '../lib/operationIdentity';
import { ApiError, type OperationInput, type OperationResult, type Product, type User } from './types';

export const OPERATION_STORES = [
  'suppliers', 'purchases', 'purchaseReceipts', 'returns', 'customers',
  'financialAdjustments', 'products', 'orders', 'users', 'addresses',
  'settings', 'promoRules', 'coupons', 'stockMovements', 'auditLogs', 'meta',
] as const;
export type OperationTransaction = IDBPTransaction<LumexDB, typeof OPERATION_STORES, 'readwrite'>;
export const operationSchema = z.object({
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
  expectedVersion: z.number().int().positive().optional(),
});
export const positiveQuantity = z.number().int().positive().max(1_000_000);
export const moneyAmount = z.number().int().min(0).max(1_000_000_000);
export const identifier = z.string().trim().min(1).max(150);
export const text = (max: number) => z.string().max(max).transform((value) => sanitizePlainText(value, max));

export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, 'INVALID_PAYLOAD', 'Invalid operation input');
  return parsed.data;
}

export function requireVersion(record: { version?: number }, expected: number | undefined): void {
  if (!Number.isSafeInteger(expected) || expected !== (record.version ?? 1)) {
    // Never include a private record in a conflict response.
    throw new ApiError(409, 'VERSION_CONFLICT', 'Reload and review the current record', {
      currentVersion: record.version ?? 1,
    });
  }
}

export const retailActionSchema = z.enum(['supplier_save', 'purchase_save', 'purchase_status', 'purchase_receive', 'purchase_cost', 'inventory_change', 'manual_order', 'return_create', 'return_approve', 'return_reject', 'return_receive', 'return_refund', 'customer_save', 'customer_group']);
export type RetailAction = z.infer<typeof retailActionSchema>;

/** Receipt lookup exposes identity only; callers reload the role-projected record. */
export async function adminGetOperationReceipt(action: RetailAction, operationId: string): Promise<{ entityId: string } | null> {
  validate(retailActionSchema, action);
  validate(operationSchema, { operationId });
  const { db, user } = await requireAuthorizedSession(
    ['purchase_save', 'purchase_status', 'purchase_cost', 'return_refund'].includes(action) ? ['admin'] : ['admin', 'manager'],
  );
  const stored = await db.get('meta', `retail-operation:${user.id}:${action}:${operationId}`);
  if (typeof stored?.value !== 'string') return null;
  const receipt = JSON.parse(stored.value) as { entityId?: string; result?: { value?: { id?: string } } };
  const entityId = receipt.entityId ?? receipt.result?.value?.id;
  return typeof entityId === 'string' ? { entityId } : null;
}

export async function runOperation<T>(
  db: IDBPDatabase<LumexDB>, actor: User, action: string, input: OperationInput,
  payload: unknown,
  mutate: (tx: OperationTransaction, now: string) => Promise<{ value: T; entityId: string; productIds?: string[] }>,
): Promise<OperationResult<T>> {
  validate(operationSchema, input);
  const key = `retail-operation:${actor.id}:${action}:${input.operationId}`;
  const fingerprint = canonicalFingerprint({ input, payload });
  const tx = db.transaction(OPERATION_STORES, 'readwrite');
  try {
    const stored = await tx.objectStore('meta').get(key);
    if (typeof stored?.value === 'string') {
      const receipt = JSON.parse(stored.value) as { fingerprint: string; result: OperationResult<T> };
      if (receipt.fingerprint !== fingerprint) throw new ApiError(409, 'OPERATION_REUSED', 'Operation identity already used');
      await tx.done;
      return { ...receipt.result, replayed: true };
    }
    const now = new Date().toISOString();
    const changed = await mutate(tx, now);
    const result: OperationResult<T> = { value: changed.value, replayed: false, productIds: [...new Set(changed.productIds ?? [])] };
    await tx.objectStore('auditLogs').put({
      id: `audit-${crypto.randomUUID()}`, actorId: actor.id, actorName: actor.name,
      actorRole: actor.role, action, entityType: action.split('_')[0], entityId: changed.entityId,
      summary: `${action}: ${changed.entityId}`, createdAt: now,
    });
    await tx.objectStore('meta').put({ key, value: JSON.stringify({ fingerprint, entityId: changed.entityId, result }) });
    await tx.done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be complete. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

/** Apply a physical stock delta to a tracked variant and its aggregate together. */
export function adjustProductQuantity(product: Product, delta: number, variantId?: string): {
  product: Product; previousStock: number; nextStock: number;
} {
  if (!Number.isSafeInteger(delta) || delta === 0) throw new ApiError(400, 'INVALID_STOCK', 'A nonzero integer quantity is required');
  const variants = product.variants?.map((variant) => ({ ...variant }));
  const variant = variantId ? variants?.find((entry) => entry.id === variantId) : undefined;
  if ((variantId && (!variant || typeof variant.stock !== 'number')) ||
    (!variantId && variants?.some((entry) => typeof entry.stock === 'number'))) {
    throw new ApiError(400, 'VARIANT_REQUIRED', 'Select a tracked variant');
  }
  const previousStock = variant?.stock ?? product.stock;
  const nextStock = previousStock + delta;
  const aggregate = product.stock + delta;
  if (!Number.isSafeInteger(nextStock) || !Number.isSafeInteger(aggregate) || nextStock < 0 || aggregate < 0) {
    throw new ApiError(400, 'INVALID_STOCK', 'Resulting stock must be a nonnegative safe integer');
  }
  if (variant) variant.stock = nextStock;
  return { product: { ...product, variants, stock: aggregate, version: nextVersion(product.version) }, previousStock, nextStock };
}
