import { buildApiUrl, request } from './client';

/**
 * Raw HTTP adapters for the Backend V5 pricing / promotions / coupons / tax
 * engine over `/api/v1` (spec §28 / §29).
 *
 * These functions are the *transport only*: they mirror the server's frozen
 * resource contract (camelCase keys, string ids, ISO-8601 timestamps, money as
 * AMD MAJOR numbers already converted server-side, decimals as strings). Nothing
 * here recomputes a price, discount or tax — the server is the single source of
 * commercial truth (§03). `pricingTransport.ts` decides which of these calls run
 * against the backend, so the IndexedDB demo path stays byte-for-byte intact and
 * demo promotions are never mixed with authoritative ones (§36).
 */

// -----------------------------------------------------------------------------
// Shared envelopes
// -----------------------------------------------------------------------------

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Loose query passthrough; the server ignores unknown keys. */
export type Query = Record<string, string | number | boolean | undefined | null>;

export type SellableType = 'product' | 'variant';

/** Stable source vocabulary the storefront PricingSummary contract uses (§27). */
export type PriceSource = 'none' | 'price_list' | 'product' | 'category' | 'brand';
export type PriceStatus = 'none' | 'active' | 'scheduled';

// -----------------------------------------------------------------------------
// Public pricing reads (§28)
// -----------------------------------------------------------------------------

/** Storefront price card — mirrors App\Services\Pricing\UnitPrice → PricingSummary. */
export interface BackendPriceCard {
  basePrice: number;
  effectivePrice: number;
  discountAmount: number;
  discountPercent: number;
  source: PriceSource;
  status: PriceStatus;
  currency: string;
  priceListCode: string | null;
  promotionId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  tier: unknown | null;
  applied: unknown[];
  rejected: unknown[];
}

export interface BackendQuoteLine {
  sellableType: SellableType | null;
  sellableId: string | null;
  productId: string | null;
  variantId: string | null;
  sku: string | null;
  quantity: string | null;
  unitBase: number;
  unitFinal: number;
  lineTotal: number;
  priceListCode: string | null;
  applied: unknown[];
}

/** Immutable quote snapshot (POST /pricing/quote, GET /pricing/quotes/{id}) — §22/§24. */
export interface BackendQuote {
  id: string;
  purpose: string | null;
  currency: string;
  couponCode: string | null;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  taxMode: string | null;
  taxRate: string | null;
  lines: BackendQuoteLine[];
  pricingRevision: number;
  stale: boolean;
  expiresAt: string | null;
}

/** GET /pricing/daily-offer — the single live storefront offer, or null (§20). */
export interface BackendDailyOffer {
  promotionId: string;
  reference: string | null;
  sellableType: SellableType;
  sellableId: string;
  productId: string;
  title: Record<string, string> | null;
  description: Record<string, string> | null;
  mediaRef: string | null;
  startsAt: string | null;
  endsAt: string | null;
  purchasable: boolean;
  price: BackendPriceCard | null;
}

export interface CouponValidation {
  valid: boolean;
  reason: string | null;
  discount: number;
  benefitType: string | null;
  coupon?: {
    code: string;
    type: string | null;
    value: number | null;
    minSubtotal: number | null;
    expiresAt: string | null;
  } | null;
}

export interface QuoteLineInput {
  type: SellableType;
  id: number | string;
  qty: number | string;
}

export function getPriceCard(type: SellableType, id: number | string, qty?: number | string): Promise<{ price: BackendPriceCard }> {
  return request<{ price: BackendPriceCard }>('/pricing/price', { query: { type, id, qty }, anonymous: true });
}

/**
 * Batched cards for a whole grid/carousel in ONE request (§28).
 *
 * `items` are `"type:id"` tokens. Per-card reads multiplied into the shared
 * `quote` rate bucket, and every throttled card silently fell back to a base
 * price; one batched read cannot. A sellable with no valid price comes back as
 * `null` under its own token — never as a fabricated number (§06).
 */
export function getPriceCards(
  items: readonly string[],
  qty?: number | string,
): Promise<{ prices: Record<string, BackendPriceCard | null> }> {
  return request<{ prices: Record<string, BackendPriceCard | null> }>('/pricing/price-cards', {
    query: { items, qty },
    anonymous: true,
  });
}

export function getDailyOffer(): Promise<{ offer: BackendDailyOffer | null }> {
  return request<{ offer: BackendDailyOffer | null }>('/pricing/daily-offer', { anonymous: true });
}

