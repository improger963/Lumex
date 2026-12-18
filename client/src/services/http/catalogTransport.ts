import * as mock from '../mockApi';
import type { BestSellerResult, CoPurchaseResult } from '../mockApi';
import { ApiError } from '../types';
import type {
  AdminProduct,
  Brand,
  CsvImportValidationResult,
  GetProductsParams,
  Paginated,
  Product,
  ProductBulkPatch,
  ProductOperationRequest,
  ProductOperationResult,
  ProductPayload,
  PublicProduct,
  SearchSuggestions,
  SitemapEntry,
} from '../types';
import * as catalog from './catalog';
import { getApiTransport } from './client';

/**
 * Transport selector for the product catalog (V10 §1).
 *
 * Two explicit modes, never blended:
 *
 * - `VITE_API_TRANSPORT=mock` (default): the IndexedDB demo catalogue keeps
 *   running exactly as before. Every method here delegates to `mockApi`, which
 *   is the isolated demo authority.
 *
 * - `VITE_API_TRANSPORT=http`: every call goes to `/api/v1` through the catalog
 *   transport and a failing backend call is surfaced UNCHANGED. There is
 *   deliberately **no fallback to mock products, stock, prices or images**: an
 *   unreachable server must never silently present demo merchandise (§6).
 *
 * Admin image handling lives here rather than in the mapper because the backend
 * stores images as real `product_images` media records: a create/update that
 * carries an `images` array persists the product first, then attaches each
 * desired image through the media endpoint (uploading a data URL, re-linking an
 * already-stored asset). The demo writer stores the array directly, so the same
 * call site works in both modes.
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

/** Guard for methods that only exist against the backend. */
function backendOnly<T>(what: string): Promise<T> {
  return Promise.reject(
    new ApiError(
      mode() === 'http' ? 500 : 501,
      'NOT_IMPLEMENTED',
      mode() === 'http'
        ? `${what} reached the backend unexpectedly`
        : `${what} requires VITE_API_TRANSPORT=http`,
    ),
  );
}

/**
 * Persist a product's image list as real media records after the row exists.
 * Only runs when the caller actually sent `images`, so an edit that omits the
 * field never wipes the gallery that is already stored.
 */
async function syncImagesIfPresent(id: string, payload: { images?: string[] }): Promise<void> {
  if (payload.images !== undefined) {
    await catalog.syncProductImages(id, payload.images);
  }
}

