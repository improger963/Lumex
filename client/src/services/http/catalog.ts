import { MIN_BEST_SELLER_PRODUCTS, MIN_CO_PURCHASE_ORDERS } from '../../lib/recommendations';
import { matchNamedEntity } from '../../lib/search';
import { ApiError } from '../types';
import type {
  AdminProduct,
  AttributeDefinitionPayload,
  AttributeOptionPayload,
  BestSellerResult,
  Brand,
  BrandPayload,
  CatalogLifecycleAction,
  CartValidationLineIssue,
  CatalogFacetScope,
  CategoryProductAttribute,
  DiscountStatus,
  ProductAttributes,
  CatalogFacets,
  CoPurchaseResult,
  ConversionPreview,
  ConversionResult,
  GetProductsParams,
  LocalizedString,
  Paginated,
  ParentCandidate,
  PricingSummary,
  Product,
  ProductAvailabilityType,
  ProductBulkPatch,
  ProductDiscount,
  ProductOperation,
  ProductOperationRequest,
  ProductOperationResult,
  ProductPayload,
  ProductVariant,
  DefaultVariant,
  ProductVariantPayload,
  PublicProduct,
  SearchSuggestions,
} from '../types';
import { buildApiUrl, request, requestAllPages } from './client';

/**
 * Product catalog transport (V10 §1) — the read/write path between the existing
 * storefront and the V3 backend catalog engine.
 *
 * Three rules govern everything in this file:
 *
 * 1. **The server decides what is confidential.** `ProductResource` structurally
 *    omits cost, supplier and source refs for public reads, and omits the whole
 *    cost/margin block unless the actor holds `products.costPrice`. The mapper
 *    therefore *derives* `canSeeCost` from the presence of `costPrice` in the
 *    payload instead of trusting a client-side role check, and mirrors the demo
 *    projection's "absent, not zeroed" rule when it is missing.
 *
 * 2. **Nothing is fabricated.** Stock is the real sellable quantity from the
 *    inventory engine; discounts are *not* computed here at all (the pricing
 *    overlay owns them, § "do not duplicate business logic"); ratings, lead
 *    times and supplier codes have no backend source and stay absent rather than
 *    being invented to fill a field.
 *
 * 3. **Images are real media records.** They come from `product_images` rows on
 *    the public disk, and the admin write path attaches them through the media
 *    endpoint so an uploaded file becomes a stored asset with a real URL.
 */

// -----------------------------------------------------------------------------
// Backend payload shapes (server/app/Http/Resources/Product*.php)
// -----------------------------------------------------------------------------

export interface BackendAvailability {
  status: 'available' | 'out_of_stock' | 'unknown';
  /** variant id → status. */
  variants: Record<string, string>;
  /** Sellable units across active warehouses (on_hand − reserved, floored at 0). */
  available_qty?: number;
  /** variant id → sellable units on that variant's balances. Absent on rows
   * cached before the field existed; callers must tolerate its absence. */
  variant_qty?: Record<string, number>;
  /** Base product's own balance, never the aggregate of its variants. */
  product_qty?: number;
  product_status?: BackendAvailability['status'];
}

export interface BackendImage {
  id: string;
  /** Null for assets on a private disk — never leaked as a URL. */
  url: string | null;
  type: 'primary' | 'gallery' | 'technical' | 'detail';
  alt: { hy: string; ru: string };
  variantId: string | null;
  width: number | null;
  height: number | null;
  order: number;
}

export interface BackendVariant {
  id: string;
  sku: string | null;
  /** Variant's own scannable identity (§8). */
  barcode?: string | null;
  label: { hy: string; ru: string };
  combination: Record<string, unknown>;
  colorHex: string | null;
  finish: string | null;
  size: string | null;
  dimensions: Record<string, unknown> | null;
  priceDelta: number;
  isActive: boolean;
  order: number;
  specs?: BackendProduct['specs'];
  attributes?: ProductAttributes;
  /** Admin projection only — this variant's OWN overrides, not the merged family map. */
  ownAttributes?: ProductAttributes;
  images?: BackendImage[];
  /** Admin projection only — present solely when the actor holds products.costPrice. */
  cost?: number | null;
  /** Admin projection only — the variant's own `LX-1…` record code. */
  internalCode?: string;
  /** Present only for a variant that is the retained form of a converted product. */
  originProductId?: string;
  productId?: string;
}

export interface BackendProduct {
  id: string;
  catalogKey?: string;
  parentProductId?: string;
  variantId?: string | null;
  sellableType?: 'product' | 'variant';
  sellableId?: string;
  slug: string;
  sku: string;
  manufacturerModel: string | null;
  barcode: string | null;
  gtin: string | null;
  name: { hy: string; ru: string };
  description: { hy: string; ru: string };
  /** Base price in AMD major units — the authoritative catalog price. */
  price: number;
  priceMinor: number;
  currency: string;
  unit: string | null;
  categoryId: string | null;
  brandId: string | null;
  /** Eager-loaded relations the admin directory projects; the picker needs both names. */
  category?: { id: string; slug: string; name: { hy: string; ru: string } } | null;
  brand?: { id: string; slug: string; name: { hy: string; ru: string } | string } | null;
  /** Admin projection: how many sellable configurations the family holds. */
  variantCount?: number | null;
  images: BackendImage[];
  attributes?: ProductAttributes;
  specs: Array<{ key: { hy: string; ru: string }; value: { hy: string; ru: string } }>;
  variants: BackendVariant[];
  defaultVariant?: {
    id: string;
    sku: string;
    label: { hy: string; ru: string };
    colorHex: string | null;
    priceDelta: number;
  } | null;
  active: boolean;
  featured: boolean;
  seo: { title: { hy: string; ru: string }; description: { hy: string; ru: string }; keywords: { hy: string; ru: string } };
  version: number | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Commercial availability promise (separate from physical inventory availability). */
  availabilityType?: ProductAvailabilityType | null;
  leadTimeDays?: { min: number; max: number } | null;
  handlingDays?: number | null;
  pickupReady?: boolean | null;
  /** Physical inventory read model appended by the admin controller. */
  availability?: BackendAvailability;
  /** Admin projection only — present solely when the actor holds products.costPrice. */
  status?: 'draft' | 'published' | 'archived';
  /** Permanent, admin-only internal code (`LX-…`), derived server-side from the id. */
  internalCode?: string;
  costPrice?: number;
  costPriceMinor?: number;
  publishedAt?: string | null;
  archivedAt?: string | null;
  marginMinor?: number;
  marginPercent?: number;
  /**
   * Engine-resolved promotional projection, merged by AdminProductController.
   * `price` above is already the effective selling price; these carry the original
   * base, the discount and the full explanation the directory and editor render.
   * Absent when no campaign prices the product (the base price is then final).
   */
  originalPrice?: number;
  discountPercent?: number;
  discountStatus?: DiscountStatus | null;
  activePromoSource?: 'product' | 'category' | 'brand' | null;
  pricing?: PricingSummary;
  discount?: ProductDiscount;
}

export interface BackendPaginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// -----------------------------------------------------------------------------
// Mapping helpers
// -----------------------------------------------------------------------------

function localized(value: unknown): LocalizedString {
  const raw = (value ?? {}) as Record<string, unknown>;
  return { hy: String(raw.hy ?? ''), ru: String(raw.ru ?? '') };
}

function hasLocalized(value: unknown): boolean {
  const entry = localized(value);
  return entry.hy !== '' || entry.ru !== '';
}

/**
 * Public image URLs in gallery order. Private-disk assets carry `url: null` and
 * are dropped rather than substituted with a placeholder: a missing image is
 * honest, a fabricated one is not.
 *
 * Variant images are kept out of the parent gallery by default — the selected
 * storefront variant owns its own images, and a parent must not present a
 * variant-specific picture as the product's own.
 */
function imageUrls(images: BackendImage[] | undefined, includeVariants = false): string[] {
  return (images ?? [])
    .filter((image): image is BackendImage => typeof image.url === 'string' && image.url.length > 0)
    .filter((image) => includeVariants || image.variantId == null)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
    .map((image) => image.url as string);
}

/** Image URLs attached to one specific variant, in gallery order. */
function variantImageUrls(images: BackendImage[] | undefined, variantId: string): string[] {
  return (images ?? [])
    .filter(
      (image): image is BackendImage =>
        image.variantId === variantId && typeof image.url === 'string' && image.url.length > 0,
    )
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
    .map((image) => image.url as string);
}

/**
 * A variant SKU is the product SKU plus a suffix; anything that does not start
 * with it is reported as its own SKU rather than guessed at.
 */
function skuSuffix(variantSku: string | null, productSku: string): string | undefined {
  if (!variantSku || !productSku || !variantSku.startsWith(productSku)) return undefined;
  const suffix = variantSku.slice(productSku.length).replace(/^[-_\s]+/, '');
  return suffix === '' ? undefined : suffix;
}

