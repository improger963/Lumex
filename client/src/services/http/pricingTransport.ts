import { ApiError } from '../types';
import * as http from './pricing';
import { getApiTransport } from './client';

/**
 * Transport selector for the V5 commercial engine (pricing / promotions /
 * coupons / tax) — spec §36.
 *
 * Two explicit modes, never blended:
 *
 * - `VITE_API_TRANSPORT=mock` (default): the IndexedDB demo + `lib/pricing.ts`
 *   keep running exactly as before. The V5 server surfaces (price lists, live
 *   promotions, tax configs, bulk, import/export, reservations) have no demo
 *   equivalent, so those methods reject loudly via {@link backendOnly} rather
 *   than fabricating numbers.
 *
 * - `VITE_API_TRANSPORT=http`: every call goes to `/api/v1` and a failing
 *   backend call is surfaced UNCHANGED. There is deliberately **no fallback to
 *   mock prices**: an unreachable server must never silently present demo money,
 *   and the browser must never recompute an authoritative quote (§03/§36).
 *
 * {@link getPriceCard} is the one public read with a demo counterpart: in mock
 * mode it returns `null` so the storefront falls back to its isolated demo
 * pricing, while backend mode returns the server's authoritative card.
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

/** Guard for methods that only exist against the backend (§36). */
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