export interface QuoteInput {
  lines: QuoteLineInput[];
  couponCode?: string | null;
  idempotencyKey?: string | null;
}

export function createQuote(input: QuoteInput): Promise<{ quote: BackendQuote }> {
  return request<{ quote: BackendQuote }>('/pricing/quote', { method: 'POST', body: input });
}

export function getQuote(publicId: string): Promise<{ quote: BackendQuote }> {
  return request<{ quote: BackendQuote }>(`/pricing/quotes/${encodeURIComponent(publicId)}`);
}

export function validateCoupon(code: string, lines?: QuoteLineInput[]): Promise<CouponValidation> {
  return request<CouponValidation>('/coupons/validate', { method: 'POST', body: { code, lines } });
}

export interface BackendCouponReservation {
  id: string;
  couponCode: string | null;
  quoteId: string | null;
  status: string;
  reservedAt: string | null;
  expiresAt: string | null;
  consumedAt: string | null;
  releasedAt: string | null;
  releaseReason: string | null;
}

export function reserveCoupon(code: string, quoteId: string, idempotencyKey?: string | null): Promise<{ reservation: BackendCouponReservation; replayed: boolean }> {
  return request<{ reservation: BackendCouponReservation; replayed: boolean }>('/coupons/reserve', {
    method: 'POST',
    body: { code, quoteId, idempotencyKey: idempotencyKey ?? null },
  });
}

// -----------------------------------------------------------------------------
// Admin — price lists + items + volume tiers (§07–§11 / §29)
// -----------------------------------------------------------------------------

export interface BackendPriceList {
  id: string;
  code: string;
  name: string;
  type: string;
  typeLabel: string | null;
  currency: string;
  priority: number;
  active: boolean;
  validFrom: string | null;
  validTo: string | null;
  notes: string | null;
  version: number;
  itemCount?: number;
  items?: BackendPriceListItem[];
}

export interface BackendPriceListItem {
  id: string;
  priceListId: string;
  type: SellableType;
  sellableId: string;
  productId: string | null;
  variantId: string | null;
  price: number;
  currency: string;
  validFrom: string | null;
  validTo: string | null;
  note: string | null;
}

export interface PriceListPayload {
  code?: string;
  name?: string;
  type?: string;
  priority?: number;
  active?: boolean;
  validFrom?: string | null;
  validTo?: string | null;
  notes?: string | null;
  expectedVersion?: number;
}

export interface PriceListItemInput {
  type: SellableType;
  id: number | string;
  price: number;
  validFrom?: string | null;
  validTo?: string | null;
  note?: string | null;
}

export interface BackendVolumeTier {
  id: string;
  priceListId: string;
  type: SellableType;
  sellableId: string;
  productId: string | null;
  variantId: string | null;
  minQty: string;
  maxQty: string | null;
  percent: number | null;
  unitPrice: number | null;
  currency: string;
  customerGroup: string | null;
  active: boolean;
  validFrom: string | null;
  validTo: string | null;
  version: number;
}

export interface VolumeTierPayload {
  priceListId?: number | string;
  sellableType?: SellableType;
  sellableId?: number | string;
  minQty?: number | string;
  maxQty?: number | string | null;
  percent?: number | null;
  unitPrice?: number | null;
  customerGroup?: string | null;
  active?: boolean;
  validFrom?: string | null;
  validTo?: string | null;
  expectedVersion?: number;
}

export function listPriceLists(query: Query = {}): Promise<Paginated<BackendPriceList>> {
  return request<Paginated<BackendPriceList>>('/admin/pricing/price-lists', { query });
}

export function getPriceList(id: string): Promise<{ priceList: BackendPriceList }> {
  return request<{ priceList: BackendPriceList }>(`/admin/pricing/price-lists/${encodeURIComponent(id)}`);
}

export function createPriceList(payload: PriceListPayload): Promise<{ priceList: BackendPriceList; created: boolean }> {
  return request<{ priceList: BackendPriceList; created: boolean }>('/admin/pricing/price-lists', { method: 'POST', body: payload });
}