function normalizeSwatch(hex: string | null | undefined): string | null {
  if (!hex) return null;
  const trimmed = hex.trim();
  return trimmed === '' ? null : trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

function mapVariants(row: BackendProduct, admin = false): ProductVariant[] {
  const variantQty = row.availability?.variant_qty;
  return (row.variants ?? [])
    .filter((variant) => admin || variant.isActive !== false)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
    .map((variant) => {
      const mapped: ProductVariant = { id: variant.id, label: localized(variant.label) };
      const swatch = normalizeSwatch(variant.colorHex);
      if (swatch) mapped.colorHex = swatch;
      if (typeof variant.priceDelta === 'number' && variant.priceDelta !== 0) {
        mapped.priceDelta = variant.priceDelta;
      }
      const suffix = skuSuffix(variant.sku, row.sku);
      if (suffix) mapped.skuSuffix = suffix;
      // A variant without an inventory row has zero sellable units of its own;
      // it must never inherit the parent's or another variant's balance.
      const qty = variantQty?.[variant.id];
      mapped.stock = typeof qty === 'number' && Number.isFinite(qty) ? qty : 0;
      const variantImages = variantImageUrls(variant.images ?? row.images, variant.id);
      if (variantImages.length > 0) mapped.images = variantImages;
      mapped.specs = variant.specs?.map((spec) => ({ key: localized(spec.key), value: localized(spec.value) }));
      mapped.attributes = variant.attributes;
      mapped.sku = variant.sku ?? undefined;
      // The admin projection additionally carries combination, active state and
      // (when the actor holds products.costPrice) cost.
      if (admin) {
        mapped.combination = variant.combination ?? {};
        mapped.isActive = variant.isActive !== false;
        if (typeof variant.cost === 'number' || variant.cost === null) mapped.cost = variant.cost;
      }
      return mapped;
    });
}

const COMMERCIAL_AVAILABILITY = new Set<ProductAvailabilityType>([
  'in_stock',
  'on_order',
  'out_of_stock',
  'discontinued',
]);

/**
 * Commercial availability is an operator-managed product setting. It is never
 * derived from the physical inventory read model: zero stock does not mean
 * "on order", and having stock does not override an explicit commercial choice.
 */
function mapAvailability(row: BackendProduct): ProductAvailabilityType | undefined {
  const value = row.availabilityType;
  return typeof value === 'string' && COMMERCIAL_AVAILABILITY.has(value as ProductAvailabilityType)
    ? (value as ProductAvailabilityType)
    : undefined;
}

function mapLeadTime(row: BackendProduct): Product['leadTimeDays'] {
  const lead = row.leadTimeDays;
  if (!lead || typeof lead.min !== 'number' || typeof lead.max !== 'number') return undefined;
  if (!Number.isFinite(lead.min) || !Number.isFinite(lead.max)) return undefined;
  return { min: lead.min, max: lead.max };
}

/** Sellable units, or 0 when the engine reported none. Never an estimate. */
function mapStock(row: BackendProduct): number {
  const qty = row.variantId
    ? row.availability?.variant_qty?.[row.variantId]
    : row.availability?.product_qty ?? row.availability?.available_qty;
  return typeof qty === 'number' && Number.isFinite(qty) ? qty : 0;
}

function mapSeo(row: BackendProduct): Product['seo'] {
  const seo = {
    title: localized(row.seo?.title),
    description: localized(row.seo?.description),
  };
  // An all-empty SEO block is noise, not data: omit it so the storefront falls
  // back to the product name exactly as it does for a product with no SEO row.
  return hasLocalized(seo.title) || hasLocalized(seo.description) ? seo : undefined;
}

/** The fields every projection shares, before view-specific commercial ones. */
function baseProduct(
  row: BackendProduct,
  admin = false,
): Omit<PublicProduct, 'cost' | 'markupPercent' | 'internalCode'> {
  const variants = mapVariants(row, admin);
  return {
    id: row.id,
    catalogKey: row.catalogKey ?? `product:${row.id}`,
    parentProductId: row.parentProductId ?? row.id,
    variantId: row.variantId ?? null,
    sellableType: row.sellableType ?? 'product',
    sellableId: row.sellableId ?? row.id,
    slug: row.slug,
    name: localized(row.name),
    description: localized(row.description),
    price: row.price,
    categoryId: row.categoryId ?? '',
    brandId: row.brandId ?? '',
    images: row.variantId ? imageUrls(row.images, true) : imageUrls(row.images),
    specs: (row.specs ?? []).map((spec) => ({ key: localized(spec.key), value: localized(spec.value) })),
    attributes: row.attributes && !Array.isArray(row.attributes) ? row.attributes : {},
    variants: variants.length > 0 ? variants : undefined,
    defaultVariant: row.defaultVariant
      ? {
          id: 'base',
          sku: row.defaultVariant.sku ?? row.sku,
          label: localized(row.defaultVariant.label),
          colorHex: normalizeSwatch(row.defaultVariant.colorHex),
          priceDelta: typeof row.defaultVariant.priceDelta === 'number' ? row.defaultVariant.priceDelta : 0,
        } satisfies DefaultVariant
      : null,
    stock: mapStock(row),
    sku: row.sku,
    barcode: row.barcode ?? undefined,
    archivedAt: row.archivedAt ?? undefined,
    active: row.active,
    seo: mapSeo(row),
    availabilityType: mapAvailability(row),
    leadTimeDays: mapLeadTime(row),
    handlingDays: typeof row.handlingDays === 'number' ? row.handlingDays : undefined,
    pickupReady: typeof row.pickupReady === 'boolean' ? row.pickupReady : undefined,
    version: typeof row.version === 'number' ? row.version : undefined,
    createdAt: row.createdAt ?? '',
  };
}

/**
 * Public projection. Cost, markup, internal code and every supplier field are
 * structurally absent here — the same guarantee `toPublicProduct` gives the demo
 * catalogue, enforced by construction rather than by deletion.
 */
export function toPublicProduct(row: BackendProduct): PublicProduct {
  const product = baseProduct(row) as PublicProduct;
  if (row.pricing) product.pricing = row.pricing;
  if (typeof row.originalPrice === 'number') product.originalPrice = row.originalPrice;
  if (typeof row.discountPercent === 'number') product.discountPercent = row.discountPercent;
  if (row.discountStatus !== undefined) product.discountStatus = row.discountStatus;
  if (row.activePromoSource) product.activePromoSource = row.activePromoSource;
  if (row.discount) product.discount = row.discount;
  return product;
}

/**
 * Admin projection. The confidential block is derived from the payload: when the
 * server omitted `costPrice` the actor does not hold `products.costPrice`, so
 * cost, markup, margin and margin percent are *removed*, not zeroed — a reader
 * must never mistake a masked real value for a genuine zero-cost product.
 *
 * `markupPercent` is arithmetic on two authoritative integers (price and cost),
 * never a guess: the server stores cost and price and derives neither from the
 * other. It is expressed as a PERCENTAGE (150 = +150%), matching the
 * `markupPercent` contract and `computeMarkupFromPrice` — never a decimal ratio,
 * so a reader can never mistake 1.5 for 150% or feed it back through a /100 path.
 */
export function toAdminProduct(row: BackendProduct): AdminProduct {
  const base = baseProduct(row, true);
  const costMinor = typeof row.costPriceMinor === 'number' ? row.costPriceMinor : null;
  const cost = typeof row.costPrice === 'number' ? row.costPrice : null;

  const admin: AdminProduct = {
    ...base,
    cost: cost ?? 0,
    markupPercent:
      costMinor !== null && costMinor > 0
        ? Math.round(((row.priceMinor - costMinor) / costMinor) * 100 * 10) / 10
        : 0,
    internalCode: typeof row.internalCode === 'string' ? row.internalCode : '',
    margin:
      typeof row.marginMinor === 'number'
        ? row.marginMinor / 100
        : cost !== null
          ? Math.round((row.price - cost) * 100) / 100
          : 0,
    marginPercent: typeof row.marginPercent === 'number' ? row.marginPercent : 0,
  };

  // Engine-resolved promotion projection. `price` already carries the effective
  // selling price (baseProduct reads row.price, which the admin controller overrode
  // from the PricingEngine); these complete the original/discount story so the
  // directory and editor render the campaign without recomputing it (§36).
  if (typeof row.originalPrice === 'number') admin.originalPrice = row.originalPrice;
  if (typeof row.discountPercent === 'number') admin.discountPercent = row.discountPercent;
  if (row.discountStatus !== undefined) admin.discountStatus = row.discountStatus;
  if (row.activePromoSource) admin.activePromoSource = row.activePromoSource;
  if (row.pricing) admin.pricing = row.pricing;
  if (row.discount) admin.discount = row.discount;

  if (costMinor === null) {
    const hidden = { ...admin } as Partial<AdminProduct>;
    delete hidden.cost;
    delete hidden.markupPercent;
    delete hidden.margin;
    delete hidden.marginPercent;
    return hidden as AdminProduct;
  }

  return admin;
}

function mapBrand(row: Record<string, unknown>): Brand {
  return {
    id: String(row.id ?? ''),
    slug: String(row.slug ?? ''),
    name: String(row.name ?? ''),
    logo: typeof row.logo === 'string' && row.logo !== '' ? row.logo : undefined,
    version: typeof row.version === 'number' ? row.version : undefined,
    // Admin projection extras (BUG-001). Absent on the public payload, so every
    // field stays optional and the storefront mapping is unchanged.
    isActive: typeof row.isActive === 'boolean' ? row.isActive : undefined,
    isPublished: typeof row.isPublished === 'boolean' ? row.isPublished : undefined,
    isTrashed: typeof row.isTrashed === 'boolean' ? row.isTrashed : undefined,
    deletedAt: typeof row.deletedAt === 'string' ? row.deletedAt : null,
    productCount: typeof row.productCount === 'number' ? row.productCount : undefined,
    country: typeof row.country === 'string' ? row.country : undefined,
    website: typeof row.website === 'string' ? row.website : undefined,
  };
}

function toPaginated<T>(row: BackendPaginated<BackendProduct>, map: (item: BackendProduct) => T): Paginated<T> {
  return {
    items: (row.items ?? []).map(map),
    total: row.total ?? 0,
    page: row.page ?? 1,
    pageSize: row.pageSize ?? 0,
    totalPages: row.totalPages ?? 0,
  };
}

// -----------------------------------------------------------------------------
// Query mapping
// -----------------------------------------------------------------------------

const PUBLIC_SORTS = new Set(['relevance', 'price_asc', 'price_desc', 'newest', 'featured', 'name', 'delivery_asc']);
const ADMIN_SORTS = new Set(['newest', 'oldest', 'price_asc', 'price_desc', 'updated', 'name']);

/** Storefront sort vocabulary → the server's whitelisted sorts. */
function mapPublicSort(sort: string | undefined): string | undefined {
  if (!sort) return undefined;
  if (sort === 'new') return 'newest';
  return PUBLIC_SORTS.has(sort) ? sort : undefined;
}

/** Admin sort vocabulary → the directory's whitelisted sorts. */
function mapAdminSort(sort: string | undefined): string | undefined {
  if (!sort) return undefined;
  if (sort === 'new' || sort === 'createdAt_desc') return 'newest';
  if (sort === 'createdAt_asc') return 'oldest';
  if (sort === 'name' || sort === 'name_desc') return 'name';
  return ADMIN_SORTS.has(sort) ? sort : undefined;
}

function toPublicQuery(params: GetProductsParams = {}): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (params.expanded !== false) query.expanded = 1;
  if (params.page) query.page = params.page;
  if (params.pageSize) query.pageSize = params.pageSize;
  if (params.q) query.q = params.q;
  if (params.categoryId) query.categoryId = params.categoryId;
  if (params.categoryIds?.length) query.categoryIds = params.categoryIds;
  const brandIds = params.brandIds?.length ? params.brandIds : params.brandId ? [params.brandId] : [];
  if (brandIds.length) query.brandId = brandIds;
  if (params.specKeys?.length) query.specKeys = params.specKeys;
  if (typeof params.minPrice === 'number') query.minPrice = params.minPrice;
  if (typeof params.maxPrice === 'number') query.maxPrice = params.maxPrice;
  if (params.inStock) query.inStock = true;
  if (params.discounted) query.discounted = true;
  const sort = mapPublicSort(params.sort);
  if (sort) query.sort = sort;
  if (params.q) query.locale = 'hy';
  return query;
}

