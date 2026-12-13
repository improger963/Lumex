import { computeDiscountedPrice, computeSellingPrice, computeRawDiscountedPrice, roundTo10 } from '../lib/pricing';
import { canViewCostPrice } from '../lib/permissions';
import { productFormSchema } from '../lib/validation';
import { assertExpectedVersion, buildStockMovementEntry, nextVersion, requireAuthorizedSession, toAdminProduct } from './mockApiCore';
import { processBackInStockRestock } from './mockApiCommunication';
import { ApiError, type Product, type ProductBulkPatch, type ProductOperationRequest, type ProductOperationResult } from './types';

export async function adminSuggestProductSku(): Promise<string> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  const products = await db.getAll('products');
  const used = new Set(products.map((p) => p.sku.trim().toUpperCase()));
  let code = products.reduce((max, p) => Math.max(max, p.internalCode + 1), 1000);
  while (used.has(`LX-${code}`)) code++;
  return `LX-${code}`;
}

/** The same publication requirements apply to the editor and quick actions. */
export function assertProductPublishable(product: Product): void {
  if (!product.active) return;
  const result = productFormSchema.safeParse({
    ...product,
    originalPrice: product.originalPrice ?? product.price,
    discountType: product.discount?.type ?? 'none',
    discountValue: product.discount?.value,
    discountStartsAt: product.discount?.startsAt ?? '',
    discountEndsAt: product.discount?.endsAt ?? '',
    discountActive: product.discount?.active ?? true,
  });
  if (product.archivedAt || !result.success) {
    throw new ApiError(400, 'PRODUCT_INCOMPLETE', 'Complete required fields before publishing');
  }
}

/** Shared by legacy bulk updates and the preview/confirm workflow. */
export function applyProductBulkPatch(prod: Product, patch: ProductBulkPatch, now: number): Product {
  const next: Product = { ...prod, version: nextVersion(prod.version) };
  if (patch.categoryId !== undefined) next.categoryId = patch.categoryId;
  if (patch.brandId !== undefined) next.brandId = patch.brandId;
  if (patch.active !== undefined) next.active = patch.active;
  if (patch.stock !== undefined) {
    if (!Number.isSafeInteger(patch.stock) || patch.stock < 0) throw new ApiError(400, 'INVALID_STOCK', 'Stock must be a nonnegative integer');
    next.stock = patch.stock;
  }
  if (patch.archived !== undefined) {
    next.active = false;
    if (patch.archived) next.archivedAt = prod.archivedAt ?? new Date(now).toISOString();
    else delete next.archivedAt;
  }
  if (patch.availabilityType !== undefined) {
    if (!['in_stock', 'on_order', 'out_of_stock', 'discontinued'].includes(patch.availabilityType)) throw new ApiError(400, 'INVALID_DELIVERY', 'Invalid availability');
    next.availabilityType = patch.availabilityType;
  }
  if (patch.pickupReady !== undefined) next.pickupReady = patch.pickupReady;
  if (patch.leadTimeDays === null) delete next.leadTimeDays;
  else if (patch.leadTimeDays) {
    const { min, max } = patch.leadTimeDays;
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 0 || max < min || max > 365) throw new ApiError(400, 'INVALID_DELIVERY', 'Invalid lead time');
    next.leadTimeDays = { min, max };
  }
  if (patch.handlingDays === null) delete next.handlingDays;
  else if (patch.handlingDays !== undefined) {
    if (!Number.isSafeInteger(patch.handlingDays) || patch.handlingDays < 0 || patch.handlingDays > 60) throw new ApiError(400, 'INVALID_DELIVERY', 'Invalid handling time');
    next.handlingDays = patch.handlingDays;
  }
  if (patch.markupPercent !== undefined) {
    if (!Number.isFinite(patch.markupPercent) || patch.markupPercent < 0 || patch.markupPercent > 500) throw new ApiError(400, 'INVALID_MARKUP', 'Invalid markup');
    next.markupPercent = patch.markupPercent;
    const base = computeSellingPrice(prod.cost, patch.markupPercent);
    next.price = prod.discount ? computeDiscountedPrice(base, prod.discount, now).price : base;
    if (prod.discount) next.originalPrice = base;
    else delete next.originalPrice;
  }
  if (patch.price !== undefined) {
    if (!Number.isFinite(patch.price) || patch.price < 10) throw new ApiError(400, 'INVALID_PRICE', 'Price must be at least 10 AMD');
    next.price = roundTo10(patch.price);
    delete next.originalPrice;
    delete next.discount;
  } else if (patch.discount === null) {
    next.price = prod.originalPrice ?? prod.price;
    delete next.discount;
    delete next.originalPrice;
  } else if (patch.discount) {
    const base = next.originalPrice ?? next.price;
    const discount = patch.discount;
    const start = discount.startsAt ? Date.parse(discount.startsAt) : undefined;
    const end = discount.endsAt ? Date.parse(discount.endsAt) : undefined;
    if (!['percent', 'fixed'].includes(discount.type) || !Number.isFinite(discount.value) || discount.value <= 0 ||
      (discount.type === 'percent' && discount.value >= 100) ||
      (start !== undefined && !Number.isFinite(start)) || (end !== undefined && !Number.isFinite(end)) ||
      (start !== undefined && end !== undefined && end <= start) || computeRawDiscountedPrice(base, discount) <= 0) {
      throw new ApiError(400, 'INVALID_DISCOUNT', 'Invalid discount');
    }
    next.originalPrice = base;
    next.discount = discount;
    next.price = computeDiscountedPrice(base, discount, now).price;
  }
  if (next.archivedAt) next.active = false;
  if (patch.active === true) assertProductPublishable({ ...next, active: true });
  return next;
}