export const pricingTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---- Public reads (§28) ------------------------------------------------
  // null in demo mode → the caller keeps its isolated demo price.
  getPriceCard(type: http.SellableType, id: number | string, qty?: number | string): Promise<http.BackendPriceCard | null> {
    if (mode() !== 'http') return Promise.resolve(null);
    return http.getPriceCard(type, id, qty).then((r) => r.price);
  },

  getDailyOffer(): Promise<http.BackendDailyOffer | null> {
    if (mode() !== 'http') return Promise.resolve(null);
    return http.getDailyOffer().then((r) => r.offer);
  },

  createQuote(input: http.QuoteInput): Promise<http.BackendQuote> {
    if (mode() === 'http') return http.createQuote(input).then((r) => r.quote);
    return backendOnly<http.BackendQuote>('Authoritative quoting');
  },

  getQuote(publicId: string): Promise<http.BackendQuote> {
    if (mode() === 'http') return http.getQuote(publicId).then((r) => r.quote);
    return backendOnly<http.BackendQuote>('Quote re-read');
  },

  validateCoupon(code: string, lines?: http.QuoteLineInput[]): Promise<http.CouponValidation> {
    if (mode() === 'http') return http.validateCoupon(code, lines);
    return backendOnly<http.CouponValidation>('Coupon validation');
  },

  // ---- Admin: price lists + items + tiers (§07–§11) ----------------------
  listPriceLists(query: http.Query = {}) {
    if (mode() === 'http') return http.listPriceLists(query);
    return backendOnly<http.Paginated<http.BackendPriceList>>('Price lists');
  },
  getPriceList(id: string) {
    if (mode() === 'http') return http.getPriceList(id);
    return backendOnly<{ priceList: http.BackendPriceList }>('Price list');
  },
  createPriceList(payload: http.PriceListPayload) {
    if (mode() === 'http') return http.createPriceList(payload);
    return backendOnly<{ priceList: http.BackendPriceList; created: boolean }>('Create price list');
  },
  updatePriceList(id: string, payload: http.PriceListPayload) {
    if (mode() === 'http') return http.updatePriceList(id, payload);
    return backendOnly<{ priceList: http.BackendPriceList; created: boolean }>('Update price list');
  },
  retirePriceList(id: string, expectedVersion?: number) {
    if (mode() === 'http') return http.retirePriceList(id, expectedVersion);
    return backendOnly<{ priceList: http.BackendPriceList }>('Retire price list');
  },
  replacePriceListItems(id: string, items: http.PriceListItemInput[], expectedVersion?: number) {
    if (mode() === 'http') return http.replacePriceListItems(id, items, expectedVersion);
    return backendOnly<{ priceList: http.BackendPriceList; replaced: number; removed: number }>('Replace price list items');
  },
  listVolumeTiers(query: http.Query = {}) {
    if (mode() === 'http') return http.listVolumeTiers(query);
    return backendOnly<{ items: http.BackendVolumeTier[] }>('Volume tiers');
  },
  createVolumeTier(payload: http.VolumeTierPayload) {
    if (mode() === 'http') return http.createVolumeTier(payload);
    return backendOnly<{ tier: http.BackendVolumeTier; created: boolean }>('Create volume tier');
  },
  updateVolumeTier(id: string, payload: http.VolumeTierPayload) {
    if (mode() === 'http') return http.updateVolumeTier(id, payload);
    return backendOnly<{ tier: http.BackendVolumeTier; created: boolean }>('Update volume tier');
  },
  deleteVolumeTier(id: string, expectedVersion?: number) {
    if (mode() === 'http') return http.deleteVolumeTier(id, expectedVersion);
    return backendOnly<{ deleted: boolean }>('Delete volume tier');
  },

  // ---- Admin: promotions + daily offers (§12–§20) ------------------------
  listPromotions(query: http.Query = {}) {
    if (mode() === 'http') return http.listPromotions(query);
    return backendOnly<http.Paginated<http.BackendPromotion>>('Promotions');
  },
  getPromotion(id: string) {
    if (mode() === 'http') return http.getPromotion(id);
    return backendOnly<{ promotion: http.BackendPromotion }>('Promotion');
  },
  createPromotion(payload: http.PromotionPayload) {
    if (mode() === 'http') return http.createPromotion(payload);
    return backendOnly<{ promotion: http.BackendPromotion; created: boolean }>('Create promotion');
  },
  updatePromotion(id: string, payload: http.PromotionPayload) {
    if (mode() === 'http') return http.updatePromotion(id, payload);
    return backendOnly<{ promotion: http.BackendPromotion; created: boolean }>('Update promotion');
  },
  transitionPromotion(id: string, action: http.PromotionAction, expectedVersion?: number) {
    if (mode() === 'http') return http.transitionPromotion(id, action, expectedVersion);
    return backendOnly<{ promotion: http.BackendPromotion }>('Transition promotion');
  },
  deletePromotion(id: string) {
    if (mode() === 'http') return http.deletePromotion(id);
    return backendOnly<{ deleted: boolean }>('Delete promotion');
  },
  listDailyOffers(query: http.Query = {}) {
    if (mode() === 'http') return http.listDailyOffers(query);
    return backendOnly<http.Paginated<http.BackendPromotion>>('Daily offers');
  },
  createDailyOffer(payload: http.PromotionPayload) {
    if (mode() === 'http') return http.createDailyOffer(payload);
    return backendOnly<{ promotion: http.BackendPromotion; created: boolean }>('Create daily offer');
  },
  updateDailyOffer(id: string, payload: http.PromotionPayload) {
    if (mode() === 'http') return http.updateDailyOffer(id, payload);
    return backendOnly<{ promotion: http.BackendPromotion; created: boolean }>('Update daily offer');
  },
  transitionDailyOffer(id: string, action: http.PromotionAction, expectedVersion?: number) {
    if (mode() === 'http') return http.transitionDailyOffer(id, action, expectedVersion);
    return backendOnly<{ promotion: http.BackendPromotion }>('Transition daily offer');
  },
  deleteDailyOffer(id: string) {
    if (mode() === 'http') return http.deleteDailyOffer(id);
    return backendOnly<{ deleted: boolean }>('Delete daily offer');
  },

  // ---- Admin: coupons (§18) ----------------------------------------------
  listCoupons(query: http.Query = {}) {
    if (mode() === 'http') return http.listCoupons(query);
    return backendOnly<http.Paginated<http.BackendCoupon>>('Coupons');
  },
  getCoupon(id: string) {
    if (mode() === 'http') return http.getCoupon(id);
    return backendOnly<{ coupon: http.BackendCoupon }>('Coupon');
  },
  createCoupon(payload: http.CouponPayload) {
    if (mode() === 'http') return http.createCoupon(payload);
    return backendOnly<{ coupon: http.BackendCoupon; created: boolean }>('Create coupon');
  },
  updateCoupon(id: string, payload: http.CouponPayload) {
    if (mode() === 'http') return http.updateCoupon(id, payload);
    return backendOnly<{ coupon: http.BackendCoupon; created: boolean }>('Update coupon');
  },
  deleteCoupon(id: string) {
    if (mode() === 'http') return http.deleteCoupon(id);
    return backendOnly<{ deleted: boolean }>('Delete coupon');
  },
  listCouponReservations(query: http.Query = {}) {
    if (mode() === 'http') return http.listCouponReservations(query);
    return backendOnly<http.Paginated<http.BackendCouponReservation>>('Coupon reservations');
  },
  releaseCouponReservation(id: string, reason?: string | null) {
    if (mode() === 'http') return http.releaseCouponReservation(id, reason);
    return backendOnly<{ reservation: http.BackendCouponReservation }>('Release coupon reservation');
  },

  // ---- Admin: per-customer pricing (§08) ---------------------------------
  listCustomerPricing(query: http.Query = {}) {
    if (mode() === 'http') return http.listCustomerPricing(query);
    return backendOnly<http.Paginated<http.BackendCustomerAssignment>>('Customer pricing');
  },
  assignCustomerPricing(customerId: number | string, payload: http.AssignCustomerPricingPayload) {
    if (mode() === 'http') return http.assignCustomerPricing(customerId, payload);
    return backendOnly<{ assignment: http.BackendCustomerAssignment }>('Assign customer pricing');
  },
  revokeCustomerPricing(assignmentId: string, reason?: string | null) {
    if (mode() === 'http') return http.revokeCustomerPricing(assignmentId, reason);
    return backendOnly<{ assignment: http.BackendCustomerAssignment }>('Revoke customer pricing');
  },

  // ---- Admin: tax (§21) --------------------------------------------------
  listTaxConfigurations(query: http.Query = {}) {
    if (mode() === 'http') return http.listTaxConfigurations(query);
    return backendOnly<http.Paginated<http.BackendTaxConfiguration>>('Tax configurations');
  },
  createTaxConfiguration(payload: http.TaxPayload) {
    if (mode() === 'http') return http.createTaxConfiguration(payload);
    return backendOnly<{ tax: http.BackendTaxConfiguration }>('Create tax configuration');
  },
  updateTaxConfiguration(id: string, payload: http.TaxPayload) {
    if (mode() === 'http') return http.updateTaxConfiguration(id, payload);
    return backendOnly<{ tax: http.BackendTaxConfiguration }>('Update tax configuration');
  },

  // ---- Admin: history + base price + preview (§22/§25/§26) ---------------
  listPriceHistory(query: http.Query = {}) {
    if (mode() === 'http') return http.listPriceHistory(query);
    return backendOnly<http.Paginated<http.BackendPriceHistory>>('Price history');
  },
  recordBasePrice(type: http.SellableType, id: number | string, payload: http.BasePricePayload) {
    if (mode() === 'http') return http.recordBasePrice(type, id, payload);
    return backendOnly<http.BasePriceResult>('Record base price');
  },
  previewPricing(input: http.PreviewInput) {
    if (mode() === 'http') return http.previewPricing(input);
    return backendOnly<{ pricing: http.BackendPreview }>('Pricing preview');
  },

  // ---- Admin: bulk + import/export (§30/§31) -----------------------------
  listBulkOperations(query: http.Query = {}) {
    if (mode() === 'http') return http.listBulkOperations(query);
    return backendOnly<http.Paginated<http.BackendBulkOperation>>('Bulk operations');
  },
  getBulkOperation(id: string) {
    if (mode() === 'http') return http.getBulkOperation(id);
    return backendOnly<{ operation: http.BackendBulkOperation }>('Bulk operation');
  },
  previewBulk(payload: http.BulkPreviewPayload) {
    if (mode() === 'http') return http.previewBulk(payload);
    return backendOnly<{ operation: http.BackendBulkOperation }>('Bulk preview');
  },
  confirmBulk(id: string) {
    if (mode() === 'http') return http.confirmBulk(id);
    return backendOnly<{ operation: http.BackendBulkOperation; replayed: boolean }>('Bulk confirm');
  },
  startPriceImport(form: FormData) {
    if (mode() === 'http') return http.startPriceImport(form);
    return backendOnly<http.BackendPriceImport>('Price import');
  },
  listPriceImports(query: http.Query = {}) {
    if (mode() === 'http') return http.listPriceImports(query);
    return backendOnly<http.Paginated<http.BackendPriceImport>>('Price imports');
  },
  getPriceImport(id: number | string) {
    if (mode() === 'http') return http.getPriceImport(id);
    return backendOnly<http.BackendPriceImport>('Price import');
  },
  exportPricesUrl(query: http.Query = {}): string {
    if (mode() !== 'http') {
      throw new ApiError(501, 'NOT_IMPLEMENTED', 'Price export requires VITE_API_TRANSPORT=http');
    }
    return http.buildExportUrl(query);
  },
};