function toAdminQuery(params: GetProductsParams = {}): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (params.page) query.page = params.page;
  if (params.pageSize) query.pageSize = params.pageSize;
  if (params.q) query.q = params.q;
  if (params.categoryId) query.categoryId = params.categoryId;
  // Exact-id narrowing (audit F32) — consumers that only need specific rows.
  if (params.ids?.length) query.ids = params.ids;
  // Parent-candidate mode (§2): the picker only sees families that can host a variant,
  // and never the record the operator is currently editing.
  if (params.forParent) query.forParent = true;
  if (params.excludeProductId) query.excludeProductId = params.excludeProductId;
  const brandIds = params.brandIds?.length ? params.brandIds : params.brandId ? [params.brandId] : [];
  if (brandIds.length) query.brandId = brandIds[0];
  if (params.status && params.status !== 'all') {
    query.status = params.status === 'active' ? 'published' : 'draft';
  }
  if (params.archived) query.archived = true;
  if (params.stock === 'low' || params.stock === 'out') query.stock = params.stock;
  if (params.health) query.health = params.health;
  if (typeof params.minPrice === 'number') query.minPrice = params.minPrice;
  if (typeof params.maxPrice === 'number') query.maxPrice = params.maxPrice;
  if (params.inStock) query.inStock = true;
  if (params.discounted) query.discounted = true;
  const sort = mapAdminSort(params.sort);
  if (sort) query.sort = sort;
  return query;
}

// -----------------------------------------------------------------------------
// Public reads
// -----------------------------------------------------------------------------

/** GET /catalog/products — the storefront catalog list. */
export function fetchProducts(params: GetProductsParams = {}): Promise<Paginated<PublicProduct>> {
  return requestAllPages<BackendProduct>(
    '/catalog/products',
    toPublicQuery(params),
    { anonymous: true },
  ).then((row) => toPaginated(row, toPublicProduct));
}

/** GET /catalog/search — the same engine, ranked by relevance (§16). */
export function fetchSearch(params: GetProductsParams = {}): Promise<Paginated<PublicProduct>> {
  return request<BackendPaginated<BackendProduct>>('/catalog/search', {
    query: toPublicQuery(params),
    anonymous: true,
  }).then((row) => toPaginated(row, toPublicProduct));
}

/**
 * GET /catalog/filters — the server-aggregated facet snapshot (audit F32).
 *
 * Category/brand narrowing mirrors the list filters exactly, so the counts the
 * sidebar shows always describe the pool the grid would render. The storefront
 * reads every badge from this one call instead of walking the whole catalog.
 */
export function fetchCatalogFacets(scope: CatalogFacetScope = {}): Promise<CatalogFacets> {
  const query: Record<string, unknown> = {};
  if (scope.categoryIds?.length) query.categoryIds = scope.categoryIds;
  if (scope.brandIds?.length) query.brandId = scope.brandIds;
  query.expanded = 1;

  return request<CatalogFacets>('/catalog/filters', { query, anonymous: true });
}

/**
 * GET-driven search suggestions (§3). Products come from the ranked search
 * engine; categories and brands are matched from the real published lists using
 * the same bilingual matcher the storefront uses, so Armenian and Russian query
 * variants both resolve. An empty or whitespace query yields empty groups rather
 * than a fabricated suggestion.
 */
export async function fetchSearchSuggestions(query: string): Promise<SearchSuggestions> {
  const q = query.trim();
  if (!q) return { products: [], categories: [], brands: [] };

  const [search, brands, categories] = await Promise.all([
    fetchSearch({ q, pageSize: 6, sort: 'relevance' }),
    fetchBrands(),
    request<{ items: Array<{ id: string; slug: string; name: { hy: string; ru: string } }> }>(
      '/catalog/categories',
      { anonymous: true },
    ),
  ]);

  return {
    products: search.items.slice(0, 6),
    categories: (categories.items ?? [])
      .filter((category) => matchNamedEntity(category.name, q))
      .slice(0, 4)
      .map((category) => ({ id: category.id, slug: category.slug, name: category.name })),
    brands: brands
      .filter((brand) => matchNamedEntity(brand.name, q))
      .slice(0, 4)
      .map((brand) => ({ id: brand.id, slug: brand.slug, name: brand.name })),
  };
}

/**
 * GET /catalog/products/{identifier} — slug, SKU or numeric id.
 *
 * `allowInactivePreview` has no backend equivalent and is deliberately not sent:
 * the public catalog only ever answers published rows, and a staff preview of a
 * draft goes through the admin projection instead of weakening a public route.
 */
export function fetchProduct(slug: string): Promise<PublicProduct> {
  return request<BackendProduct>(`/catalog/products/${encodeURIComponent(slug)}`, {
    anonymous: true,
  }).then(toPublicProduct);
}

/** GET /catalog/products/by-ids — cart, wishlist, comparison, recently viewed. */
export function fetchProductsByIds(ids: string[], activeOnly = false): Promise<PublicProduct[]> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return Promise.resolve([]);
  return request<{ items: BackendProduct[] }>('/catalog/products/by-ids', {
    query: { ids: unique, activeOnly: activeOnly ? true : undefined },
    anonymous: true,
  }).then((row) => (row.items ?? []).map(toPublicProduct));
}

/** GET /catalog/sellables — exact product:/variant: identities for saved sets. */
export function fetchSellables(items: string[]): Promise<PublicProduct[]> {
  const unique = Array.from(new Set(items.filter(Boolean)));
  if (unique.length === 0) return Promise.resolve([]);
  return request<{ items: BackendProduct[] }>('/catalog/sellables', {
    query: { items: unique },
    anonymous: true,
  }).then((row) => (row.items ?? []).map(toPublicProduct));
}

/** GET /catalog/brands — published brands. */
export function fetchBrands(): Promise<Brand[]> {
  return request<{ items: Array<Record<string, unknown>> }>('/catalog/brands', { anonymous: true }).then((row) =>
    (row.items ?? []).map(mapBrand),
  );
}

/* ------------------------------- admin brands ------------------------------ */

/**
 * POST /admin/catalog/brands. The server refuses a taken slug with 409 SLUG_TAKEN and
 * audits the write, so no duplicate check is repeated here (§4).
 */
export function adminCreateBrand(payload: BrandPayload): Promise<Brand> {
  return request<Record<string, unknown>>('/admin/catalog/brands', {
    method: 'POST',
    body: { ...payload },
  }).then(mapBrand);
}