/**
 * Preview and commit use the same transformation. Each confirmed row carries a
 * version and durable receipt. A retry cannot reapply stock or create a second
 * copy, including after a lost response or a second tab using the same request.
 */
export async function adminRunProductOperation(
  request: ProductOperationRequest,
  preview = true,
): Promise<ProductOperationResult[]> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  if (!/^[a-zA-Z0-9_-]{8,100}$/.test(request.operationId) || request.ids.length > 1000) {
    throw new ApiError(400, 'INVALID_OPERATION', 'Invalid product operation');
  }
  const { operation } = request;
  if (operation.kind === 'update' && operation.patch.markupPercent !== undefined && !canViewCostPrice(user.role)) {
    throw new ApiError(403, 'FORBIDDEN', 'Cost access required');
  }
  const promoRules = await db.getAll('promoRules');
  const now = Date.now();
  const project = (p: Product) => toAdminProduct(p, now, promoRules, canViewCostPrice(user.role));
  const results: ProductOperationResult[] = [];
  const restocks: { before: Product; after: Product }[] = [];
  const stores = ['products', 'meta', 'stockMovements', 'auditLogs', 'orders', 'categories', 'brands', 'purchases'] as const;
  const tx = preview ? db.transaction(stores, 'readonly') : db.transaction(stores, 'readwrite');
  const store = tx.objectStore('products');
  const fingerprint = JSON.stringify(operation);
  const previewCopies: Product[] = [];
  try {
    for (const id of new Set(request.ids)) {
      const receiptKey = `product-operation:${user.id}:${request.operationId}:${id}`;
      const receipt = await tx.objectStore('meta').get(receiptKey);
      if (!preview && typeof receipt?.value === 'string') {
        const saved = JSON.parse(receipt.value) as { fingerprint: string; before: Product; after?: Product };
        if (saved.fingerprint !== fingerprint) {
          results.push({ id, errorCode: 'OPERATION_REUSED' });
        } else {
          results.push({ id, before: project(saved.before), after: saved.after ? project(saved.after) : undefined, replayed: true });
        }
        continue;
      }
      const before = await store.get(id);
      if (!before) { results.push({ id, errorCode: 'NOT_FOUND' }); continue; }
      let after: Product | undefined;
      let nextCode: number | undefined;
      try {
        if (!preview) {
          const version = request.expectedVersions?.[id];
          if (!Number.isSafeInteger(version)) throw new ApiError(409, 'VERSION_CONFLICT', 'Preview the product again');
          assertExpectedVersion(before, version);
        }
        if (operation.kind === 'update') {
          const { patch } = operation;
          if (patch.categoryId !== undefined && !(await tx.objectStore('categories').get(patch.categoryId))) throw new ApiError(400, 'INVALID_CATEGORY', 'Category not found');
          if (patch.brandId !== undefined && !(await tx.objectStore('brands').get(patch.brandId))) throw new ApiError(400, 'INVALID_BRAND', 'Brand not found');
          after = applyProductBulkPatch(before, patch, now);
        } else if (operation.kind === 'duplicate') {
          const all = [...await store.getAll(), ...previewCopies];
          const meta = await tx.objectStore('meta').get('nextInternalCode');
          nextCode = Math.max(typeof meta?.value === 'number' ? meta.value : 1000, ...all.map((p) => p.internalCode + 1));
          const suffix = `${request.operationId}-${before.internalCode}`;
          let sku = `${before.sku}-${suffix}`;
          let slug = `${before.slug}-copy-${suffix.toLowerCase().replace(/_/g, '-')}`;
          while (all.some((p) => p.sku.toLowerCase() === sku.toLowerCase() || p.slug === slug)) { sku += '-1'; slug += '-1'; }
          after = { ...before, id: `prod-copy-${suffix}`, sku, slug, internalCode: nextCode, active: false, stock: 0, barcode: undefined, archivedAt: undefined, ratingAvg: 0, reviewCount: 0, version: 1, createdAt: new Date(now).toISOString(),
            variants: before.variants?.map((v, index) => ({ ...v, id: `variant-${suffix}-${index}`, stock: 0 })),
          };
          if (await store.get(after.id)) throw new ApiError(409, 'OPERATION_REUSED', 'Duplicate identity exists');
          if (preview) previewCopies.push(after);
        } else if (operation.kind === 'delete') {
          if ((await tx.objectStore('purchases').getAll()).some((purchase) => purchase.lines.some((line) => line.productId === id))) {
            throw new ApiError(409, 'PRODUCT_RETAIL_HISTORY', 'Archive products with purchasing history');
          }
          const orders = await tx.objectStore('orders').getAll();
          if (orders.some((order) => order.items.some((item) => item.productId === id))) throw new ApiError(409, 'PRODUCT_HAS_ORDERS', 'Archive products with order history');
        } else throw new ApiError(400, 'INVALID_OPERATION', 'Unknown operation');
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        results.push({ id, before: project(before), errorCode: error.code });
        continue;
      }
      if (!preview && tx.mode === 'readwrite') {
        const writableProducts = tx.objectStore('products');
        if (after) await writableProducts.put(after);
        else {
          await tx.objectStore('meta').put({ key: `deleted-product:${id}`, value: JSON.stringify({ product: before, actorId: user.id }) });
          await writableProducts.delete(id);
        }
        if (nextCode !== undefined) await tx.objectStore('meta').put({ key: 'nextInternalCode', value: nextCode + 1 });
        if (after && operation.kind === 'update' && before.stock !== after.stock) {
          await tx.objectStore('stockMovements').put(buildStockMovementEntry({ product: before, delta: after.stock - before.stock, previousStock: before.stock, nextStock: after.stock, reason: 'correction', actorId: user.id, actorName: user.name, note: `Product operation ${request.operationId}` }));
          restocks.push({ before, after });
        }
        await tx.objectStore('auditLogs').put({ id: receiptKey, actorId: user.id, actorName: user.name, actorRole: user.role, action: `product_${operation.kind}`, entityType: 'product', entityId: after?.id ?? id, summary: `${operation.kind}: ${before.sku}`, before, after, createdAt: new Date(now).toISOString() });
        await tx.objectStore('meta').put({ key: receiptKey, value: JSON.stringify({ fingerprint, before, after }) });
      }
      results.push({ id, before: project(before), after: after ? project(after) : undefined });
    }
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be aborted. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
  for (const { before, after } of restocks) {
    // A notification failure must not misreport a committed inventory operation.
    await processBackInStockRestock(db, after, before.stock, after.stock, user).catch(() => undefined);
  }
  return results;
}
