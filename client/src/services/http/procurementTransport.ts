import type {
  OperationResult,
  PurchasePayload,
  PurchaseReceiptView,
  PurchaseStatus,
  PurchaseView,
  Supplier,
  SupplierPayload,
} from '../types';
import * as mock from '../mockApiPurchases';
import { ApiError } from '../types';
import * as http from './procurement';
import { getApiTransport } from './client';

/**
 * Transport selector for the procurement slice (V4 §28).
 *
 * Demo (`VITE_API_TRANSPORT` unset) → the IndexedDB mock, unchanged. Backend
 * (`http`) → the LUMEX backend with **no silent fallback**: failures surface
 * unchanged so demo stock is never blended with real purchasing data.
 *
 * Two surfaces live side by side:
 *  - the legacy, purchase-centric helpers the current admin screens call
 *    (`adminGetSuppliers`, `adminGetPurchases`, …), mapped from the richer
 *    server resources; and
 *  - the full V4 contract (`purchaseOrders`, `goodsReceipts`, `supplierReturns`,
 *    `supplierProducts`) the reworked admin screens consume.
 *
 * Money is never hidden client-side: `subtotal`/`total`/`unitCost` arrive
 * `null` unless the actor may see cost (§24).
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

const EMPTY_LOC = { hy: '', ru: '' };

function mapPoStatus(status: http.BackendPurchaseOrderStatus): PurchaseStatus {
  switch (status) {
    case 'ordered':
    case 'approved':
      return 'ordered';
    case 'partially_received':
      return 'partially_received';
    case 'received':
    case 'closed':
      return 'received';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'draft';
  }
}

function mapSupplier(s: http.BackendSupplier): Supplier {
  return {
    id: s.id,
    name: s.name,
    contactPerson: s.contactPerson ?? '',
    phone: s.phone ?? '',
    email: s.email ?? '',
    address: s.address ?? '',
    notes: s.notes ?? '',
    active: s.active,
    version: s.version,
    createdAt: s.createdAt ?? '',
    updatedAt: s.updatedAt ?? '',
  };
}

function mapPurchaseOrder(o: http.BackendPurchaseOrder): PurchaseView {
  return {
    id: o.id,
    supplierId: o.supplierId,
    supplierName: o.supplierName ?? '',
    status: mapPoStatus(o.status),
    notes: o.notes ?? '',
    version: o.version,
    createdAt: o.createdAt ?? '',
    updatedAt: o.updatedAt ?? '',
    actorId: o.actorId ?? '',
    lines: (o.lines ?? []).map((l) => ({
      id: l.id,
      productId: l.productId,
      variantId: l.variantId ?? undefined,
      sku: l.sku ?? '',
      name: l.name ?? EMPTY_LOC,
      quantity: l.quantity,
      received: l.received,
      ...(l.unitCost !== null && l.unitCost !== undefined ? { unitCost: l.unitCost } : {}),
    })),
  };
}

function supplierPayloadToBody(payload: SupplierPayload): http.SupplierUpsertPayload {
  return {
    name: payload.name,
    phone: payload.phone || null,
    email: payload.email || null,
    address: payload.address || null,
    notes: payload.notes || null,
    is_active: payload.active,
    contacts: payload.contactPerson
      ? [{ name: payload.contactPerson, isPrimary: true }]
      : [],
  };
}

/** Cached default warehouse — legacy purchase creation needs a receiving site. */
let defaultWarehouseId: string | null = null;
async function resolveDefaultWarehouse(): Promise<string> {
  if (defaultWarehouseId) return defaultWarehouseId;
  const { items } = await httpHttpListWarehouses();
  const fallback = items.find((w) => w.isDefault) ?? items.find((w) => w.isActive) ?? items[0];
  if (!fallback) {
    throw new ApiError(409, 'WAREHOUSE_NOT_FOUND', 'Create a receiving warehouse before raising a purchase order.');
  }
  defaultWarehouseId = fallback.id;
  return defaultWarehouseId;
}

async function httpHttpListWarehouses(): Promise<{ items: { id: string; isDefault: boolean; isActive: boolean }[] }> {
  // Imported lazily to avoid a cycle: inventory.ts owns the warehouse shape.
  const inv = await import('./inventory');
  return inv.listWarehouses({ pageSize: 100 });
}