/** PATCH /admin/catalog/brands/{brand}. `expectedVersion` drives the 409 conflict path. */
export function adminUpdateBrand(id: string, payload: Partial<BrandPayload>): Promise<Brand> {
  return request<Record<string, unknown>>(`/admin/catalog/brands/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { ...payload },
  }).then(mapBrand);
}

/**
 * GET /admin/catalog/brands — the operator's brand directory (BUG-001).
 *
 * The public `/catalog/brands` read is `published()`-scoped, which hid the very
 * rows that own a taken slug (unpublished, deactivated, archived). `archived`
 * narrows the answer to soft-deleted records, which still reserve their slug.
 */
export function adminListBrands(archived = false): Promise<Brand[]> {
  return request<{ items: Array<Record<string, unknown>> }>('/admin/catalog/brands', {
    query: archived ? { archived: true } : undefined,
  }).then((row) => (row.items ?? []).map(mapBrand));
}

/** POST /admin/catalog/brands/{brand}/restore — un-trash an archived brand. */
export function adminRestoreBrand(id: string): Promise<Brand> {
  return request<Record<string, unknown>>(
    `/admin/catalog/brands/${encodeURIComponent(id)}/restore`,
    { method: 'POST' },
  ).then(mapBrand);
}

/**
 * POST /admin/catalog/brands/{brand}/lifecycle — explicit activate/deactivate/
 * publish/unpublish/archive (BUG-002). Visibility verbs on an archived brand answer
 * 409 BRAND_ARCHIVED; the caller surfaces the localized reason.
 */
export function adminBrandLifecycle(
  id: string,
  action: CatalogLifecycleAction,
  expectedVersion?: number,
): Promise<Brand> {
  return request<Record<string, unknown>>(
    `/admin/catalog/brands/${encodeURIComponent(id)}/lifecycle`,
    { method: 'POST', body: { action, expectedVersion } },
  ).then(mapBrand);
}

/**
 * POST /admin/catalog/brands/{brand}/purge — permanently delete an UNUSED brand,
 * freeing its reserved slug. Blocked server-side (409 BRAND_PURGE_BLOCKED) while any
 * product still references it, so nothing is ever cascade-dropped.
 */
export function adminPurgeBrand(id: string): Promise<void> {
  return request<void>(`/admin/catalog/brands/${encodeURIComponent(id)}/purge`, {
    method: 'POST',
  });
}

/**
 * DELETE /admin/catalog/brands/{brand}.
 *
 * A brand that still carries products is never cascade-deleted: the server deactivates
 * it and answers `{deactivated:true, reason:'referenced_by_products'}`. The console
 * contract is an error (nothing was removed), so the refusal is surfaced with the same
 * code the operator used to get — the brand stays visible, just unpublished.
 */
export async function adminDeleteBrand(id: string): Promise<void> {
  const res = await request<{ deactivated?: boolean; reason?: string } | null>(
    `/admin/catalog/brands/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (res && res.deactivated) {
    throw new ApiError(400, 'BRAND_IN_USE', 'Cannot delete brand with products');
  }
}

/**
 * GET /catalog/products/{identifier}/related — operator-curated relations plus
 * the shared-taxonomy neighbours the engine resolves. Never a popularity claim.
 */
export function fetchRelatedProducts(productId: string, limit = 4): Promise<PublicProduct[]> {
  return request<{ items: BackendProduct[] }>(
    `/catalog/products/${encodeURIComponent(productId)}/related`,
    { query: { limit }, anonymous: true },
  ).then((row) => (row.items ?? []).slice(0, limit).map(toPublicProduct));
}

/** Per-item co-purchase order count carried by the endpoint envelope. */
type CoPurchasedRow = BackendProduct & { coPurchaseOrders?: number };

/**
 * GET /catalog/products/{identifier}/co-purchased — what real orders contain
 * alongside this product.
 *
 * The client threshold (`MIN_CO_PURCHASE_ORDERS`) is applied here so one
 * coincidental basket never becomes a "frequently bought together" claim. When
 * nothing qualifies the result falls back to the verified related list, labelled
 * `basis: 'category'` exactly as the demo contract requires — the UI must never
 * present that fallback as order-derived.
 */
export function fetchCoPurchased(productId: string, limit = 3): Promise<CoPurchaseResult> {
  return request<{ items: CoPurchasedRow[]; signalOrders: number }>(
    `/catalog/products/${encodeURIComponent(productId)}/co-purchased`,
    { query: { limit }, anonymous: true },
  ).then(async (row) => {
    // A co-purchase suggestion the customer cannot buy is not a suggestion.
    const buyable = (row.items ?? []).filter((item) => (item.availability?.available_qty ?? 0) > 0);
    const strong = buyable.filter((item) => (item.coPurchaseOrders ?? 0) >= MIN_CO_PURCHASE_ORDERS);
    if (strong.length > 0) {
      return {
        products: strong.slice(0, limit).map(toPublicProduct),
        basis: 'orders' as const,
        signalOrders: Math.max(0, row.signalOrders ?? 0),
      };
    }
    const related = await fetchRelatedProducts(productId, limit);
    return { products: related, basis: 'category' as const, signalOrders: 0 };
  });
}

/**
 * GET /catalog/best-sellers — the real sales ranking.
 *
 * `MIN_BEST_SELLER_PRODUCTS` is applied here: below that threshold the rail is
 * empty (`basis: 'none'`) rather than filled with an arbitrary set presented as
 * "popular". There is no synthetic popularity source in this path.
 */
export function fetchBestSellers(limit = 8): Promise<BestSellerResult> {
  return request<{ items: BackendProduct[]; unitsSold: number }>('/catalog/best-sellers', {
    query: { limit },
    anonymous: true,
  }).then((row) => {
    const items = (row.items ?? []).slice(0, limit);
    if (items.length < MIN_BEST_SELLER_PRODUCTS) {
      return { products: [], basis: 'none' as const, unitsSold: 0 };
    }
    return {
      products: items.map(toPublicProduct),
      basis: 'orders' as const,
      unitsSold: row.unitsSold ?? 0,
    };
  });
}

// -----------------------------------------------------------------------------
// Admin reads
// -----------------------------------------------------------------------------

/** GET /admin/catalog/products — the directory, drafts included. */
export function adminFetchProducts(params: GetProductsParams = {}): Promise<Paginated<AdminProduct>> {
  return requestAllPages<BackendProduct>('/admin/catalog/products', toAdminQuery(params)).then(
    (row) => toPaginated(row, toAdminProduct),
  );
}

/** Exact-category bindings, including required flags and all accepted option values. */
export async function adminFetchCategoryAttributes(categoryId: string): Promise<CategoryProductAttribute[]> {
  const response = await request<{ items: CategoryProductAttribute[] }>('/admin/catalog/attributes', { query: { categoryId } });
  return response.items.sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));
}

/** All admin-managed attribute definitions (not hardcoded, not category-filtered). */
export async function adminFetchAttributes(categoryId?: string): Promise<CategoryProductAttribute[]> {
  const response = await request<{ items: CategoryProductAttribute[] }>('/admin/catalog/attributes', {
    query: categoryId ? { categoryId } : undefined,
  });
  return (response.items ?? []).sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));
}

export function adminCreateAttribute(payload: AttributeDefinitionPayload): Promise<CategoryProductAttribute> {
  return request<CategoryProductAttribute>('/admin/catalog/attributes', { method: 'POST', body: payload });
}

export function adminUpdateAttribute(
  id: string,
  payload: Partial<AttributeDefinitionPayload>,
): Promise<CategoryProductAttribute> {
  return request<CategoryProductAttribute>(`/admin/catalog/attributes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function adminDeleteAttribute(id: string): Promise<void> {
  return request<void>(`/admin/catalog/attributes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function adminCreateAttributeOption(
  attributeId: string,
  payload: AttributeOptionPayload,
): Promise<{ id: string; value: string; label: LocalizedString; order: number }> {
  return request(`/admin/catalog/attributes/${encodeURIComponent(attributeId)}/options`, {
    method: 'POST',
    body: payload,
  });
}

export function adminUpdateAttributeOption(
  attributeId: string,
  optionId: string,
  payload: Partial<AttributeOptionPayload>,
): Promise<{ id: string; value: string; label: LocalizedString; order: number }> {
  return request(`/admin/catalog/attributes/${encodeURIComponent(attributeId)}/options/${encodeURIComponent(optionId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function adminDeleteAttributeOption(attributeId: string, optionId: string): Promise<void> {
  return request<void>(
    `/admin/catalog/attributes/${encodeURIComponent(attributeId)}/options/${encodeURIComponent(optionId)}`,
    { method: 'DELETE' },
  );
}

export function adminPreviewProduct(slug: string): Promise<PublicProduct> {
  return request<BackendProduct>(`/admin/catalog/products/preview/${encodeURIComponent(slug)}`).then(toPublicProduct);
}

/** GET /admin/catalog/products/{id} */
export function adminFetchProduct(id: string): Promise<AdminProduct> {
  return request<BackendProduct>(`/admin/catalog/products/${encodeURIComponent(id)}`).then(toAdminProduct);
}

/** GET /admin/catalog/products/{id}/images */
export function adminFetchProductImages(id: string): Promise<BackendImage[]> {
  return request<{ items: BackendImage[] }>(`/admin/catalog/products/${encodeURIComponent(id)}/images`).then(
    (row) => row.items ?? [],
  );
}

// -----------------------------------------------------------------------------
// Admin writes
// -----------------------------------------------------------------------------

/**
 * The subset of `ProductPayload` the catalog engine accepts on create.
 *
 * Typed attributes use the category's machine codes. Omission on a sparse edit
 * preserves stored values; an explicit empty map clears the base attributes.
 */
export interface ProductWriteBody {
  name: LocalizedString;
  description?: LocalizedString;
  sku: string;
  slug?: string;
  price: number;
  costPrice?: number;
  categoryId?: number;
  brandId?: number | null;
  barcode?: string;
  seo?: { title?: LocalizedString; description?: LocalizedString };
  status?: 'draft' | 'published' | 'archived';
  expectedVersion?: number;
  attributes?: ProductAttributes;
  availabilityType?: ProductAvailabilityType | null;
  leadTimeDays?: { min: number; max: number } | null;
  handlingDays?: number | null;
  pickupReady?: boolean | null;
}

/**
 * Sparse update body. Every key is optional and only present when the caller
 * actually sent it, because `UpsertProduct` writes a translation for each key it
 * receives — an empty `name` on a partial edit would blank the real one.
 * Description and SEO are sent whole when present so the operator can clear them.
 */
export interface ProductPatchBody {
  name?: LocalizedString;
  description?: LocalizedString;
  sku?: string;
  slug?: string | null;
  price?: number;
  costPrice?: number;
  categoryId?: number | null;
  brandId?: number | null;
  barcode?: string | null;
  seo?: { title?: LocalizedString; description?: LocalizedString };
  status?: 'draft' | 'published' | 'archived';
  expectedVersion?: number;
  attributes?: ProductAttributes;
  availabilityType?: ProductAvailabilityType | null;
  leadTimeDays?: { min: number; max: number } | null;
  handlingDays?: number | null;
  pickupReady?: boolean | null;
}

function toId(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function seoBody(seo: ProductPayload['seo']): ProductWriteBody['seo'] {
  if (!seo) return undefined;
  const out: { title?: LocalizedString; description?: LocalizedString } = {};
  if (hasLocalized(seo.title)) out.title = localized(seo.title);
  if (hasLocalized(seo.description)) out.description = localized(seo.description);
  return out.title || out.description ? out : undefined;
}

function seoPatchBody(seo: ProductPayload['seo']): ProductWriteBody['seo'] {
  if (!seo) return { title: { hy: '', ru: '' }, description: { hy: '', ru: '' } };
  return {
    title: localized(seo.title),
    description: localized(seo.description),
  };
}

function availabilityFields(
  payload: Partial<ProductPayload>,
): Pick<ProductWriteBody, 'availabilityType' | 'leadTimeDays' | 'handlingDays' | 'pickupReady'> {
  const out: Pick<ProductWriteBody, 'availabilityType' | 'leadTimeDays' | 'handlingDays' | 'pickupReady'> = {};
  if (payload.availabilityType !== undefined) {
    out.availabilityType = payload.availabilityType ?? null;
  }
  if (payload.leadTimeDays !== undefined) {
    const lead = payload.leadTimeDays;
    out.leadTimeDays =
      lead && typeof lead.min === 'number' && typeof lead.max === 'number'
        ? { min: lead.min, max: lead.max }
        : null;
  }
  if (payload.handlingDays !== undefined) {
    out.handlingDays = typeof payload.handlingDays === 'number' ? payload.handlingDays : null;
  }
  if (payload.pickupReady !== undefined) {
    out.pickupReady = payload.pickupReady === null ? null : Boolean(payload.pickupReady);
  }
  return out;
}

/** Client product payload → the catalog engine's create body. */
export function toProductWriteBody(payload: ProductPayload): ProductWriteBody {
  const body: ProductWriteBody = {
    name: localized(payload.name),
    sku: payload.sku,
    price: typeof payload.price === 'number' && Number.isFinite(payload.price) ? payload.price : 0,
  };

  if (hasLocalized(payload.description)) body.description = localized(payload.description);
  const slug = payload.slug?.trim();
  if (slug) body.slug = slug;
  if (typeof payload.cost === 'number' && Number.isFinite(payload.cost)) body.costPrice = payload.cost;
  const categoryId = toId(payload.categoryId);
  if (categoryId !== undefined) body.categoryId = categoryId;
  const brandId = toId(payload.brandId);
  if (brandId !== undefined) body.brandId = brandId;
  if (payload.barcode) body.barcode = payload.barcode;
  const seo = seoBody(payload.seo);
  if (seo) body.seo = seo;
  // The engine defaults a new product to draft; an explicit `active` flag maps to
  // the lifecycle it actually performs, and publishing an incomplete product is
  // refused server-side rather than silently downgraded here.
  body.status = payload.active === false ? 'draft' : 'published';
  if (typeof payload.expectedVersion === 'number') body.expectedVersion = payload.expectedVersion;
  if (payload.attributes !== undefined) body.attributes = payload.attributes;
  Object.assign(body, availabilityFields(payload));

  return body;
}

/** Client product payload → the catalog engine's sparse update body. */
export function toProductPatchBody(payload: Partial<ProductPayload>): ProductPatchBody {
  const body: ProductPatchBody = {};

  if (payload.name !== undefined) body.name = localized(payload.name);
  if (payload.description !== undefined) body.description = localized(payload.description);
  if (payload.slug !== undefined) {
    const slug = payload.slug?.trim();
    body.slug = slug ? slug : null;
  }
  if (payload.sku) body.sku = payload.sku;
  if (typeof payload.price === 'number' && Number.isFinite(payload.price)) body.price = payload.price;
  if (typeof payload.cost === 'number' && Number.isFinite(payload.cost)) body.costPrice = payload.cost;
  if (payload.categoryId !== undefined) body.categoryId = toId(payload.categoryId) ?? null;
  if (payload.brandId !== undefined) body.brandId = toId(payload.brandId) ?? null;
  if (payload.barcode !== undefined) body.barcode = payload.barcode === '' ? null : payload.barcode;
  if (payload.seo !== undefined) body.seo = seoPatchBody(payload.seo);
  if (payload.active !== undefined) body.status = payload.active === false ? 'draft' : 'published';
  if (typeof payload.expectedVersion === 'number') body.expectedVersion = payload.expectedVersion;
  if (payload.attributes !== undefined) body.attributes = payload.attributes;
  Object.assign(body, availabilityFields(payload));

  return body;
}

/** POST /admin/catalog/products */
export function adminCreateProduct(payload: ProductPayload): Promise<AdminProduct> {
  return request<BackendProduct>('/admin/catalog/products', {
    method: 'POST',
    body: toProductWriteBody(payload),
  }).then(toAdminProduct);
}

/** PATCH /admin/catalog/products/{id} */
export function adminUpdateProduct(id: string, payload: Partial<ProductPayload>): Promise<AdminProduct> {
  return request<BackendProduct>(`/admin/catalog/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: toProductPatchBody(payload),
  }).then(toAdminProduct);
}

/** POST /admin/catalog/products/{id}/status — the audited lifecycle transition.
 * The demo `active` boolean maps onto the states it actually performs. */
export function adminSetProductStatus(
  id: string,
  to: 'draft' | 'published' | 'archived',
  expectedVersion?: number,
): Promise<AdminProduct> {
  return request<BackendProduct>(`/admin/catalog/products/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: { to, expectedVersion },
  }).then(toAdminProduct);
}

/** PATCH the product row directly with an already-built sparse body. */
function patchProduct(id: string, body: ProductPatchBody): Promise<AdminProduct> {
  return request<BackendProduct>(`/admin/catalog/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
  }).then(toAdminProduct);
}

