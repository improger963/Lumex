/**
 * Staff returns, exchanges, and refund recording.
 *
 * Every mutation routes through runOperation for idempotency and audit. Stock
 * is credited exclusively on per-line disposition (sellable + restock flag).
 * Refund recording is admin-only, bounded by the remaining refundable total,
 * and never initiates a transfer.
 */
import { z } from 'zod';
import { getDb } from './db';
import { nextVersion, requireAuthorizedSession, simulateNetwork, buildStockMovementEntry } from './mockApiCore';
import {
  runOperation, validate, identifier, positiveQuantity, moneyAmount, text,
  requireVersion,
} from './operationCore';
import { stockLineKey } from './orderTransactions';
import {
  ApiError,
  type FinancialAdjustment,
  type Order,
  type Product,
  type ReturnRecord,
} from './types';

/* ─── Schemas ──────────────────────────────────────────────────────────── */

const returnLineSchema = z.object({
  lineIndex: z.number().int().min(0).max(9999),
  quantity: positiveQuantity,
  condition: z.enum(['sellable', 'damaged', 'unknown']),
  restock: z.boolean(),
}).strict();

const createReturnSchema = z.object({
  orderId: identifier,
  reason: text(1000).refine((v) => v.trim().length >= 3, 'Min 3 characters'),
  notes: text(2000).optional(),
  lines: z.array(returnLineSchema).min(1).max(200),
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
}).strict();

const approveReturnSchema = z.object({
  returnId: identifier,
  expectedVersion: z.number().int().positive(),
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
}).strict();

const rejectReturnSchema = z.object({
  returnId: identifier,
  expectedVersion: z.number().int().positive(),
  reason: text(500).refine((v) => v.trim().length >= 3),
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
}).strict();

const receiveReturnSchema = z.object({
  returnId: identifier,
  expectedVersion: z.number().int().positive(),
  dispositions: z.array(z.object({
    lineIndex: z.number().int().min(0),
    quantity: positiveQuantity,
    condition: z.enum(['sellable', 'damaged', 'unknown']),
    restock: z.boolean(),
  }).strict()).min(1).max(200),
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
}).strict();

const recordRefundSchema = z.object({
  returnId: identifier,
  expectedVersion: z.number().int().positive(),
  goodsAmount: moneyAmount,
  shippingAmount: moneyAmount.default(0),
  reason: text(500).refine((v) => v.trim().length >= 3),
  reference: text(200).optional(),
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
}).strict();

export type CreateReturnInput = z.infer<typeof createReturnSchema>;
export type ApproveReturnInput = z.infer<typeof approveReturnSchema>;
export type RejectReturnInput = z.infer<typeof rejectReturnSchema>;
export type ReceiveReturnInput = z.infer<typeof receiveReturnSchema>;
export type RecordRefundInput = z.infer<typeof recordRefundSchema>;

/* ─── Queries ──────────────────────────────────────────────────────────── */

export async function adminListReturns(params?: { status?: string; orderId?: string }): Promise<ReturnRecord[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  let records: ReturnRecord[];
  if (params?.orderId) {
    records = (await db.getAllFromIndex('returns', 'by-order', params.orderId)) as ReturnRecord[];
  } else if (params?.status) {
    records = (await db.getAllFromIndex('returns', 'by-status', params.status)) as ReturnRecord[];
  } else {
    records = (await db.getAll('returns')) as ReturnRecord[];
  }
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function adminGetReturn(returnId: string): Promise<ReturnRecord> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const record = (await db.get('returns', returnId)) as ReturnRecord | undefined;
  if (!record) throw new ApiError(404, 'NOT_FOUND', 'Return not found');
  return record;
}

/* ─── Create Return Request ────────────────────────────────────────────── */

