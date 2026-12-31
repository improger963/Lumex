import { ApiError } from '../types';
import type {
  AdminProduct,
  BestSellerResult,
  Brand,
  CatalogFacetScope,
  CatalogFacets,
  CoPurchaseResult,
  ConversionPreview,
  ConversionResult,
  CsvImportRowError,
  CsvImportValidationResult,
  GetProductsParams,
  Paginated,
  ParentCandidate,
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

  // ---- Unified creation: parent picker + conversion (§2/§5) -----------------
  // Both reuse the existing admin directory and the existing variant action; no
  // second catalog read model is introduced.

  adminSearchParents(
    q: string,
    options?: { excludeProductId?: string; page?: number; pageSize?: number },
  ): Promise<Paginated<ParentCandidate>> {
    return catalog.adminSearchParents(q, options);
  },

  adminPreviewConversion(
    productId: string,
    parentProductId: string,
    confirmCategoryChange?: boolean,
  ): Promise<ConversionPreview> {
    return catalog.adminPreviewConversion(productId, parentProductId, confirmCategoryChange);
  },

  adminConvertProductToVariant(
    productId: string,
    parentProductId: string,
    confirmCategoryChange?: boolean,
  ): Promise<ConversionResult> {
    return catalog.adminConvertProductToVariant(productId, parentProductId, confirmCategoryChange);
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

  // ---- Import (§19) — queued server job, no synchronous screen consumer -----
  // Both verbs talk to the real asynchronous backend: validate = a dry-run upload
  // (rows land in a `preview` import and are polled back), import = a live upload
  // the Redis `imports` queue applies in bounded batches. The old demo writer that
  // fabricated `AdminProduct[]` locally is gone (§6/§8).

  /**
   * Dry-run a CSV/JSON upload against the queued importer and map the returned
   * rows into the preview shape the import table renders. Valid rows become
   * minimal `ProductPayload`s (sku/name/price/cost) so the existing per-row
   * finance warnings keep working; every invalid row surfaces its server error.
   */
  async adminValidateProductsCsv(
    file: File,
    onTick?: (progress: { processed: number; total: number }) => void,
  ): Promise<CsvImportValidationResult> {
    const started = await catalog.adminUploadImport(file, { mode: 'create', dryRun: true });
    const done = await catalog.adminPollImport(started.id, {
      onTick: (i) => onTick?.({ processed: i.processedRows, total: i.totalRows }),
    });

    if (done.status === 'failed') {
      const reason = (done.summary as { reason?: string } | null)?.reason;
      throw new ApiError(422, 'IMPORT_FAILED', reason ?? 'Import preview failed');
    }

    const rows = done.rows ?? [];
    const validRows: ProductPayload[] = [];
    const errors: CsvImportRowError[] = [];
    for (const r of rows) {
      if (r.status === 'invalid') {
        errors.push({
          rowNumber: r.rowNumber,
          sku: r.sku ?? undefined,
          messageKey: (r.errors ?? [])[0] ?? 'catalog.errors.INVALID_ATTRIBUTE_VALUE',
        });
        continue;
      }
      const f = (r.fields ?? {}) as Record<string, unknown>;
      validRows.push({
        sku: typeof f.sku === 'string' ? f.sku : r.sku ?? undefined,
        name: {
          hy: typeof f.nameHy === 'string' ? f.nameHy : undefined,
          ru: typeof f.nameRu === 'string' ? f.nameRu : undefined,
        },
        price: typeof f.price === 'number' ? f.price : undefined,
        cost: typeof f.cost === 'number' ? f.cost : undefined,
      } as ProductPayload);
    }

    return { validRows, errors, totalRows: done.totalRows };
  },

  /**
   * Apply a CSV/JSON upload for real and wait for the queued batches to settle.
   * Returns the authoritative per-import counts the server recorded — not a
   * locally fabricated product list.
   */
  async adminImportProductsCsv(
    file: File,
    mode: 'create' | 'update' | 'upsert' = 'create',
    onTick?: (progress: { processed: number; total: number }) => void,
  ): Promise<{ id: string; created: number; updated: number; failed: number; total: number }> {
    const started = await catalog.adminUploadImport(file, { mode, dryRun: false });
    const done = await catalog.adminPollImport(started.id, {
      onTick: (i) => onTick?.({ processed: i.processedRows, total: i.totalRows }),
    });

    if (done.status === 'failed') {
      const reason = (done.summary as { reason?: string } | null)?.reason;
      throw new ApiError(422, 'IMPORT_FAILED', reason ?? 'Import failed');
    }

    return {
      id: done.id,
      created: done.createdRows,
      updated: done.updatedRows,
      failed: done.failedRows,
      total: done.totalRows,
    };
  },

  // ---- TAB.am ingestion — a second, source-scoped ingest over the same import ----
  // The category scan runs as a queued job that lands candidate rows in an
  // `awaiting_approval` import; approval is create-only and revalidated server-
  // side. Nothing here fabricates products locally (§6).

  /** Open a bounded TAB.am category scan and return the poll handle import. */
  adminStartTabAm(body: {
    categoryUrl: string;
    categoryId?: number;
    brandMap?: Record<string, string>;
  }): Promise<catalog.BackendImport> {
    return catalog.adminStartTabAm(body);
  },

  /** Poll a TAB.am import (with candidate rows once it reaches approval). */
  adminGetTabAmImport(id: string): Promise<catalog.BackendImport> {
    return catalog.adminGetImport(id);
  },

  /** Private staging dataset counters loaded by lumex:tabam:stage. */
  adminTabAmStagingStatus(): Promise<catalog.TabAmStagingStatus> {
    return catalog.adminTabAmStagingStatus();
  },

  /** Server-paginated staged product table — renders from local data only. */
  adminTabAmStagingRows(query: catalog.TabAmStagingRowsQuery = {}): Promise<catalog.TabAmStagingRowsResult> {
    return catalog.adminTabAmStagingRows(query);
  },

  /** Start/stop the durable product-URL reconciliation walk. */
  adminTabAmReconcile(body: { action: 'start' | 'cancel' }): Promise<catalog.TabAmReconcileSnapshot> {
    return catalog.adminTabAmReconcile(body);
  },

  /** Prepare an explicit operator selection for review (no catalog write). */
  adminTabAmPrepare(body: { ids: number[] }): Promise<{
    rows: Array<Record<string, unknown>>;
    prepared: number;
    run: string;
  }> {
    return catalog.adminTabAmPrepare(body);
  },

  /** Start/continue the resumable staging run (groups of ten). */
  adminStartTabAmStaging(body?: { section?: string }): Promise<catalog.BackendImport> {
    return catalog.adminStartTabAmStaging(body);
  },

  /** Queued single-product preview of one verified detail URL. */
  adminStartTabAmSingle(body: { productUrl: string; categoryId?: number }): Promise<catalog.BackendImport> {
    return catalog.adminStartTabAmSingle(body);
  },

  /** Guarded section/pagination discovery over public TAB.am HTML. */
  adminStartTabAmDiscover(body: { categoryUrl: string }): Promise<catalog.BackendImport> {
    return catalog.adminStartTabAmDiscover(body);
  },

  /** Cooperative run control; refuses with the authoritative status on conflict. */
  adminTabAmControl(
    id: string,
    action: 'pause' | 'resume' | 'cancel' | 'retry' | 'next',
  ): Promise<{ ok: boolean; status: string; reason?: string }> {
    return catalog.adminTabAmControl(id, action);
  },

  /** Create-only approval of the selected, frozen preview rows. */
  adminApproveTabAm(
    id: string,
    rows: Record<string, unknown>[],
  ): Promise<{ results: Array<Record<string, unknown>> }> {
    return catalog.adminApproveTabAm(id, rows);
  },
};