/** POST /admin/catalog/products/bulk — per-item results; one refusal never blocks the rest. */
export function adminBulkProductStatus(
  ids: string[],
  to: 'draft' | 'published' | 'archived',
): Promise<{ updated: string[]; failed: Array<{ id: string; reason: string }> }> {
  return request('/admin/catalog/products/bulk', {
    method: 'POST',
    body: { ids: ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0), to },
  });
}

// -----------------------------------------------------------------------------
// Variant administration (V3 §11) — the existing ProductVariant architecture
// -----------------------------------------------------------------------------

/** AMD carries two decimal places; money deltas are rounded to the same precision. */
const MONEY_SCALE = 100;

/** An absolute variant selling price becomes a signed delta off the product's base price — the engine's own pricing model (§ "no competing price source"). */
function priceToDelta(price: number, basePrice: number): number {
  return Math.round((price - basePrice) * MONEY_SCALE) / MONEY_SCALE;
}

/** The server body the variant endpoints accept (ProductVariantRequest). */
interface VariantWriteBody {
  sku?: string;
  barcode?: string | null;
  label?: { hy?: string; ru?: string };
  combination?: Record<string, string>;
  colorHex?: string | null;
  finish?: string | null;
  size?: string | null;
  priceDelta?: number;
  cost?: number | null;
  isActive?: boolean;
  order?: number;
  /** Variant-specific typed overrides (§3); patch semantics, only sent codes change. */
  attributes?: ProductAttributes;
}

/**
 * Client payload → server body. An absolute `price` is converted to the
 * delta off `basePrice` the server already stores; every other key is passed
 * through only when present so a partial edit never clears a stored value.
 */
function toVariantBody(payload: ProductVariantPayload, basePrice: number): VariantWriteBody {
  const body: VariantWriteBody = {};
  if (payload.sku !== undefined) body.sku = payload.sku.trim();
  if (payload.barcode !== undefined) {
    const barcode = typeof payload.barcode === 'string' ? payload.barcode.trim() : '';
    body.barcode = barcode === '' ? null : barcode;
  }
  // An explicit readable label wins over the combination-derived text server-side.
  if (payload.label && (payload.label.hy.trim() || payload.label.ru.trim())) {
    body.label = { hy: payload.label.hy.trim(), ru: payload.label.ru.trim() };
  }
  if (payload.combination !== undefined) body.combination = payload.combination;
  if (payload.colorHex !== undefined) body.colorHex = payload.colorHex;
  if (payload.finish !== undefined) body.finish = payload.finish;
  if (payload.size !== undefined) body.size = payload.size;
  if (typeof payload.price === 'number' && Number.isFinite(payload.price)) {
    body.priceDelta = priceToDelta(payload.price, basePrice);
  }
  if (payload.cost !== undefined) body.cost = payload.cost;
  if (payload.isActive !== undefined) body.isActive = payload.isActive;
  if (typeof payload.order === 'number' && Number.isFinite(payload.order)) body.order = payload.order;
  // Sent as a whole map: the server touches exactly the codes present, so omitting the
  // key entirely leaves every stored variant override untouched.
  if (payload.attributes !== undefined) body.attributes = payload.attributes;
  return body;
}

function mapAdminVariant(variant: BackendVariant, productImages: BackendImage[]): ProductVariant {
  const mapped: ProductVariant = { id: variant.id, label: localized(variant.label) };
  if (typeof variant.priceDelta === 'number') mapped.priceDelta = variant.priceDelta;
  const swatch = normalizeSwatch(variant.colorHex);
  if (swatch) mapped.colorHex = swatch;
  mapped.sku = variant.sku ?? undefined;
  mapped.barcode = variant.barcode ?? null;
  if (typeof variant.internalCode === 'string') mapped.internalCode = variant.internalCode;
  if (typeof variant.originProductId === 'string') mapped.originProductId = variant.originProductId;
  mapped.productId = variant.productId ?? undefined;
  mapped.combination = variant.combination ?? {};
  mapped.isActive = variant.isActive;
  if (variant.ownAttributes) mapped.ownAttributes = variant.ownAttributes;
  // `cost` is projected by the server only for actors holding products.costPrice;
  // absence means "not privileged", never "zero cost".
  if (typeof variant.cost === 'number' || variant.cost === null) mapped.cost = variant.cost;
  const images = variantImageUrls(productImages, variant.id);
  if (images.length > 0) mapped.images = images;
  return mapped;
}

/** GET /admin/catalog/products/{id}/variants — full identity, cost when the actor is cost-privileged. */
export async function adminFetchVariants(productId: string): Promise<ProductVariant[]> {
  const [variantsRow, images] = await Promise.all([
    request<{ items: BackendVariant[] }>(`/admin/catalog/products/${encodeURIComponent(productId)}/variants`),
    adminFetchProductImages(productId),
  ]);
  return (variantsRow.items ?? []).map((variant) => mapAdminVariant(variant, images));
}

/** POST /admin/catalog/products/{id}/variants — duplicates (SKU or combination) are refused server-side with 409. */
export function adminCreateVariant(
  productId: string,
  payload: ProductVariantPayload,
  basePrice: number,
): Promise<ProductVariant> {
  return request<BackendVariant>(`/admin/catalog/products/${encodeURIComponent(productId)}/variants`, {
    method: 'POST',
    body: toVariantBody(payload, basePrice),
  }).then((created) => mapAdminVariant(created, []));
}

/** PATCH /admin/catalog/products/{id}/variants/{variant} — sparse; omitted keys preserve stored values. */
export function adminUpdateVariant(
  productId: string,
  variantId: string,
  payload: ProductVariantPayload,
  basePrice: number,
): Promise<ProductVariant> {
  return request<BackendVariant>(
    `/admin/catalog/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`,
    { method: 'PATCH', body: toVariantBody(payload, basePrice) },
  ).then((updated) => mapAdminVariant(updated, []));
}

/** DELETE /admin/catalog/products/{id}/variants/{variant} — the audited retirement. */
export function adminDeleteVariant(productId: string, variantId: string): Promise<void> {
  return request<void>(
    `/admin/catalog/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`,
    { method: 'DELETE' },
  );
}

/**
 * Make one variant's image list match the operator's selection. Variant media
 * travels on the product's images endpoint tagged with `variantId`, and this
 * sync only ever touches rows carrying that exact tag.
 */