export async function adminCreateReturn(rawInput: unknown): Promise<{ value: ReturnRecord; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const input = validate(createReturnSchema, rawInput) as CreateReturnInput;

  return runOperation<ReturnRecord>(
    db, user, 'return_create',
    { operationId: input.operationId },
    input,
    async (tx, nowIso) => {
      const order = (await tx.objectStore('orders').get(input.orderId)) as Order | undefined;
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Order not found');
      if (order.status === 'cancelled') {
        throw new ApiError(400, 'RETURN_INVALID_ORDER', 'Cannot create return for cancelled order');
      }
      if (order.status !== 'delivered' && order.status !== 'returned') {
        throw new ApiError(400, 'RETURN_INVALID_ORDER', 'Only delivered orders can be returned');
      }

      // Compute previously requested (requested + approved) quantities per line for this order.
      const existingReturns = (await tx.objectStore('returns').getAll()) as ReturnRecord[];
      const claimedByLine = new Map<number, number>();
      for (const ret of existingReturns) {
        if (ret.orderId !== order.id) continue;
        if (ret.status === 'rejected') continue;
        for (const line of ret.lines) {
          claimedByLine.set(line.lineIndex, (claimedByLine.get(line.lineIndex) ?? 0) + line.quantity);
        }
      }

      // Validate requested quantities against order items.
      for (const line of input.lines) {
        const src = order.items[line.lineIndex];
        if (!src) throw new ApiError(400, 'INVALID_PAYLOAD', `Line index ${line.lineIndex} does not exist`);
        const already = claimedByLine.get(line.lineIndex) ?? 0;
        const available = src.qty - already;
        if (line.quantity > available) {
          throw new ApiError(400, 'RETURN_EXCEEDS_AVAILABLE', `Line ${line.lineIndex}: max ${available} remaining`);
        }
        claimedByLine.set(line.lineIndex, already + line.quantity);
      }

      const id = `RET-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const record: ReturnRecord = {
        id,
        orderId: input.orderId,
        status: 'requested',
        lines: input.lines,
        reason: input.reason.trim(),
        notes: input.notes?.trim() ?? '',
        refundStatus: 'pending',
        actorId: user.id,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        history: [{ action: 'created', actorId: user.id, createdAt: nowIso, note: input.reason.trim() }],
      };
      await tx.objectStore('returns').put(record);
      return { value: record, entityId: id, productIds: [] };
    },
  );
}

/* ─── Approve Return ───────────────────────────────────────────────────── */

export async function adminApproveReturn(rawInput: unknown): Promise<{ value: ReturnRecord; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const input = validate(approveReturnSchema, rawInput) as ApproveReturnInput;

  return runOperation<ReturnRecord>(
    db, user, 'return_approve',
    { operationId: input.operationId },
    input,
    async (tx, nowIso) => {
      const record = (await tx.objectStore('returns').get(input.returnId)) as ReturnRecord | undefined;
      if (!record) throw new ApiError(404, 'NOT_FOUND', 'Return not found');
      requireVersion(record, input.expectedVersion);
      if (record.status !== 'requested') {
        throw new ApiError(400, 'INVALID_STATUS_TRANSITION', `Cannot approve a ${record.status} return`);
      }
      const updated: ReturnRecord = {
        ...record,
        status: 'approved',
        version: nextVersion(record.version),
        updatedAt: nowIso,
        history: [...record.history, { action: 'approved', actorId: user.id, createdAt: nowIso }],
      };
      await tx.objectStore('returns').put(updated);
      return { value: updated, entityId: updated.id, productIds: [] };
    },
  );
}

/* ─── Reject Return ────────────────────────────────────────────────────── */

export async function adminRejectReturn(rawInput: unknown): Promise<{ value: ReturnRecord; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const input = validate(rejectReturnSchema, rawInput) as RejectReturnInput;

  return runOperation<ReturnRecord>(
    db, user, 'return_reject',
    { operationId: input.operationId },
    input,
    async (tx, nowIso) => {
      const record = (await tx.objectStore('returns').get(input.returnId)) as ReturnRecord | undefined;
      if (!record) throw new ApiError(404, 'NOT_FOUND', 'Return not found');
      requireVersion(record, input.expectedVersion);
      if (record.status !== 'requested' && record.status !== 'approved') {
        throw new ApiError(400, 'INVALID_STATUS_TRANSITION', `Cannot reject a ${record.status} return`);
      }
      const updated: ReturnRecord = {
        ...record,
        status: 'rejected',
        version: nextVersion(record.version),
        updatedAt: nowIso,
        history: [...record.history, { action: 'rejected', actorId: user.id, createdAt: nowIso, note: input.reason.trim() }],
      };
      await tx.objectStore('returns').put(updated);
      return { value: updated, entityId: updated.id, productIds: [] };
    },
  );
}

/* ─── Receive Goods ────────────────────────────────────────────────────── */

export async function adminReceiveReturn(rawInput: unknown): Promise<{ value: ReturnRecord; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const input = validate(receiveReturnSchema, rawInput) as ReceiveReturnInput;

  return runOperation<ReturnRecord>(
    db, user, 'return_receive',
    { operationId: input.operationId },
    input,
    async (tx, nowIso) => {
      const record = (await tx.objectStore('returns').get(input.returnId)) as ReturnRecord | undefined;
      if (!record) throw new ApiError(404, 'NOT_FOUND', 'Return not found');
      requireVersion(record, input.expectedVersion);
      if (record.status !== 'approved') {
        throw new ApiError(400, 'INVALID_STATUS_TRANSITION', 'Only approved returns can be received');
      }

      const order = (await tx.objectStore('orders').get(record.orderId)) as Order | undefined;
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Associated order not found');

      // Validate received quantities against requested.
      const requestedByLine = new Map<number, number>();
      for (const line of record.lines) {
        requestedByLine.set(line.lineIndex, (requestedByLine.get(line.lineIndex) ?? 0) + line.quantity);
      }
      const receivedByLine = new Map<number, number>();
      for (const d of input.dispositions) {
        const requested = requestedByLine.get(d.lineIndex) ?? 0;
        const acc = (receivedByLine.get(d.lineIndex) ?? 0) + d.quantity;
        if (acc > requested) {
          throw new ApiError(400, 'RETURN_EXCEEDS_AVAILABLE', `Line ${d.lineIndex}: received exceeds requested`);
        }
        receivedByLine.set(d.lineIndex, acc);
      }

      // Credit stock only for lines explicitly marked restock + sellable.
      const restockableByProduct = new Map<string, { productId: string; variantId?: string; qty: number }>();
      for (const d of input.dispositions) {
        if (d.condition !== 'sellable' || !d.restock) continue;
        const src = order.items[d.lineIndex];
        if (!src) continue;
        const key = stockLineKey(src.productId, src.variantId);
        const existing = restockableByProduct.get(key);
        if (existing) existing.qty += d.quantity;
        else restockableByProduct.set(key, { productId: src.productId, variantId: src.variantId, qty: d.quantity });
      }

      const affectedProductIds: string[] = [];
      for (const [, entry] of restockableByProduct) {
        const prod = (await tx.objectStore('products').get(entry.productId)) as Product | undefined;
        if (!prod) continue;
        const variants = prod.variants?.map((v) => ({ ...v }));
        const variant = entry.variantId ? variants?.find((v) => v.id === entry.variantId) : undefined;
        let prevStock: number;
        let nextStock: number;
        if (variant) {
          prevStock = variant.stock ?? 0;
          nextStock = prevStock + entry.qty;
          variant.stock = nextStock;
        } else {
          prevStock = prod.stock;
          nextStock = prevStock + entry.qty;
        }
        const updatedProd: Product = {
          ...prod, variants, stock: prod.stock + entry.qty, version: nextVersion(prod.version),
        };
        await tx.objectStore('products').put(updatedProd);
        affectedProductIds.push(prod.id);

        await tx.objectStore('stockMovements').put(buildStockMovementEntry({
          product: prod, delta: entry.qty, previousStock: prevStock, nextStock,
          reason: 'return_restore', refOrderId: order.id, actorId: user.id,
          actorName: user.name, variantId: entry.variantId, createdAt: nowIso,
          note: `Return ${record.id}`,
        }));
      }

      // Merge dispositions into record lines.
      const mergedLines = record.lines.map((line) => {
        const disp = input.dispositions.find((d) => d.lineIndex === line.lineIndex);
        if (!disp) return line;
        return { ...line, condition: disp.condition, restock: disp.restock, quantity: disp.quantity };
      });

      const updated: ReturnRecord = {
        ...record,
        status: 'received',
        lines: mergedLines,
        version: nextVersion(record.version),
        updatedAt: nowIso,
        history: [...record.history, { action: 'received', actorId: user.id, createdAt: nowIso }],
      };
      await tx.objectStore('returns').put(updated);

      // If all returnable units accounted for, transition order status to returned.
      // Check: for each order line, sum of all non-rejected return quantities >= item qty.
      const allReturns = (await tx.objectStore('returns').getAll()) as ReturnRecord[];
      const returnedByLine = new Map<number, number>();
      for (const ret of allReturns) {
        if (ret.orderId !== order.id || ret.status === 'rejected') continue;
        for (const l of ret.lines) {
          returnedByLine.set(l.lineIndex, (returnedByLine.get(l.lineIndex) ?? 0) + l.quantity);
        }
      }
      const allFullyReturned = order.items.every((item, idx) =>
        (returnedByLine.get(idx) ?? 0) >= item.qty,
      );
      if (allFullyReturned && order.status !== 'returned') {
        const updatedOrder: Order = {
          ...order,
          status: 'returned',
          statusHistory: [
            ...(order.statusHistory ?? []),
            { status: 'returned', changedAt: nowIso, changedBy: user.name, changedByRole: user.role, note: `Return ${record.id} received` },
          ],
          version: nextVersion(order.version),
        };
        await tx.objectStore('orders').put(updatedOrder);
      }

      return { value: updated, entityId: updated.id, productIds: affectedProductIds };
    },
  );
}

/* ─── Record Refund (Admin Only) ───────────────────────────────────────── */

export async function adminRecordRefund(rawInput: unknown): Promise<{ value: ReturnRecord; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  const input = validate(recordRefundSchema, rawInput) as RecordRefundInput;

  return runOperation<ReturnRecord>(
    db, user, 'return_refund',
    { operationId: input.operationId },
    input,
    async (tx, nowIso) => {
      const record = (await tx.objectStore('returns').get(input.returnId)) as ReturnRecord | undefined;
      if (!record) throw new ApiError(404, 'NOT_FOUND', 'Return not found');
      requireVersion(record, input.expectedVersion);
      if (record.status !== 'received') {
        throw new ApiError(400, 'INVALID_STATUS_TRANSITION', 'Refund can only be recorded for received returns');
      }
      if (record.refundStatus === 'recorded') {
        throw new ApiError(400, 'RETURN_REFUND_ALREADY', 'Refund already recorded for this return');
      }
      if (record.refundStatus === 'not_required') {
        throw new ApiError(400, 'RETURN_REFUND_NOT_REQUIRED', 'This return is marked as not requiring a refund');
      }

      const order = (await tx.objectStore('orders').get(record.orderId)) as Order | undefined;
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Associated order not found');
      if (order.paymentStatus === 'unpaid') {
        throw new ApiError(400, 'RETURN_REFUND_UNPAID', 'Cannot refund an unpaid order');
      }

      // Compute remaining refundable: total minus already-recorded adjustments.
      const adjustments = (await tx.objectStore('financialAdjustments').getAll()) as FinancialAdjustment[];
      const alreadyRefunded = adjustments
        .filter((a) => a.orderId === order.id && (a.kind === 'refund_approved' || a.kind === 'refund_recorded'))
        .reduce((sum, a) => sum + a.amount, 0);
      const totalRefund = input.goodsAmount + input.shippingAmount;
      const remaining = order.total - alreadyRefunded;
      if (totalRefund > remaining) {
        throw new ApiError(400, 'RETURN_REFUND_EXCEEDS', `Refund exceeds remaining refundable amount (${remaining})`);
      }

      // Create the financial adjustment entry.
      const adjId = `ADJ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const adjustment: FinancialAdjustment = {
        id: adjId,
        orderId: order.id,
        returnId: record.id,
        kind: 'refund_recorded',
        amount: totalRefund,
        reason: input.reason.trim(),
        reference: input.reference?.trim(),
        actorId: user.id,
        operationId: input.operationId,
        createdAt: nowIso,
      };
      await tx.objectStore('financialAdjustments').put(adjustment);

      // Determine refund status on the return.
      const isFullRefund = (alreadyRefunded + totalRefund) >= order.total;

      // Update order payment status only if full refund.
      let updatedOrder: Order | null = null;
      if (isFullRefund && order.paymentStatus !== 'refunded') {
        updatedOrder = { ...order, paymentStatus: 'refunded', version: nextVersion(order.version) };
        await tx.objectStore('orders').put(updatedOrder);
      }

      // Update return record.
      const updated: ReturnRecord = {
        ...record,
        refundStatus: 'recorded',
        refundAmount: totalRefund,
        shippingRefund: input.shippingAmount > 0 ? input.shippingAmount : undefined,
        refundReference: input.reference?.trim(),
        version: nextVersion(record.version),
        updatedAt: nowIso,
        history: [...record.history, { action: 'refund_recorded', actorId: user.id, createdAt: nowIso, note: `${totalRefund} AMD` }],
      };
      await tx.objectStore('returns').put(updated);
      void updatedOrder; // Order write already persisted above if needed.
      return { value: updated, entityId: updated.id, productIds: [] };
    },
  );
}