export function updatePriceList(id: string, payload: PriceListPayload): Promise<{ priceList: BackendPriceList; created: boolean }> {
  return request<{ priceList: BackendPriceList; created: boolean }>(`/admin/pricing/price-lists/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

export function retirePriceList(id: string, expectedVersion?: number): Promise<{ priceList: BackendPriceList }> {
  return request<{ priceList: BackendPriceList }>(`/admin/pricing/price-lists/${encodeURIComponent(id)}/retire`, {
    method: 'POST',
    body: { expectedVersion },
  });
}

export function replacePriceListItems(
  id: string,
  items: PriceListItemInput[],
  expectedVersion?: number,
): Promise<{ priceList: BackendPriceList; replaced: number; removed: number }> {
  return request<{ priceList: BackendPriceList; replaced: number; removed: number }>(
    `/admin/pricing/price-lists/${encodeURIComponent(id)}/items`,
    { method: 'PUT', body: { items, expectedVersion } },
  );
}

export function listVolumeTiers(query: Query = {}): Promise<{ items: BackendVolumeTier[] }> {
  return request<{ items: BackendVolumeTier[] }>('/admin/pricing/volume-tiers', { query });
}

export function createVolumeTier(payload: VolumeTierPayload): Promise<{ tier: BackendVolumeTier; created: boolean }> {
  return request<{ tier: BackendVolumeTier; created: boolean }>('/admin/pricing/volume-tiers', { method: 'POST', body: payload });
}

export function updateVolumeTier(id: string, payload: VolumeTierPayload): Promise<{ tier: BackendVolumeTier; created: boolean }> {
  return request<{ tier: BackendVolumeTier; created: boolean }>(`/admin/pricing/volume-tiers/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

export function deleteVolumeTier(id: string, expectedVersion?: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/admin/pricing/volume-tiers/${encodeURIComponent(id)}`, { method: 'DELETE', body: { expectedVersion } });
}

// -----------------------------------------------------------------------------
// Admin — promotions + daily offers (§12–§20 / §29)
// -----------------------------------------------------------------------------

export interface PromotionTarget {
  type: string;
  id: number | string | null;
  value?: string | null;
  exclude?: boolean;
}

export interface PromotionCondition {
  type: string;
  qty?: number | string | null;
  minSubtotal?: number | null;
  code?: string | null;
  group?: string | null;
}

export interface PromotionBenefit {
  type: string;
  percent?: number | null;
  amount?: number | null;
  salePrice?: number | null;
  cap?: number | null;
}

export interface BackendPromotion {
  id: string;
  reference: string | null;
  status: string;
  statusLabel: string | null;
  effectiveStatus: string;
  priority: number;
  isExclusive: boolean;
  isDailyOffer: boolean;
  displayPriority: number | null;
  mediaRef: string | null;
  startsAt: string | null;
  endsAt: string | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  usedCount: number;
  title: Record<string, string>;
  description: Record<string, string> | null;
  targets: PromotionTarget[];
  conditions: PromotionCondition[];
  benefits: PromotionBenefit[];
  version: number;
  internalNotes: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PromotionPayload {
  status?: string;
  priority?: number;
  exclusive?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  mediaRef?: string | null;
  internalNotes?: string | null;
  title?: Record<string, string>;
  description?: Record<string, string>;
  targets?: PromotionTarget[];
  conditions?: PromotionCondition[];
  benefits?: PromotionBenefit[];
  expectedVersion?: number;
}

export type PromotionAction = 'schedule' | 'activate' | 'pause' | 'archive';

export function listPromotions(query: Query = {}): Promise<Paginated<BackendPromotion>> {
  return request<Paginated<BackendPromotion>>('/admin/pricing/promotions', { query });
}

export function getPromotion(id: string): Promise<{ promotion: BackendPromotion }> {
  return request<{ promotion: BackendPromotion }>(`/admin/pricing/promotions/${encodeURIComponent(id)}`);
}

export function createPromotion(payload: PromotionPayload): Promise<{ promotion: BackendPromotion; created: boolean }> {
  return request<{ promotion: BackendPromotion; created: boolean }>('/admin/pricing/promotions', { method: 'POST', body: payload });
}

export function updatePromotion(id: string, payload: PromotionPayload): Promise<{ promotion: BackendPromotion; created: boolean }> {
  return request<{ promotion: BackendPromotion; created: boolean }>(`/admin/pricing/promotions/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

export function transitionPromotion(id: string, action: PromotionAction, expectedVersion?: number): Promise<{ promotion: BackendPromotion }> {
  return request<{ promotion: BackendPromotion }>(`/admin/pricing/promotions/${encodeURIComponent(id)}/transition`, {
    method: 'POST',
    body: { action, expectedVersion },
  });
}

export function deletePromotion(id: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/admin/pricing/promotions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/**
 * Wire contract for `UpsertDailyOfferRequest` (Phase 04 §6): exactly one
 * sellable target and one line benefit (salePrice XOR percent) with a
 * forward-looking window of at most 7 days. `title`/`description` are
 * single-locale strings — the CMS copies the remaining locales.
 */
export interface DailyOfferPayload {
  sellableType?: SellableType;
  sellableId?: number | string;
  startsAt?: string | null;
  endsAt?: string | null;
  salePrice?: number | null;
  percent?: number | null;
  title?: string;
  description?: string;
  locale?: string;
  status?: 'draft' | 'active' | 'scheduled';
  priority?: number;
  exclusive?: boolean;
  displayPriority?: number;
  mediaRef?: string | null;
  internalNotes?: string | null;
  expectedVersion?: number;
}

export function listDailyOffers(query: Query = {}): Promise<Paginated<BackendPromotion>> {
  return request<Paginated<BackendPromotion>>('/admin/pricing/daily-offers', { query });
}

export function createDailyOffer(payload: DailyOfferPayload): Promise<{ dailyOffer: BackendPromotion; created: boolean }> {
  return request<{ dailyOffer: BackendPromotion; created: boolean }>('/admin/pricing/daily-offers', { method: 'POST', body: payload });
}

export function updateDailyOffer(id: string, payload: DailyOfferPayload): Promise<{ dailyOffer: BackendPromotion; created: boolean }> {
  return request<{ dailyOffer: BackendPromotion; created: boolean }>(`/admin/pricing/daily-offers/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

export function transitionDailyOffer(id: string, action: PromotionAction, expectedVersion?: number): Promise<{ dailyOffer: BackendPromotion }> {
  return request<{ dailyOffer: BackendPromotion }>(`/admin/pricing/daily-offers/${encodeURIComponent(id)}/transition`, {
    method: 'POST',
    body: { action, expectedVersion },
  });
}

export function deleteDailyOffer(id: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/admin/pricing/daily-offers/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// -----------------------------------------------------------------------------
// Admin — coupons (§18 / §29)
// -----------------------------------------------------------------------------

export interface BackendCoupon {
  id: string;
  code: string;
  name: string;
  benefitType: string;
  benefitLabel: string | null;
  type: string | null;
  value: number | null;
  percent: number | null;
  amount: number | null;
  cap: number | null;
  currency: string;
  promotionId: string | null;
  customerGroup: string | null;
  active: boolean;
  firstOrderOnly: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  minSubtotal: number | null;
  usageLimit: number | null;
  perUserLimit: number | null;
  usedCount: number;
  targets: PromotionTarget[];
  version: number;
}

export interface CouponPayload {
  code?: string;
  name?: string;
  benefitType?: string;
  percent?: number | null;
  amount?: number | null;
  cap?: number | null;
  promotionId?: number | string | null;
  customerGroup?: string | null;
  active?: boolean;
  firstOrderOnly?: boolean;
  startsAt?: string | null;
  expiresAt?: string | null;
  minSubtotal?: number | null;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  internalNotes?: string | null;
  targets?: PromotionTarget[];
  expectedVersion?: number;
}

export function listCoupons(query: Query = {}): Promise<Paginated<BackendCoupon>> {
  return request<Paginated<BackendCoupon>>('/admin/pricing/coupons', { query });
}

export function getCoupon(id: string): Promise<{ coupon: BackendCoupon }> {
  return request<{ coupon: BackendCoupon }>(`/admin/pricing/coupons/${encodeURIComponent(id)}`);
}

export function createCoupon(payload: CouponPayload): Promise<{ coupon: BackendCoupon; created: boolean }> {
  return request<{ coupon: BackendCoupon; created: boolean }>('/admin/pricing/coupons', { method: 'POST', body: payload });
}

export function updateCoupon(id: string, payload: CouponPayload): Promise<{ coupon: BackendCoupon; created: boolean }> {
  return request<{ coupon: BackendCoupon; created: boolean }>(`/admin/pricing/coupons/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

export function deleteCoupon(id: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/admin/pricing/coupons/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function listCouponReservations(query: Query = {}): Promise<Paginated<BackendCouponReservation>> {
  return request<Paginated<BackendCouponReservation>>('/admin/pricing/coupon-reservations', { query });
}

export function releaseCouponReservation(id: string, reason?: string | null): Promise<{ reservation: BackendCouponReservation }> {
  return request<{ reservation: BackendCouponReservation }>(`/admin/pricing/coupon-reservations/${encodeURIComponent(id)}/release`, {
    method: 'POST',
    body: { reason: reason ?? null },
  });
}

// -----------------------------------------------------------------------------
// Admin — per-customer pricing (§08 / §29)
// -----------------------------------------------------------------------------

export interface BackendCustomerAssignment {
  id: string;
  userId: string;
  group: string | null;
  groupLabel: string | null;
  priceListId: string | null;
  priceListCode: string | null;
  active: boolean;
  assignedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  notes: string | null;
  version: number;
}

export interface AssignCustomerPricingPayload {
  group?: string | null;
  priceListId?: number | string | null;
  expiresAt?: string | null;
  notes?: string | null;
}

export function listCustomerPricing(query: Query = {}): Promise<Paginated<BackendCustomerAssignment>> {
  return request<Paginated<BackendCustomerAssignment>>('/admin/pricing/customer-pricing', { query });
}

export function assignCustomerPricing(
  customerId: number | string,
  payload: AssignCustomerPricingPayload,
): Promise<{ assignment: BackendCustomerAssignment }> {
  return request<{ assignment: BackendCustomerAssignment }>(
    `/admin/pricing/customers/${encodeURIComponent(String(customerId))}/pricing`,
    { method: 'POST', body: payload },
  );
}

export function revokeCustomerPricing(assignmentId: string, reason?: string | null): Promise<{ assignment: BackendCustomerAssignment }> {
  return request<{ assignment: BackendCustomerAssignment }>(`/admin/pricing/customer-assignments/${encodeURIComponent(assignmentId)}/revoke`, {
    method: 'POST',
    body: { reason: reason ?? null },
  });
}

// -----------------------------------------------------------------------------
// Admin — tax (§21 / §29)
// -----------------------------------------------------------------------------

export interface BackendTaxConfiguration {
  id: string;
  name: string;
  mode: string;
  modeLabel: string | null;
  rate: string | null;
  currency: string;
  region: string | null;
  isDefault: boolean;
  active: boolean;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  notes: string | null;
  version: number;
}

export interface TaxPayload {
  name?: string;
  mode?: string;
  rate?: number | string | null;
  region?: string | null;
  active?: boolean;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  notes?: string | null;
  expectedVersion?: number;
}

export function listTaxConfigurations(query: Query = {}): Promise<Paginated<BackendTaxConfiguration>> {
  return request<Paginated<BackendTaxConfiguration>>('/admin/pricing/tax-configurations', { query });
}

export function createTaxConfiguration(payload: TaxPayload): Promise<{ tax: BackendTaxConfiguration }> {
  return request<{ tax: BackendTaxConfiguration }>('/admin/pricing/tax-configurations', { method: 'POST', body: payload });
}

export function updateTaxConfiguration(id: string, payload: TaxPayload): Promise<{ tax: BackendTaxConfiguration }> {
  return request<{ tax: BackendTaxConfiguration }>(`/admin/pricing/tax-configurations/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

// -----------------------------------------------------------------------------
// Admin — price history + base price + preview (§22/§25/§26 / §29)
// -----------------------------------------------------------------------------

export interface BackendPriceHistory {
  id: string;
  type: SellableType;
  sellableId: string;
  productId: string | null;
  variantId: string | null;
  priceListId: string | null;
  currency: string;
  previousPrice: number | null;
  newPrice: number;
  source: string;
  sourceLabel: string | null;
  reason: string | null;
  effectiveAt: string | null;
  actorId: string | null;
}

export interface BasePriceResult {
  changed: boolean;
  previousMinor: number | null;
  newMinor: number;
}

export function listPriceHistory(query: Query = {}): Promise<Paginated<BackendPriceHistory>> {
  return request<Paginated<BackendPriceHistory>>('/admin/pricing/price-history', { query });
}

export interface BasePricePayload {
  price?: number;
  priceMinor?: number;
  reason?: string | null;
  effectiveAt?: string | null;
}

export function recordBasePrice(type: SellableType, id: number | string, payload: BasePricePayload): Promise<BasePriceResult> {
  return request<BasePriceResult>(`/admin/pricing/sellables/${type}/${encodeURIComponent(String(id))}/base-price`, {
    method: 'POST',
    body: payload,
  });
}

/** Side-effect-free admin preview (§26) — returns a priced projection, not a snapshot. */
export interface BackendPreview {
  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  tax: { mode: string; rate: string | null; amount: number; net: number; addsToTotal: boolean; configured: boolean };
  coupon: CouponValidation | null;
  lines: Array<{
    sellableType: SellableType;
    sellableId: string;
    quantity: string;
    unitBase: number;
    unitFinal: number;
    lineDiscount: number;
    lineTotal: number;
    priceListCode: string | null;
    promotionId: string | null;
    promotionReference: string | null;
    tier: unknown | null;
    applied: unknown[];
  }>;
  appliedCart: unknown[];
  rejected: unknown[];
}

export interface PreviewInput {
  lines: QuoteLineInput[];
  couponCode?: string | null;
  customerUserId?: number | string | null;
  group?: string | null;
  asOf?: string | null;
}

export function previewPricing(input: PreviewInput): Promise<{ pricing: BackendPreview }> {
  return request<{ pricing: BackendPreview }>('/admin/pricing/preview', { method: 'POST', body: input });
}

// -----------------------------------------------------------------------------
// Admin — bulk prices (preview → confirm, §30) + import/export (§31)
// -----------------------------------------------------------------------------

export interface BackendBulkOperation {
  id: string;
  reference: string | null;
  mode: string;
  scopeType: string;
  scopeId: string | null;
  priceListId: string | null;
  operandValue: number | null;
  currency: string;
  status: string;
  previewCount: number;
  appliedCount: number;
  skippedCount: number;
  failedCount: number;
  summary: unknown;
  previewedAt: string | null;
  confirmedAt: string | null;
  finishedAt: string | null;
  items?: Array<{
    sellableType: SellableType;
    sellableId: string;
    previousUnitPrice: number | null;
    proposedUnitPrice: number;
  }>;
}

export type BulkMode = 'set_price' | 'percent_adjust' | 'fixed_adjust' | 'round_up' | 'round_down';

export interface BulkPreviewPayload {
  mode: BulkMode;
  scopeType: string;
  operandValue?: number | null;
  sellables?: QuoteLineInput[];
  categoryId?: number | string | null;
  brandId?: number | string | null;
  priceListId?: number | string | null;
  notes?: string | null;
}

export function listBulkOperations(query: Query = {}): Promise<Paginated<BackendBulkOperation>> {
  return request<Paginated<BackendBulkOperation>>('/admin/pricing/bulk', { query });
}

export function getBulkOperation(id: string): Promise<{ operation: BackendBulkOperation }> {
  return request<{ operation: BackendBulkOperation }>(`/admin/pricing/bulk/${encodeURIComponent(id)}`);
}

export function previewBulk(payload: BulkPreviewPayload): Promise<{ operation: BackendBulkOperation }> {
  return request<{ operation: BackendBulkOperation }>('/admin/pricing/bulk/preview', { method: 'POST', body: payload });
}

export function confirmBulk(id: string): Promise<{ operation: BackendBulkOperation; replayed: boolean }> {
  return request<{ operation: BackendBulkOperation; replayed: boolean }>(`/admin/pricing/bulk/${encodeURIComponent(id)}/confirm`, { method: 'POST' });
}

export interface BackendPriceImport {
  id: number;
  kind: string;
  status: string;
  totalRows: number;
  processedRows: number;
  createdRows: number;
  updatedRows: number;
  failedRows: number;
  summary: unknown;
  rows?: Array<{ rowNumber: number; sku: string | null; status: string; errors: string[] | null }>;
}

export function startPriceImport(form: FormData): Promise<BackendPriceImport> {
  return request<BackendPriceImport>('/admin/pricing/imports', { method: 'POST', body: form });
}

export function listPriceImports(query: Query = {}): Promise<Paginated<BackendPriceImport>> {
  return request<Paginated<BackendPriceImport>>('/admin/pricing/imports', { query });
}

export function getPriceImport(id: number | string): Promise<BackendPriceImport> {
  return request<BackendPriceImport>(`/admin/pricing/imports/${encodeURIComponent(String(id))}`);
}

/**
 * Absolute URL for a price export (CSV/JSON). The server streams a raw file body
 * with `no-store` headers, so it cannot go through the JSON `request()` parser.
 * Cookies carry the session, which makes this safe to open as a download.
 */
export function buildExportUrl(query: Query = {}): string {
  return buildApiUrl('/admin/pricing/exports', query);
}