export async function syncVariantImages(productId: string, variantId: string, desired: string[]): Promise<string[]> {
  const wanted = Array.from(new Set(desired.filter((url) => typeof url === 'string' && url !== '')));
  const existing = await adminFetchProductImages(productId);
  const variantImages = existing.filter((image) => image.variantId === variantId);
  const existingUrls = new Set(variantImages.map((image) => image.url).filter((url): url is string => Boolean(url)));

  const toAdd = wanted.filter((url) => !existingUrls.has(url));
  const toRemove = variantImages.filter(
    (image) => typeof image.url === 'string' && image.url !== '' && !wanted.includes(image.url),
  );

  try {
    for (const [index, url] of toAdd.entries()) {
      const uploaded = await attachProductImage(productId, url, existingUrls.size + index, variantId);
      if (uploaded.url) wanted[wanted.indexOf(url)] = uploaded.url;
    }
    for (const image of toRemove) {
      await request<void>(
        `/admin/catalog/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(image.id)}`,
        { method: 'DELETE' },
      );
    }
  } catch (error) {
    throw new ApiError(
      error instanceof ApiError ? error.status : 0,
      'VARIANT_IMAGES_FAILED',
      error instanceof Error ? error.message : 'Variant images could not be saved',
      { images: wanted },
    );
  }
  return wanted;
}

// -----------------------------------------------------------------------------
// Parent picker and product→variant conversion (unified creation, §2/§5)
// -----------------------------------------------------------------------------

/**
 * One page of parent candidates for the variant picker (§2).
 *
 * It is deliberately a single-page read, not `adminFetchProducts`: that helper
 * walks every page, which is correct for an export and wrong for a debounced
 * search box. The query is the SAME admin directory endpoint, so a variant SKU,
 * barcode or `LX-…` code surfaces its parent exactly as it does in the list, and
 * `forParent` is the server's own eligibility rule — the client never re-decides
 * whether a record may host a family.
 */
export function adminSearchParents(
  q: string,
  options: { excludeProductId?: string; page?: number; pageSize?: number } = {},
): Promise<Paginated<ParentCandidate>> {
  const query = toAdminQuery({
    q: q.trim(),
    forParent: true,
    excludeProductId: options.excludeProductId,
    page: options.page ?? 1,
    pageSize: options.pageSize ?? 8,
    // No explicit sort: the directory already orders a parent search by most
    // recently touched, which is what an operator scanning the picker expects.
    status: 'all',
  });

  return request<BackendPaginated<BackendProduct>>('/admin/catalog/products', { query }).then((row) => ({
    items: (row.items ?? []).map(toParentCandidate),
    page: row.page,
    pageSize: row.pageSize,
    total: row.total,
    totalPages: row.totalPages,
  }));
}

/** Directory row → the compact row the picker renders (§2 result contract). */
function toParentCandidate(row: BackendProduct): ParentCandidate {
  // `brands.name` is a translatable column, so the projection can answer either an
  // {hy,ru} pair or a plain string; `localized` normalizes both to a pair.
  const brandName = typeof row.brand?.name === 'string'
    ? row.brand.name
    : (() => {
        const pair = localized(row.brand?.name);
        return pair.hy || pair.ru;
      })();
  const candidate: ParentCandidate = {
    id: row.id,
    slug: row.slug,
    name: localized(row.name),
    sku: row.sku,
    internalCode: typeof row.internalCode === 'string' ? row.internalCode : '',
    price: row.price,
    variantCount: typeof row.variantCount === 'number' ? row.variantCount : (row.variants ?? []).length,
    archived: row.status === 'archived',
  };
  if (brandName) candidate.brandName = brandName;
  if (row.barcode) candidate.barcode = row.barcode;
  const cover = imageUrls(row.images)[0];
  if (cover) candidate.image = cover;
  return candidate;
}

/**
 * `POST /admin/catalog/products/{id}/convert-to-variant/preview`.
 *
 * The dialog renders this answer verbatim — planned identity, the stock that will
 * move, the live references that will be re-pointed, the preserved history and
 * every refusal — and it writes nothing, so confirming is always based on facts.
 */
export function adminPreviewConversion(
  productId: string,
  parentProductId: string,
  confirmCategoryChange = false,
): Promise<ConversionPreview> {
  return request<ConversionPreview>(
    `/admin/catalog/products/${encodeURIComponent(productId)}/convert-to-variant/preview`,
    { method: 'POST', body: { parentProductId, confirmCategoryChange } },
  );
}

/** `POST /admin/catalog/products/{id}/convert-to-variant` — the transactional conversion. */
export function adminConvertProductToVariant(
  productId: string,
  parentProductId: string,
  confirmCategoryChange = false,
): Promise<ConversionResult> {
  return request<ConversionResult>(
    `/admin/catalog/products/${encodeURIComponent(productId)}/convert-to-variant`,
    { method: 'POST', body: { parentProductId, confirmCategoryChange } },
  ).then((result) => ({
    ...result,
    variant: mapAdminVariant(result.variant as unknown as BackendVariant, []),
  }));
}

// -----------------------------------------------------------------------------
// Lifecycle affordances the directory exposes
// -----------------------------------------------------------------------------

/**
 * The catalog has no hard delete: `archived` is the terminal lifecycle state, so
 * an order line can never lose the product it references (§07). The directory's
 * delete action is an archive, and saying so is more honest than pretending a
 * row was destroyed.
 */
export async function adminDeleteProduct(id: string): Promise<void> {
  await adminSetProductStatus(id, 'archived');
}

/** Bulk archive, with the same per-item refusal semantics as the single verb. */
export async function adminBulkDeleteProducts(ids: string[]): Promise<void> {
  const result = await adminBulkProductStatus(ids, 'archived');
  assertNoRefusals(result, ids.length);
}

/** Publish/unpublish one product through the lifecycle endpoint. */
export async function adminToggleProduct(id: string): Promise<AdminProduct> {
  const current = await adminFetchProduct(id);
  return adminSetProductStatus(id, current.active ? 'draft' : 'published', current.version);
}

/** Bulk publish/unpublish. Refusals surface instead of being swallowed. */
export async function adminBulkToggleProducts(ids: string[], active: boolean): Promise<AdminProduct[]> {
  const result = await adminBulkProductStatus(ids, active ? 'published' : 'draft');
  assertNoRefusals(result, ids.length);
  const out: AdminProduct[] = [];
  for (const id of result.updated) out.push(await adminFetchProduct(id));
  return out;
}

/**
 * The demo catalogue's undo affordance. Against the backend "restore" means
 * un-archiving: the product returns to the working list as a **draft**, because
 * re-publishing something an operator deliberately withdrew is a lifecycle
 * decision, not something a restore shortcut should take on its own.
 */
export async function adminRestoreProducts(products: Array<{ id: string }>): Promise<AdminProduct[]> {
  const out: AdminProduct[] = [];
  for (const product of products) {
    out.push(await adminSetProductStatus(product.id, 'draft'));
  }
  return out;
}

function assertNoRefusals(
  result: { updated: string[]; failed: Array<{ id: string; reason: string }> },
  requested: number,
): void {
  if (result.failed.length === 0) return;
  throw new ApiError(
    422,
    'BULK_REFUSED',
    `${result.failed.length} of ${requested} products were refused: ${result.failed[0]?.reason ?? 'unknown'}`,
  );
}

// -----------------------------------------------------------------------------
// Staged operations (the directory's bulk action dialog)
// -----------------------------------------------------------------------------

/**
 * Fields a bulk patch may not touch here. Stock belongs to the inventory engine
 * and discounts to the promotion engine — writing them onto a product row would
 * duplicate logic the backend already owns, so they are refused loudly rather
 * than approximated. Commercial availability/delivery settings live on the
 * product endpoint and are written through the same audited sparse PATCH.
 *
 * `discount` is deliberately not on `ProductBulkPatch` any more, so the list is
 * checked against the untyped shape: a caller that still sends one gets a refusal
 * instead of a silently empty write body (BUG-017).
 */
const FOREIGN_PATCH_FIELDS = ['stock', 'discount'] as const;

function foreignPatchFields(patch: ProductBulkPatch): string[] {
  const raw = patch as Record<string, unknown>;
  return FOREIGN_PATCH_FIELDS.filter((key) => raw[key] !== undefined);
}

function resolveStatus(patch: ProductBulkPatch, before: AdminProduct): 'draft' | 'published' | 'archived' | null {
  if (patch.archived === true) return 'archived';
  if (patch.archived === false) return before.active ? 'published' : 'draft';
  if (patch.active === true) return 'published';
  if (patch.active === false) return 'draft';
  return null;
}

async function applyBulkPatch(
  id: string,
  before: AdminProduct,
  patch: ProductBulkPatch,
  expectedVersion?: number,
): Promise<AdminProduct> {
  // Guarded here as well as in adminPatchProducts: the staged-operation engine reaches
  // this function directly, and a dropped field must surface as a per-row refusal
  // rather than a 200 with an empty body (BUG-017).
  const foreign = foreignPatchFields(patch);
  if (foreign.length > 0) {
    throw new ApiError(
      501,
      'NOT_IMPLEMENTED',
      `Bulk changes to ${foreign.join(', ')} are owned by the inventory, promotion and delivery engines`,
    );
  }

  const body: ProductPatchBody = {};
  if (typeof patch.price === 'number') body.price = patch.price;
  if (patch.categoryId !== undefined) body.categoryId = toId(patch.categoryId) ?? null;
  if (patch.brandId !== undefined) body.brandId = toId(patch.brandId) ?? null;
  if (patch.availabilityType !== undefined) body.availabilityType = patch.availabilityType;
  if (patch.leadTimeDays !== undefined) {
    const lead = patch.leadTimeDays;
    body.leadTimeDays = lead ? { min: lead.min, max: lead.max } : null;
  }
  if (patch.handlingDays !== undefined) body.handlingDays = patch.handlingDays;
  if (patch.pickupReady !== undefined) body.pickupReady = patch.pickupReady;
  if (typeof patch.markupPercent === 'number') {
    // Markup is cost-relative, and cost is confidential: without it there is no
    // honest number to write, so the operation is refused rather than guessed.
    if (typeof before.cost !== 'number' || before.cost <= 0) {
      throw new ApiError(403, 'FORBIDDEN', 'Markup changes require the cost price');
    }
    body.price = Math.round(before.cost * (1 + patch.markupPercent / 100) * 100) / 100;
  }
  if (typeof expectedVersion === 'number') body.expectedVersion = expectedVersion;

  let current = before;
  const hasContentEdit = Object.keys(body).length > 0;
  if (hasContentEdit) current = await patchProduct(id, body);

  const status = resolveStatus(patch, before);
  if (status) {
    // The content edit already bumped the version, so the lifecycle call carries
    // no stale expectation of its own.
    current = await adminSetProductStatus(id, status, hasContentEdit ? undefined : current.version);
  }

  return current;
}