/* ─── Compute Suggested Refund ─────────────────────────────────────────── */

export type SuggestedRefund = {
  goodsAmount: number;
  lineDetails: { lineIndex: number; grossLine: number; discountShare: number; netRefund: number }[];
};

/**
 * Deterministic integer allocation: discount is split across lines proportionally
 * by gross line total, with any remainder going to the last line to avoid off-by-one.
 */
export function computeSuggestedRefund(order: Order, returnLines: ReturnRecord['lines']): SuggestedRefund {
  if (returnLines.length === 0) return { goodsAmount: 0, lineDetails: [] };
  const details: SuggestedRefund['lineDetails'] = [];
  let totalGrossSelected = 0;
  for (const rl of returnLines) {
    const src = order.items[rl.lineIndex];
    if (!src) continue;
    const gross = src.price * rl.quantity;
    totalGrossSelected += gross;
    details.push({ lineIndex: rl.lineIndex, grossLine: gross, discountShare: 0, netRefund: gross });
  }
  // Allocate discount proportionally.
  if (order.discount > 0 && order.subtotal > 0 && totalGrossSelected > 0) {
    let allocated = 0;
    for (let i = 0; i < details.length; i++) {
      const d = details[i];
      if (i === details.length - 1) {
        // Last line absorbs rounding remainder.
        d.discountShare = Math.round(order.discount * totalGrossSelected / order.subtotal) - allocated;
      } else {
        d.discountShare = Math.round(order.discount * d.grossLine / order.subtotal);
      }
      allocated += d.discountShare;
      d.netRefund = Math.max(0, d.grossLine - d.discountShare);
    }
  }
  const goodsAmount = details.reduce((sum, d) => sum + d.netRefund, 0);
  return { goodsAmount, lineDetails: details };
}

/**
 * Fetch return-eligibility summary: for each line, available = qty - claimed by non-rejected returns.
 */
export async function adminGetReturnEligibility(orderId: string): Promise<{ lineIndex: number; ordered: number; claimed: number; available: number }[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const order = (await db.get('orders', orderId)) as Order | undefined;
  if (!order) throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  const returns = (await db.getAllFromIndex('returns', 'by-order', orderId)) as ReturnRecord[];
  const claimedByLine = new Map<number, number>();
  for (const ret of returns) {
    if (ret.status === 'rejected') continue;
    for (const line of ret.lines) {
      claimedByLine.set(line.lineIndex, (claimedByLine.get(line.lineIndex) ?? 0) + line.quantity);
    }
  }
  return order.items.map((item, idx) => ({
    lineIndex: idx,
    ordered: item.qty,
    claimed: claimedByLine.get(idx) ?? 0,
    available: Math.max(0, item.qty - (claimedByLine.get(idx) ?? 0)),
  }));
}
