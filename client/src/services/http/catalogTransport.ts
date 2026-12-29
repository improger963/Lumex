import { ApiError } from '../types';
import type {
  AdminProduct,
  BestSellerResult,
  Brand,
  CatalogFacetScope,
  CatalogFacets,
  CoPurchaseResult,
  CsvImportValidationResult,
  GetProductsParams,
  Paginated,
  Product,
  ProductBulkPatch,
  ProductOperationRequest,
  ProductOperationResult,
  ProductPayload,
  ProductVariant,
  ProductVariantPayload,
  PublicProduct,
  SearchSuggestions,
} from '../types';
import * as catalog from './catalog';

/**
 * HTTP transport for the product catalog (V10 §1).
 *
 * Every call goes to `/api/v1` and a failing backend call is surfaced UNCHANGED.
 * There is deliberately **no fallback to mock products, stock, prices or
 * images**: an unreachable server must never silently present demo merchandise
 * (§6).
 *
 * Admin image handling lives here rather than in the mapper because the backend
 * stores images as real `product_images` media records: a create/update that
 * carries an `images` array persists the product first, then attaches each
 * desired image through the media endpoint (uploading a data URL, re-linking an
 * already-stored asset).
 */

/**
 * Persist a product's image list as real media records after the row exists.
 * Only runs when the caller actually sent `images`, so an edit that omits the
 * field never wipes the gallery that is already stored.
 */
async function syncImagesIfPresent(id: string, payload: { images?: string[] }): Promise<string[] | undefined> {
  if (payload.images !== undefined) {
    return catalog.syncProductImages(id, payload.images);
  }
}