/** Bulk patch across many products, applied one audited write at a time. */
export async function adminPatchProducts(ids: string[], patch: ProductBulkPatch): Promise<AdminProduct[]> {
  const foreign = foreignPatchFields(patch);
  if (foreign.length > 0) {
    throw new ApiError(
      501,
      'NOT_IMPLEMENTED',
      `Bulk changes to ${foreign.join(', ')} are owned by the inventory, promotion and delivery engines`,
    );
  }

  const out: AdminProduct[] = [];
  for (const id of ids) {
    out.push(await applyBulkPatch(id, await adminFetchProduct(id), patch));
  }
  return out;
}

/**
 * Copy a product. The engine keys uniqueness on SKU (§08), so the copy gets a
 * suffixed SKU and a collision is retried with an incrementing suffix rather than
 * overwriting the product that already holds it. The copy starts as a draft and
 * owns its own image records.
 */
export async function adminDuplicateProduct(id: string): Promise<AdminProduct> {
  const source = await adminFetchProduct(id);
  const images = await adminFetchProductImages(id);
  const urls = images.map((image) => image.url).filter((url): url is string => Boolean(url));

  // Server-owned identity is dropped rather than overwritten: the copy gets its
  // own slug, SKU, lifecycle state and image records, and starts unpublished.
  const { id: _sourceId, slug: _sourceSlug, createdAt: _createdAt, internalCode: _code, version: _version, margin: _margin, marginPercent: _marginPct, ...rest } = source;

  const base: ProductPayload = {
    ...rest,
    // A copy must not reuse the original's slug; uniqueness is claimed here and
    // the engine still guards against a taken slug server-side.
    slug: `${_sourceSlug}-copy-${Date.now()}`,
    active: false,
  };

  let created: AdminProduct | null = null;
  const stem = `${source.sku}-copy`;
  for (let attempt = 1; attempt <= 20 && created === null; attempt += 1) {
    const sku = attempt === 1 ? stem : `${stem}-${attempt + 1}`;
    try {
      created = await adminCreateProduct({ ...base, sku });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409 || error.code !== 'SKU_TAKEN') throw error;
    }
  }
  if (created === null) {
    throw new ApiError(409, 'SKU_TAKEN', 'No free SKU is available for the copy');
  }

  if (urls.length > 0) await syncProductImages(created.id, urls);
  return adminFetchProduct(created.id);
}

function operationErrorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : 'OPERATION_FAILED';
}

/**
 * The directory's staged operation engine, in backend mode: every id runs the
 * same audited single-product write the UI would run by hand, so a refusal on one
 * product never half-applies a batch. `preview` reads the current state only.
 */
export async function adminRunProductOperation(
  input: ProductOperationRequest,
  preview = true,
): Promise<ProductOperationResult[]> {
  const results: ProductOperationResult[] = [];

  for (const id of input.ids) {
    try {
      const before = await adminFetchProduct(id);
      if (preview) {
        results.push({ id, before });
        continue;
      }

      let after: AdminProduct;
      if (input.operation.kind === 'duplicate') {
        after = await adminDuplicateProduct(id);
      } else if (input.operation.kind === 'delete') {
        after = await adminSetProductStatus(id, 'archived', input.expectedVersions?.[id] ?? before.version);
      } else {
        after = await applyBulkPatch(id, before, input.operation.patch, input.expectedVersions?.[id]);
      }
      results.push({ id, before, after });
    } catch (error) {
      results.push({ id, errorCode: operationErrorCode(error), replayed: false });
    }
  }

  return results;
}

// -----------------------------------------------------------------------------
// Product media (§1: images must come from real backend media records)
// -----------------------------------------------------------------------------

function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) {
    throw new ApiError(422, 'INVALID_IMAGE', 'Image data is not a readable data URL');
  }
  const mime = match[1] ?? 'image/jpeg';
  // Base64 payloads are decoded as base64; a plain data URL is percent-encoded.
  const text = match[2] ? atob(match[3]) : decodeURIComponent(match[3]);
  const buffer = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) buffer[i] = text.charCodeAt(i);
  return new Blob([buffer], { type: mime });
}

/**
 * Storage path of an image that already lives on our own public disk.
 *
 * `POST /admin/catalog/products/{id}/images` accepts either an upload or a
 * reference to a stored asset, so a URL the server handed out is linked back by
 * path rather than re-uploaded. Foreign hosts are rejected: fetching a remote
 * URL server-side is exactly the kind of implicit trust the catalog forbids.
 */
function storagePathFromUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url, window.location?.origin);
  } catch {
    return null;
  }
  const marker = '/storage/';
  const index = parsed.pathname.indexOf(marker);
  if (index === -1) return null;
  return parsed.pathname.slice(index + marker.length);
}

/** Attach one desired image to a product (or one of its variants) through the real media endpoint. */
async function attachProductImage(
  productId: string,
  url: string,
  order: number,
  variantId?: string,
): Promise<BackendImage> {
  const form = new FormData();
  form.append('type', 'gallery');
  form.append('order', String(order));
  if (variantId) form.append('variantId', variantId);

  if (url.startsWith('data:')) {
    form.append('file', dataUrlToBlob(url), `product-${productId}-${order}.jpg`);
  } else {
    const path = storagePathFromUrl(url);
    if (!path) {
      throw new ApiError(
        422,
        'IMAGE_NOT_STORED',
        'Only uploaded files or assets already stored on this backend can be attached to a product',
      );
    }
    form.append('path', path);
  }

  return request<BackendImage>(`/admin/catalog/products/${encodeURIComponent(productId)}/images`, {
    method: 'POST',
    body: form,
  });
}

/**
 * Make a product's image list match the operator's selection.
 *
 * Newly chosen files are uploaded as real `product_images` rows; images the
 * selection dropped are removed through the reference-aware delete endpoint (a
 * shared asset still used by another product is not physically removed). An
 * unchanged list issues no requests at all.
 */
export async function syncProductImages(productId: string, desired: string[]): Promise<string[]> {
  const wanted = Array.from(new Set(desired.filter((url) => typeof url === 'string' && url !== '')));
  const existing = await adminFetchProductImages(productId);
  // Variant images share the product's media endpoint but belong to the
  // variants tab: a product-gallery save must never delete them. An absent
  // tag is treated as product-level, the historic shape.
  const productImages = existing.filter((image) => image.variantId == null);
  const existingUrls = new Set(productImages.map((image) => image.url).filter((url): url is string => Boolean(url)));

  const toAdd = wanted.filter((url) => !existingUrls.has(url));
  const toRemove = productImages.filter(
    (image) => typeof image.url === 'string' && image.url !== '' && !wanted.includes(image.url),
  );

  try {
    for (const [index, url] of toAdd.entries()) {
      const uploaded = await attachProductImage(productId, url, existingUrls.size + index);
      // A retry must reuse an uploaded asset rather than upload the same data URL again.
      if (uploaded.url) wanted[wanted.indexOf(url)] = uploaded.url;
    }
    for (const image of toRemove) {
      await request<void>(
        `/admin/catalog/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(image.id)}`,
        { method: 'DELETE' },
      );
    }
  } catch (error) {
    throw new ApiError(error instanceof ApiError ? error.status : 0, 'PRODUCT_IMAGES_FAILED',
      error instanceof Error ? error.message : 'Product images could not be saved', { images: wanted });
  }
  return wanted;
}

/** GET /admin/catalog/exports — the LUMEX CSV/JSON download, streamed by the server. */
export function buildExportUrl(query: Record<string, unknown> = {}): string {
  return buildApiUrl('/admin/catalog/exports', query);
}

/**
 * Cart pre-validation against the live catalog (V10 §6).
 *
 * In http mode the demo validator's IndexedDB reads would judge real cart
 * lines against an empty local store and flag every line as unavailable, so
 * the same policy runs on server records instead: real sellable stock, real
 * availability, real product existence.
 *
 * Price comparison is deliberately NOT done here — the authoritative price
 * card and the server checkout quote own that (the backend order flow
 * surfaces `priceChanged` itself), and a client-side tier comparison against
 * base prices would only produce false alarms.
 */
export async function validateCartLinesHttp(
  lines: { productId: string; variantId?: string; qty: number }[],
): Promise<{ issues: CartValidationLineIssue[]; products: PublicProduct[] }> {
  const tokens = lines.map((line) =>
    line.variantId ? `variant:${line.variantId}` : `product:${line.productId}`,
  );
  const products = tokens.length > 0 ? await fetchSellables(tokens) : [];
  const byKey = new Map(products.map((p) => [p.catalogKey ?? `product:${p.id}`, p]));
  const issues: CartValidationLineIssue[] = [];
  const loaded: PublicProduct[] = [];

  for (const line of lines) {
    const key = line.variantId ? `variant:${line.variantId}` : `product:${line.productId}`;
    const prod = byKey.get(key);

    if (prod === undefined) {
      issues.push({
        productId: line.productId,
        variantId: line.variantId,
        type: 'unavailable',
        requestedQty: line.qty,
        availableStock: 0,
      });
      continue;
    }
    if (!loaded.some((p) => (p.catalogKey ?? `product:${p.id}`) === key)) loaded.push(prod);

    if (prod.availabilityType === 'discontinued') {
      issues.push({
        productId: prod.id,
        variantId: line.variantId,
        type: 'unavailable',
        requestedQty: line.qty,
        availableStock: 0,
      });
      continue;
    }

    // Pre-orderable lines stay buyable; the server checkout remains the
    // single authority on whether the order actually places.
    if (prod.availabilityType === 'on_order') continue;

    const stock = prod.stock;

    if (stock <= 0) {
      issues.push({
        productId: prod.id,
        variantId: line.variantId,
        type: 'out_of_stock',
        requestedQty: line.qty,
        availableStock: 0,
      });
    } else if (stock < line.qty) {
      issues.push({
        productId: prod.id,
        variantId: line.variantId,
        type: 'qty_reduced',
        requestedQty: line.qty,
        availableStock: stock,
      });
    }
  }

  return { issues, products: loaded };
}