export const procurementTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---------------- Suppliers (§14) ----------------
  async adminGetSuppliers(): Promise<Supplier[]> {
    if (mode() !== 'http') return mock.adminGetSuppliers();
    const page = await http.listSuppliers({ pageSize: 200 });
    return page.items.map(mapSupplier).sort((a, b) => a.name.localeCompare(b.name));
  },

  async adminSaveSupplier(
    input: { operationId: string; expectedVersion?: number; id?: string; supplier: SupplierPayload },
  ): Promise<OperationResult<Supplier>> {
    if (mode() !== 'http') return mock.adminSaveSupplier(input);
    const body = supplierPayloadToBody(input.supplier);
    const supplier = input.id
      ? await http.updateSupplier(input.id, { ...body, /* upsert ignores version field */ })
      : await http.createSupplier(body);
    return { value: mapSupplier(supplier), replayed: false, productIds: [] };
  },

  // ---------------- Purchase orders (§16) ----------------
  async adminGetPurchases(): Promise<PurchaseView[]> {
    if (mode() !== 'http') return mock.adminGetPurchases();
    const page = await http.listPurchaseOrders({ pageSize: 200 });
    return page.items
      .map(mapPurchaseOrder)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  },

  async adminGetPurchase(id: string): Promise<{ purchase: PurchaseView; receipts: PurchaseReceiptView[] }> {
    if (mode() !== 'http') return mock.adminGetPurchase(id);
    const order = await http.getPurchaseOrder(id);
    const { items } = await http.listPurchaseOrderReceipts(id);
    return {
      purchase: mapPurchaseOrder(order),
      receipts: items.map(mapReceipt),
    };
  },

  async adminSavePurchase(
    input: { operationId: string; expectedVersion?: number; id?: string; purchase: PurchasePayload },
  ): Promise<OperationResult<PurchaseView>> {
    if (mode() !== 'http') return mock.adminSavePurchase(input);
    const lines = input.purchase.lines.map((l) => ({
      sellableType: (l.variantId ? 'variant' : 'product') as 'variant' | 'product',
      sellableId: l.variantId ?? l.productId,
      qty: l.quantity,
      unitPrice: l.unitCost,
    }));
    if (input.id) {
      const order = await http.updatePurchaseOrder(input.id, { lines, notes: input.purchase.notes ?? null });
      return { value: mapPurchaseOrder(order), replayed: false, productIds: order.lines.map((l) => l.productId) };
    }
    const warehouseId = await resolveDefaultWarehouse();
    const order = await http.createPurchaseOrder({
      supplierId: input.purchase.supplierId,
      warehouseId,
      notes: input.purchase.notes ?? null,
      lines,
    });
    return { value: mapPurchaseOrder(order), replayed: false, productIds: order.lines.map((l) => l.productId) };
  },

  async adminSetPurchaseStatus(
    input: { operationId: string; expectedVersion?: number; id: string; status: 'ordered' | 'cancelled' },
  ): Promise<OperationResult<PurchaseView>> {
    if (mode() !== 'http') return mock.adminSetPurchaseStatus(input);
    // The backend enforces the full PO lifecycle; a draft cannot jump straight
    // to "ordered". Surface the server's TRANSITION_NOT_ALLOWED rather than
    // faking the transition — the reworked V4 screen drives submit → approve → order.
    const order =
      input.status === 'cancelled'
        ? await http.cancelPurchaseOrder(input.id, { expectedVersion: input.expectedVersion })
        : await http.orderPurchaseOrder(input.id, { expectedVersion: input.expectedVersion });
    return { value: mapPurchaseOrder(order), replayed: false, productIds: order.lines.map((l) => l.productId) };
  },

  async adminReceivePurchase(
    input: { operationId: string; expectedVersion?: number; id: string; lines: { lineId: string; quantity: number }[] },
  ): Promise<OperationResult<PurchaseView>> {
    if (mode() !== 'http') return mock.adminReceivePurchase(input);
    await http.postReceipt(input.id, {
      lines: input.lines.map((l) => ({ poItemId: l.lineId, qtyReceived: l.quantity })),
      idempotencyKey: input.operationId || null,
      expectedVersion: input.expectedVersion,
    });
    const order = await http.getPurchaseOrder(input.id);
    return {
      value: mapPurchaseOrder(order),
      replayed: false,
      productIds: order.lines.map((l) => l.productId),
    };
  },

  // Replaced by the goods-receipt + weighted-average-cost flow; there is no
  // "apply cost" endpoint and the browser must not invent one.
  async adminApplyPurchaseCost(
    input: { operationId: string; expectedVersion?: number; receiptId: string; lineId: string },
  ): Promise<OperationResult<AdminProductLike>> {
    if (mode() !== 'http') return mock.adminApplyPurchaseCost(input);
    throw new ApiError(
      501,
      'NOT_IMPLEMENTED',
      'Purchase cost is applied server-side through the goods-receipt valuation (moving weighted average).',
    );
  },

  adminGetProductReceipts(productId: string): Promise<PurchaseReceiptView[]> {
    if (mode() !== 'http') return mock.adminGetProductReceipts(productId);
    // Per-product receipt history is served by `goodsReceipts.list` filtered to
    // the PO; the legacy product-tab is superseded in the V4 admin rework.
    return Promise.reject(
      new ApiError(501, 'NOT_IMPLEMENTED', `Per-product receipt history is not exposed for ${productId} yet.`),
    );
  },

  // ---------------- Rich V4 contract ----------------
  suppliers: {
    list: (q: http.Query = {}) => http.listSuppliers(q),
    get: (id: string) => http.getSupplier(id),
    create: (p: http.SupplierUpsertPayload) => http.createSupplier(p),
    update: (id: string, p: http.SupplierUpsertPayload) => http.updateSupplier(id, p),
    remove: (id: string) => http.deleteSupplier(id),
  },
  supplierProducts: {
    list: (q: http.Query = {}) => http.listSupplierProducts(q),
    create: (p: http.SupplierProductPayload) => http.createSupplierProduct(p),
    update: (id: string, p: http.SupplierProductPayload) => http.updateSupplierProduct(id, p),
    remove: (id: string) => http.deleteSupplierProduct(id),
  },
  purchaseOrders: {
    list: (q: http.Query = {}) => http.listPurchaseOrders(q),
    get: (id: string) => http.getPurchaseOrder(id),
    create: (p: http.CreatePurchaseOrderPayload) => http.createPurchaseOrder(p),
    update: (id: string, p: http.UpdatePurchaseOrderPayload & { expectedVersion?: number }) =>
      http.updatePurchaseOrder(id, p),
    submit: (id: string, expectedVersion?: number) => http.submitPurchaseOrder(id, expectedVersion),
    approve: (id: string, p: { exchangeRate?: string | null; expectedVersion?: number } = {}) =>
      http.approvePurchaseOrder(id, p),
    order: (id: string, p: { expectedDate?: string | null; expectedVersion?: number } = {}) =>
      http.orderPurchaseOrder(id, p),
    cancel: (id: string, p: { reason?: string | null; expectedVersion?: number } = {}) =>
      http.cancelPurchaseOrder(id, p),
    close: (id: string, expectedVersion?: number) => http.closePurchaseOrder(id, expectedVersion),
    receipts: (id: string, q: http.Query = {}) => http.listPurchaseOrderReceipts(id, q),
    postReceipt: (id: string, p: http.PostReceiptPayload) => http.postReceipt(id, p),
  },
  goodsReceipts: {
    list: (q: http.Query = {}) => http.listGoodsReceipts(q),
    get: (id: string) => http.getGoodsReceipt(id),
    cancel: (id: string, reason?: string | null) => http.cancelGoodsReceipt(id, reason),
  },
  supplierReturns: {
    list: (q: http.Query = {}) => http.listSupplierReturns(q),
    get: (id: string) => http.getSupplierReturn(id),
    create: (p: http.IssueSupplierReturnPayload) => http.createSupplierReturn(p),
    cancel: (id: string, reason?: string | null) => http.cancelSupplierReturn(id, reason),
  },
};

function mapReceipt(r: http.BackendGoodsReceipt): PurchaseReceiptView {
  return {
    id: r.id,
    purchaseId: r.purchaseOrderId,
    supplierId: '',
    operationId: '',
    actorId: r.receivedBy ?? '',
    actorName: r.receiverName ?? '',
    createdAt: r.createdAt ?? '',
    lines: (r.items ?? []).map((i) => ({
      lineId: i.purchaseOrderItemId,
      productId: i.sellableId,
      variantId: i.sellableType === 'variant' ? i.sellableId : undefined,
      quantity: i.qtyAccepted,
      ...(i.unitCost !== null && i.unitCost !== undefined ? { unitCost: i.unitCost } : {}),
    })),
  };
}

/** Local alias so the cost shim keeps its mock-inferred return without importing AdminProduct broadly. */
type AdminProductLike = Awaited<ReturnType<typeof mock.adminApplyPurchaseCost>> extends OperationResult<infer T> ? T : never;
