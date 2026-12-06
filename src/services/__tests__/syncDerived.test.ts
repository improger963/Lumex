import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../../store/authStore';
import { getDb, resetDbInstance } from '../db';
import * as mockApi from '../mockApi';
import { ensureSeeded } from '../seed';

const DAY_MS = 24 * 60 * 60 * 1000;

async function resetDatabase() {
  useAuthStore.getState().logout();
  await resetDbInstance();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('lumex_db');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
  if (typeof window !== 'undefined') {
    window.localStorage.clear();
    window.sessionStorage.clear();
  }
}

async function loginAsAdmin() {
  const res = await mockApi.login('admin@lumex.am', 'admin123');
  useAuthStore.getState().setAuth(res.user, res.token);
}

describe('derived data equals its source rows', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('dashboard KPIs match the products and orders tables', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const stats = await mockApi.adminGetStats(30);
    const settings = await mockApi.adminGetSettings();
    const threshold = settings.defaultLowStockThreshold ?? 3;

    const products = await mockApi.adminGetProducts({ page: 1, pageSize: 1000 });
    const expectedLowStock = products.items.filter(
      (p) => p.stock <= (p.lowStockThreshold ?? threshold),
    );
    expect(stats.products.total).toBe(products.total);
    expect(stats.products.active).toBe(
      products.items.filter((p) => p.active).length,
    );
    expect(stats.products.inactive).toBe(
      products.items.filter((p) => !p.active).length,
    );
    expect(stats.products.lowStock).toBe(expectedLowStock.length);

    const orders = await mockApi.adminGetOrders({ page: 1, pageSize: 1000 });
    const now = Date.now();
    const inWindow = orders.items.filter((o) => {
      const ms = new Date(o.createdAt).getTime();
      return Number.isFinite(ms) && ms >= now - 30 * DAY_MS && ms <= now;
    });
    const billable = inWindow.filter(
      (o) => o.status !== 'cancelled' && o.status !== 'returned',
    );
    expect(stats.orders30d).toBe(billable.length);
    expect(stats.revenue30d).toBe(
      billable.reduce((sum, o) => sum + o.total, 0),
    );
    expect(stats.aov).toBe(
      billable.length > 0 ? Math.round(stats.revenue30d / billable.length) : 0,
    );

    const db = await getDb();
    const reviews = await db.getAll('reviews');
    const callbacks = await db.getAll('callbacks');
    const outbox = await db.getAll('outbox');
    expect(stats.pendingReviews).toBe(
      reviews.filter((r) => r.status === 'pending').length,
    );
    expect(stats.pendingCallbacks).toBe(
      callbacks.filter((c) => c.status === 'pending').length,
    );
    expect(stats.queuedOutbox).toBe(
      outbox.filter((m) => m.status === 'queued').length,
    );
  });

  it('category and brand counts are derived from the live active catalog', async () => {
    await ensureSeeded();

    const catalog = await mockApi.getProducts({ page: 1, pageSize: 1000 });
    const categories = await mockApi.getCategories();
    const brands = await mockApi.getBrands();

    const categoryIds = new Set(categories.map((c) => c.id));
    const brandIds = new Set(brands.map((b) => b.id));
    expect(catalog.items.every((p) => categoryIds.has(p.categoryId))).toBe(true);
    expect(catalog.items.every((p) => brandIds.has(p.brandId))).toBe(true);

    const categoryCounts = new Map<string, number>();
    const brandCounts = new Map<string, number>();
    for (const product of catalog.items) {
      categoryCounts.set(
        product.categoryId,
        (categoryCounts.get(product.categoryId) ?? 0) + 1,
      );
      brandCounts.set(
        product.brandId,
        (brandCounts.get(product.brandId) ?? 0) + 1,
      );
    }
    const summedCategories = categories.reduce(
      (sum, cat) => sum + (categoryCounts.get(cat.id) ?? 0),
      0,
    );
    const summedBrands = brands.reduce(
      (sum, brand) => sum + (brandCounts.get(brand.id) ?? 0),
      0,
    );
    expect(summedCategories).toBe(catalog.total);
    expect(summedBrands).toBe(catalog.total);
  });

  it('every product rating average and count match its approved reviews', async () => {
    await ensureSeeded();

    const catalog = await mockApi.getProducts({ page: 1, pageSize: 1000 });
    const rated = catalog.items.filter((p) => (p.reviewCount ?? 0) > 0);
    expect(rated.length).toBeGreaterThan(0);

    for (const product of rated) {
      const reviews = await mockApi.getProductReviews(product.id);
      const approved = reviews.filter((r) => r.status === 'approved');
      const expectedAvg =
        approved.length > 0
          ? Math.round(
              (approved.reduce((sum, r) => sum + r.rating, 0) / approved.length) *
                10,
            ) / 10
          : 0;
      expect(product.reviewCount, product.sku).toBe(approved.length);
      expect(product.ratingAvg, product.sku).toBe(expectedAvg);
    }
  });

  it('moderating a review recomputes the live product rating', async () => {
    await ensureSeeded();
    const db = await getDb();
    const pending = (await db.getAll('reviews')).find(
      (r) => r.status === 'pending',
    );
    expect(pending).toBeDefined();
    if (!pending) return;

    const baseProduct = await db.get('products', pending.productId);
    expect(baseProduct).toBeDefined();
    if (!baseProduct) return;

    const baseRating = baseProduct.ratingAvg ?? 0;
    const baseCount = baseProduct.reviewCount ?? 0;

    await loginAsAdmin();
    await mockApi.adminModerateReview(pending.id, 'approved');
    const approvedProduct = await mockApi.getProduct(baseProduct.slug);
    expect(approvedProduct.reviewCount).toBe(baseCount + 1);
    const approvedRows = (
      await mockApi.getProductReviews(pending.productId)
    ).filter((r) => r.status === 'approved');
    const expectedAvg =
      Math.round(
        (approvedRows.reduce((sum, r) => sum + r.rating, 0) / approvedRows.length) *
          10,
      ) / 10;
    expect(approvedProduct.ratingAvg).toBe(expectedAvg);

    await mockApi.adminModerateReview(pending.id, 'hidden');
    const rejectedProduct = await mockApi.getProduct(baseProduct.slug);
    expect(rejectedProduct.reviewCount ?? 0).toBe(baseCount);
    expect(rejectedProduct.ratingAvg ?? 0).toBe(baseRating);
  });

  it('propagates the default low-stock threshold to lists, KPIs and facets', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const settings = await mockApi.adminGetSettings();
    const products = await mockApi.adminGetProducts({ page: 1, pageSize: 1000 });
    const lowStockAt = (threshold: number) =>
      products.items.filter(
        (p) => p.stock <= (p.lowStockThreshold ?? threshold),
      );

    const originalThreshold = settings.defaultLowStockThreshold ?? 3;
    const before = lowStockAt(originalThreshold).length;
    expect((await mockApi.adminGetStats(30)).products.lowStock).toBe(before);

    await mockApi.adminUpdateSettings({
      ...settings,
      defaultLowStockThreshold: 1,
      expectedVersion: settings.version,
    });

    const expectedAtOne = lowStockAt(1);
    const statsAfter = await mockApi.adminGetStats(30);
    expect(statsAfter.products.lowStock).toBe(expectedAtOne.length);

    const lowFacet = await mockApi.getProducts({
      page: 1,
      pageSize: 1000,
      stock: 'low',
    });
    const expectedPublic = products.items.filter(
      (p) => p.active && p.stock <= (p.lowStockThreshold ?? 1),
    );
    expect(lowFacet.total).toBe(expectedPublic.length);
  });
});