export const catalogTransport = {
  // ---- Public reads (§1) --------------------------------------------------

  getProducts(params: GetProductsParams = {}): Promise<Paginated<PublicProduct>> {
    return catalog.fetchProducts(params);
  },

  getProduct(
    slug: string,
    options?: { allowInactivePreview?: boolean },
  ): Promise<PublicProduct> {
    // The public catalog only ever answers published rows; a staff preview of a
    // draft goes through the admin projection, never a weakened public route.
    return options?.allowInactivePreview ? catalog.adminPreviewProduct(slug) : catalog.fetchProduct(slug);
  },

  getProductsByIds(ids: string[], activeOnly = false): Promise<PublicProduct[]> {
    return catalog.fetchProductsByIds(ids, activeOnly);
  },

  getSellables(items: string[]): Promise<PublicProduct[]> {
    return catalog.fetchSellables(items);
  },

  getSearchSuggestions(query: string): Promise<SearchSuggestions> {
    return catalog.fetchSearchSuggestions(query);
  },

  getBrands(): Promise<Brand[]> {
    return catalog.fetchBrands();
  },

  getCatalogFacets(scope: CatalogFacetScope = {}): Promise<CatalogFacets> {
    return catalog.fetchCatalogFacets(scope);
  },

  getRelatedProducts(productId: string, limit = 4): Promise<PublicProduct[]> {
    return catalog.fetchRelatedProducts(productId, limit);
  },

  getFrequentlyBoughtTogether(productId: string, limit = 3): Promise<CoPurchaseResult> {
    return catalog.fetchCoPurchased(productId, limit);
  },

  getBestSellerProducts(limit = 8): Promise<BestSellerResult> {
    return catalog.fetchBestSellers(limit);
  },

  // ---- Admin reads (§4) ---------------------------------------------------

  adminGetProducts(params: GetProductsParams = {}): Promise<Paginated<AdminProduct>> {
    return catalog.adminFetchProducts(params);
  },

  adminGetProduct(id: string): Promise<AdminProduct> {
    return catalog.adminFetchProduct(id);
  },

  // ---- Admin writes (§1/§4) -----------------------------------------------

  async adminCreateProduct(payload: ProductPayload): Promise<AdminProduct> {
    const created = await catalog.adminCreateProduct(payload);
    let images: string[] | undefined = payload.images;
    try {
      images = await syncImagesIfPresent(created.id, payload);
      return await catalog.adminFetchProduct(created.id);
    } catch (error) {
      throw new ApiError(error instanceof ApiError ? error.status : 0, 'PRODUCT_SAVE_PARTIAL',
        error instanceof Error ? error.message : 'Product saved; media synchronization failed',
        { images, ...(error instanceof ApiError ? error.details : {}), productId: created.id, version: created.version });
    }
  },

  async adminUpdateProduct(id: string, payload: Partial<ProductPayload>): Promise<AdminProduct> {
    const updated = await catalog.adminUpdateProduct(id, payload);
    let images: string[] | undefined = payload.images;
    try {
      images = await syncImagesIfPresent(id, payload);
      return await catalog.adminFetchProduct(id);
    } catch (error) {
      throw new ApiError(error instanceof ApiError ? error.status : 0, 'PRODUCT_SAVE_PARTIAL',
        error instanceof Error ? error.message : 'Product saved; media synchronization failed',
        { images, ...(error instanceof ApiError ? error.details : {}), productId: id, version: updated.version });
    }
  },

  /**
   * The catalog has no hard delete: `archived` is the terminal lifecycle state,
   * so an order line can never lose the product it references. The directory's
   * delete action is an archive, and saying so is more honest than pretending a
   * row was destroyed.
   */
  async adminDeleteProduct(id: string): Promise<void> {
    return catalog.adminDeleteProduct(id);
  },

  async adminToggleProduct(id: string): Promise<AdminProduct> {
    return catalog.adminToggleProduct(id);
  },

  async adminBulkToggleProducts(ids: string[], active: boolean): Promise<AdminProduct[]> {
    return catalog.adminBulkToggleProducts(ids, active);
  },

  async adminBulkDeleteProducts(ids: string[]): Promise<void> {
    return catalog.adminBulkDeleteProducts(ids);
  },

  async adminRestoreProducts(products: Product[]): Promise<AdminProduct[]> {
    return catalog.adminRestoreProducts(products);
  },

  async adminDuplicateProduct(id: string): Promise<AdminProduct> {
    return catalog.adminDuplicateProduct(id);
  },

  async adminRunProductOperation(
    request: ProductOperationRequest,
    preview = true,
  ): Promise<ProductOperationResult[]> {
    return catalog.adminRunProductOperation(request, preview);
  },

  // ---- Variants (§11) ------------------------------------------------------
  // The existing ProductVariant architecture: one sellable identity per
  // attribute combination, priced as a delta off the product's base price.

  adminGetVariants(productId: string): Promise<ProductVariant[]> {
    return catalog.adminFetchVariants(productId);
  },

  adminCreateVariant(
    productId: string,
    payload: ProductVariantPayload,
    basePrice: number,
  ): Promise<ProductVariant> {
    return catalog.adminCreateVariant(productId, payload, basePrice);
  },

  adminUpdateVariant(
    productId: string,
    variantId: string,
    payload: ProductVariantPayload,
    basePrice: number,
  ): Promise<ProductVariant> {
    return catalog.adminUpdateVariant(productId, variantId, payload, basePrice);
  },

  async adminDeleteVariant(productId: string, variantId: string): Promise<void> {
    await catalog.adminDeleteVariant(productId, variantId);
  },

  /** Persist one variant's image selection as tagged media records. */
  adminSaveVariantImages(productId: string, variantId: string, desired: string[]): Promise<string[]> {
    return catalog.syncVariantImages(productId, variantId, desired);
  },

  /**
   * Bulk markup. Markup is cost-relative and cost is confidential, so each
   * product is repriced from its own authoritative cost through the same audited
   * single-product write the UI would run by hand. A product whose cost is
   * masked is refused rather than guessed (§6).
   */
  async adminBulkUpdateMarkup(ids: string[], markupPercent: number): Promise<AdminProduct[]> {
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
    return catalog.adminPatchProducts(ids, patch);
  },

  // ---- Import (§1) — queued server job, no synchronous screen consumer -----
  // The backend import is a queued, asynchronous job (202 + a poll handle), not
  // the synchronous `AdminProduct[]` the old demo writer returned. It is refused
  // loudly rather than silently writing products the server knows nothing about
  // (§6/§8).
  adminImportProductsCsv(_rows: ProductPayload[]): Promise<AdminProduct[]> {
    void _rows;

    return Promise.reject(
      new ApiError(501, 'NOT_IMPLEMENTED', 'Catalog CSV import requires the queued server job'),
    );
  },

  adminValidateProductsCsv(
    _rows: Record<string, string>[],
  ): Promise<CsvImportValidationResult> {
    void _rows;

    return Promise.reject(
      new ApiError(501, 'NOT_IMPLEMENTED', 'Catalog CSV validation requires the queued server job'),
    );
  },
};