/* ---------------------------------------------------------------------------
 * Catalog import (§19) + TAB.am source ingestion.
 *
 * Both the file and the TAB.am paths are queued server jobs: the kickoff answers
 * 202 with a handle, and the UI polls GET /admin/catalog/imports/{id} until the
 * import settles. Nothing is applied to the catalog by polling alone — a file
 * import runs create/update/upsert, and a TAB.am import only reaches the catalog
 * through the explicit create-only approve verb.
 * ------------------------------------------------------------------------- */

export interface BackendImportRow {
  id: string;
  rowNumber: number;
  sku?: string | null;
  status: string;
  errors?: string[];
  fields?: Record<string, unknown>;
  reviewState?: string;
  sourceRef?: string | null;
  tabCode?: string | null;
  parentSku?: string | null;
  sourceUrl?: string | null;
  nameHy?: string | null;
  nameRu?: string | null;
  descriptionHy?: string | null;
  descriptionRu?: string | null;
  colorHy?: string | null;
  colorRu?: string | null;
  brand?: string | null;
  images?: string[];
  tabListAmd?: number | string | null;
  csvPriceAmd?: number | string | null;
  batchNo?: number | null;
  markupPercent?: number | null;
  note?: Record<string, unknown> | null;
  sourcePosition?: number | null;
  cost?: number | string | null;
  rawPrice?: number | string | null;
  price?: number | string | null;
}

export interface BackendImport {
  id: string;
  kind: string;
  sourceKind?: string;
  sourceUrl?: string | null;
  filename: string;
  format: string;
  mode: string;
  status: string;
  totalRows: number;
  processedRows: number;
  createdRows: number;
  updatedRows: number;
  failedRows: number;
  summary?: Record<string, unknown> | null;
  rows?: BackendImportRow[];
  /** TAB.am only: LUMEX category identified from the source URL, never auto-applied silently. */
  suggestedCategoryId?: number | null;
  /** Only present for tabam runs — durable staging-group progress. */
  progress?: {
    mode?: string;
    cursor?: number;
    groupsDone?: number;
    eligibleTotal?: number;
    skippedTotal?: number;
    heldTotal?: number;
    paused?: boolean;
    cancelled?: boolean;
    exhausted?: boolean;
    lastError?: string | null;
  } | null;
}

/** Private staging dataset counters (loaded locally via lumex:tabam:stage). */
export interface TabAmStagingStatus {
  stagedAt?: string | null;
  rowsRetained: number;
  candidates: number;
  held: number;
  existing: number;
  distinctTabCodes: number;
  collidingTabCodes: Record<string, number>;
  dbMatches: number;
  noDetailUrl: number;
  listingPages: number;
  declaredCards: number;
  coverage: Array<{
    section: string;
    pages: number;
    declaredCards: number;
    stagedRows: number;
    gap: number;
  }>;
  batchSize: number;
  markupPercent?: number;
  approvalCap?: number;
  /** Durable URL-reconciliation walk over the stored listing pages. */
  reconcile?: TabAmReconcileSnapshot | null;
}

/** Progress of the product-URL reconciliation walk (75 stored listing pages). */
export interface TabAmReconcileSnapshot {
  running: boolean;
  phase: string;
  cancelRequested: boolean;
  pagesTotal: number;
  pagesDone: number;
  urlsResolved: number;
  urlsMissing: number;
  ambiguous: number;
  enriched: number;
  enrichPending: number;
  enrichFailed: number;
  lastError?: string | null;
  startedAt?: string | null;
}

/** One staged product row, projected for the admin review table. */
export interface TabAmStagingRow {
  id: number;
  rowIndex: number;
  batchNo: number | null;
  tabCode: string | null;
  sku: string | null;
  nameHy: string | null;
  nameRu: string | null;
  brand: string | null;
  categoryName: string | null;
  categoryHintId: number | null;
  sourceUrl: string | null;
  imageUrl: string | null;
  enrichError: string | null;
  parentSku: string | null;
  colorHy: string | null;
  state: string;
  reason: string | null;
  conflictFlags: string[];
  dbMatch: boolean;
  priceAmd: number | null;
  costAmd: number | null;
  listAmd: number | null;
  preview: {
    importRowId: string;
    reviewState: string;
    status: string;
  } | null;
}

export interface TabAmStagingRowsResult {
  data: TabAmStagingRow[];
  /**
   * Source sections present in the staged dataset (`id` is the TAB.am section name).
   * `hintId` is the resolved LUMEX category for that section, or null when the supplier
   * category has no counterpart in our tree — the filter never depends on it.
   */
  categories: Array<{ id: string; name: string; count: number; hintId: number | null }>;
  total: number;
  page: number;
  perPage: number;
  run: {
    id: string;
    status: string;
    cursor: number;
    groupsDone: number;
    eligibleTotal: number;
    heldTotal: number;
    skippedTotal: number;
    paused: boolean;
    cancelled: boolean;
    exhausted: boolean;
    lastError?: string | null;
  } | null;
}

export interface TabAmStagingRowsQuery {
  q?: string;
  state?: string;
  category?: number;
  section?: string;
  url?: string;
  page?: number;
  perPage?: number;
}

/** GET /admin/catalog/imports/tabam/staging/rows — offline-first paginated table. */
export function adminTabAmStagingRows(query: TabAmStagingRowsQuery = {}): Promise<TabAmStagingRowsResult> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return request<TabAmStagingRowsResult>(`/admin/catalog/imports/tabam/staging/rows${qs ? `?${qs}` : ''}`);
}

/** POST /admin/catalog/imports/tabam/staging/reconcile — start or stop the URL walk. */
export function adminTabAmReconcile(body: { action: 'start' | 'cancel' }): Promise<TabAmReconcileSnapshot> {
  return request<TabAmReconcileSnapshot>('/admin/catalog/imports/tabam/staging/reconcile', { method: 'POST', body });
}

/**
 * POST /admin/catalog/imports/tabam/staging/prepare — turn selected staged rows into
 * review rows on the open staging run (still no catalog write).
 */
export function adminTabAmPrepare(body: { ids: number[] }): Promise<{
  rows: Array<Record<string, unknown>>;
  prepared: number;
  run: string;
}> {
  return request('/admin/catalog/imports/tabam/staging/prepare', { method: 'POST', body });
}

/** POST /admin/catalog/imports — upload a CSV/JSON file and get a poll handle. */
export function adminUploadImport(
  file: File,
  opts: { mode: string; dryRun: boolean },
): Promise<BackendImport> {
  const form = new FormData();
  form.append('file', file);
  form.append('mode', opts.mode);
  if (opts.dryRun) form.append('dryRun', '1');
  return request<BackendImport>('/admin/catalog/imports', { method: 'POST', body: form, timeoutMs: 30_000 });
}

/** GET /admin/catalog/imports/{id} — poll one import (with rows once loaded). */
export function adminGetImport(id: string): Promise<BackendImport> {
  return request<BackendImport>(`/admin/catalog/imports/${encodeURIComponent(id)}`);
}

/**
 * Poll an import until it leaves the transient states. Returns the final body.
 * Throws on a hard failure so the caller can surface the reason.
 */
export async function adminPollImport(
  id: string,
  { onTick, intervalMs = 1200, maxMs = 180_000 }: { onTick?: (i: BackendImport) => void; intervalMs?: number; maxMs?: number } = {},
): Promise<BackendImport> {
  const started = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const imp = await adminGetImport(id);
    onTick?.(imp);
    if (imp.status === 'completed' || imp.status === 'failed' || imp.status === 'preview' || imp.status === 'awaiting_approval') {
      return imp;
    }
    if (Date.now() - started > maxMs) {
      return imp;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** POST /admin/catalog/imports/tabam — open a bounded category scan. */
export function adminStartTabAm(body: { categoryUrl: string; categoryId?: number; brandMap?: Record<string, string> }): Promise<BackendImport> {
  return request<BackendImport>('/admin/catalog/imports/tabam', { method: 'POST', body });
}

/** GET /admin/catalog/imports/tabam/staging — private staging dataset counters. */
export function adminTabAmStagingStatus(): Promise<TabAmStagingStatus> {
  return request<TabAmStagingStatus>('/admin/catalog/imports/tabam/staging');
}

/** POST /admin/catalog/imports/tabam/staging/run — start/continue the resumable staging run. */
export function adminStartTabAmStaging(body?: { section?: string }): Promise<BackendImport> {
  return request<BackendImport>('/admin/catalog/imports/tabam/staging/run', { method: 'POST', body: body ?? {} });
}

/** POST /admin/catalog/imports/tabam/single — queued single-product preview. */
export function adminStartTabAmSingle(body: { productUrl: string; categoryId?: number }): Promise<BackendImport> {
  return request<BackendImport>('/admin/catalog/imports/tabam/single', { method: 'POST', body });
}

/** POST /admin/catalog/imports/tabam/discover — guarded section/pagination discovery. */
export function adminStartTabAmDiscover(body: { categoryUrl: string }): Promise<BackendImport> {
  return request<BackendImport>('/admin/catalog/imports/tabam/discover', { method: 'POST', body });
}

/** POST /admin/catalog/imports/{id}/tabam-control — cooperative pause/resume/cancel/retry/next. */
export function adminTabAmControl(
  id: string,
  action: 'pause' | 'resume' | 'cancel' | 'retry' | 'next',
): Promise<{ ok: boolean; status: string; reason?: string }> {
  return request<{ ok: boolean; status: string; reason?: string }>(`/admin/catalog/imports/${encodeURIComponent(id)}/tabam-control`, {
    method: 'POST',
    body: { action },
  });
}

/** POST /admin/catalog/imports/{id}/approve — create-only approval of selected rows. */
export function adminApproveTabAm(
  id: string,
  rows: Record<string, unknown>[],
): Promise<{ results: Array<Record<string, unknown>> }> {
  return request<{ results: Array<Record<string, unknown>> }>(`/admin/catalog/imports/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: { rows },
    timeoutMs: 60_000,
  });
}