export const catalogTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---- Public reads (§1) --------------------------------------------------

  getProducts(params: GetProductsParams = {}): Promise<Paginated<PublicProduct>> {
    if (mode() === 'http') return catalog.fetchProducts(params);
    return mock.getProducts(params);
  },

  getProduct(
    slug: string,
    options?: { allowInactivePreview?: boolean },
  ): Promise<PublicProduct> {
    // The public catalog only ever answers published rows; a staff preview of a
    // draft goes through the admin projection, never a weakened public route.
    if (mode() === 'http') return catalog.fetchProduct(slug);
    void options;
    return mock.getProduct(slug, options);
  },

  getProductsByIds(ids: string[], activeOnly = false): Promise<PublicProduct[]> {
    if (mode() === 'http') return catalog.fetchProductsByIds(ids, activeOnly);
    return mock.getProductsByIds(ids, activeOnly);
  },

  getSearchSuggestions(query: string): Promise<SearchSuggestions> {
    if (mode() === 'http') return catalog.fetchSearchSuggestions(query);
    return mock.getSearchSuggestions(query);
  },

  getBrands(): Promise<Brand[]> {
    if (mode() === 'http') return catalog.fetchBrands();
    return mock.getBrands();
  },

  getRelatedProducts(productId: string, limit = 4): Promise<PublicProduct[]> {
    if (mode() === 'http') return catalog.fetchRelatedProducts(productId, limit);
    return mock.getRelatedProducts(productId, limit);
  },

  getFrequentlyBoughtTogether(productId: string, limit = 3): Promise<CoPurchaseResult> {
    if (mode() === 'http') return catalog.fetchCoPurchased(productId, limit);
    return mock.getFrequentlyBoughtTogether(productId, limit);
  },

  getBestSellerProducts(limit = 8): Promise<BestSellerResult> {
    if (mode() === 'http') return catalog.fetchBestSellers(limit);
    return mock.getBestSellerProducts(limit);
  },

  // ---- Sitemap (statically generated; no backend consumer) ----------------
  // The storefront sitemap is produced by `scripts/generate-sitemap.mjs` from
  // the published catalog, so this read keeps its demo source in both modes.
  getSitemapEntries(): Promise<SitemapEntry[]> {
    return mock.getSitemapEntries();
  },

  // ---- Admin reads (§4) ---------------------------------------------------

  adminGetProducts(params: GetProductsParams = {}): Promise<Paginated<AdminProduct>> {
    if (mode() === 'http') return catalog.adminFetchProducts(params);
    return mock.adminGetProducts(params);
  },

  adminGetProduct(id: string): Promise<AdminProduct> {
    if (mode() === 'http') return catalog.adminFetchProduct(id);
    return mock.adminGetProduct(id);
  },

  // ---- Admin writes (§1/§4) -----------------------------------------------

  async adminCreateProduct(payload: ProductPayload): Promise<AdminProduct> {
    if (mode() === 'http') {
      const created = await catalog.adminCreateProduct(payload);
      await syncImagesIfPresent(created.id, payload);
      return catalog.adminFetchProduct(created.id);
    }
    return mock.adminCreateProduct(payload);
  },

  async adminUpdateProduct(id: string, payload: Partial<ProductPayload>): Promise<AdminProduct> {
    if (mode() === 'http') {
      const updated = await catalog.adminUpdateProduct(id, payload);
      await syncImagesIfPresent(id, payload);
      return catalog.adminFetchProduct(id);
    }
    return mock.adminUpdateProduct(id, payload);
  },

  /**
   * The catalog has no hard delete: `archived` is the terminal lifecycle state,
   * so an order line can never lose the product it references. The directory's
   * delete action is an archive, and saying so is more honest than pretending a
   * row was destroyed.
   */
  async adminDeleteProduct(id: string): Promise<void> {
    if (mode() === 'http') return catalog.adminDeleteProduct(id);
    return mock.adminDeleteProduct(id);
  },

  async adminToggleProduct(id: string): Promise<AdminProduct> {
    if (mode() === 'http') return catalog.adminToggleProduct(id);
    return mock.adminToggleProduct(id);
  },

  async adminBulkToggleProducts(ids: string[], active: boolean): Promise<AdminProduct[]> {
    if (mode() === 'http') return catalog.adminBulkToggleProducts(ids, active);
    return mock.adminBulkToggleProducts(ids, active);
  },

  async adminBulkDeleteProducts(ids: string[]): Promise<void> {
    if (mode() === 'http') return catalog.adminBulkDeleteProducts(ids);
    return mock.adminBulkDeleteProducts(ids);
  },

  async adminRestoreProducts(products: Product[]): Promise<AdminProduct[]> {
    if (mode() === 'http') return catalog.adminRestoreProducts(products);
    return mock.adminRestoreProducts(products);
  },

  async adminDuplicateProduct(id: string): Promise<AdminProduct> {
    if (mode() === 'http') return catalog.adminDuplicateProduct(id);
    return mock.adminDuplicateProduct(id);
  },

  async adminRunProductOperation(
    request: ProductOperationRequest,
    preview = true,
  ): Promise<ProductOperationResult[]> {
    if (mode() === 'http') return catalog.adminRunProductOperation(request, preview);
    return mock.adminRunProductOperation(request, preview);
  },

  /**
   * Bulk markup. Markup is cost-relative and cost is confidential, so each
   * product is repriced from its own authoritative cost through the same audited
   * single-product write the UI would run by hand. A product whose cost is
   * masked is refused rather than guessed (§6).
   */
  async adminBulkUpdateMarkup(ids: string[], markupPercent: number): Promise<AdminProduct[]> {
    if (mode() === 'http') {
      const out: AdminProduct[] = [];
      for (const id of ids) {
        const before = await catalog.adminFetchProduct(id);
        if (typeof before.cost !== 'number' || before.cost <= 0) {
          throw new ApiError(403, 'FORBIDDEN', 'Markup changes require the cost price');
        }
        out.push(
          await catalog.adminUpdateProduct(id, {
            price: Math.round(before.cost * (1 + markupPercent / 100) * 100) / 100,
          }),
        );
      }
      return out;
    }
    return mock.adminBulkUpdateMarkup(ids, markupPercent);
  },

  /**
   * Bulk patch. Only the fields the catalog engine owns are written here; stock
   * belongs to the inventory engine, discounts to the promotion engine and the
   * delivery promises to the delivery engine. Writing them onto a product row
   * would duplicate logic the backend already owns, so a patch carrying them is
   * refused loudly rather than approximated (§2).
   */
  async adminBulkUpdateProducts(
    ids: string[],
    patch: ProductBulkPatch,
  ): Promise<AdminProduct[]> {
    if (mode() === 'http') return catalog.adminPatchProducts(ids, patch);
    return mock.adminBulkUpdateProducts(ids, patch);
  },

  // ---- Import (§1) — explicitly disabled in backend mode ------------------
  // The backend import is a queued, asynchronous job (202 + a poll handle), not
  // the synchronous `AdminProduct[]` the demo writer returns, and no admin screen
  // consumes it yet. In http mode it is refused loudly rather than silently
  // writing demo products the server knows nothing about (§6/§8).
  adminImportProductsCsv(rows: ProductPayload[]): Promise<AdminProduct[]> {
    if (mode() === 'http') {
      return backendOnly<AdminProduct[]>('Catalog CSV import');
    }
    return mock.adminImportProductsCsv(rows);
  },

  adminValidateProductsCsv(rows: Record<string, string>[]): Promise<CsvImportValidationResult> {
    if (mode() === 'http') {
      return backendOnly<CsvImportValidationResult>('Catalog CSV validation');
    }
    return mock.adminValidateProductsCsv(rows);
  },
};