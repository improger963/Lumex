import { ApiError } from '../types';
import * as http from './pricing';

/**
 * HTTP transport for the V5 commercial engine (pricing / promotions / coupons /
 * tax) — spec §36.
 *
 * Every call goes to `/api/v1` and a failing backend call is surfaced UNCHANGED.
 * There is deliberately **no fallback**: an unreachable server must never
 * silently present stale or fabricated money, and the browser must never
 * recompute an authoritative quote (§03/§36).
 */

export const pricingTransport = {

  // ---- Public reads (§28) ------------------------------------------------
  // null in demo mode → the caller keeps its isolated demo price.
  getPriceCard(type: http.SellableType, id: number | string, qty?: number | string): Promise<http.BackendPriceCard | null> {
    return http.getPriceCard(type, id, qty).then((r) => r.price);
  },

  /** One batched read for a visible set; result keyed `"type:id"` (§28). */
  getPriceCards(
    items: readonly string[],
    qty?: number | string,
  ): Promise<Record<string, http.BackendPriceCard | null>> {
    return http.getPriceCards(items, qty).then((r) => r.prices);
  },

  getDailyOffer(): Promise<http.BackendDailyOffer | null> {
    return http.getDailyOffer().then((r) => r.offer);
  },

  createQuote(input: http.QuoteInput): Promise<http.BackendQuote> {
    return http.createQuote(input).then((r) => r.quote);
  },

  getQuote(publicId: string): Promise<http.BackendQuote> {
    return http.getQuote(publicId).then((r) => r.quote);
  },

  validateCoupon(code: string, lines?: http.QuoteLineInput[]): Promise<http.CouponValidation> {
    return http.validateCoupon(code, lines);
  },

  // ---- Admin: price lists + items + tiers (§07–§11) ----------------------
  listPriceLists(query: http.Query = {}) {
    return http.listPriceLists(query);
  },
  getPriceList(id: string) {
    return http.getPriceList(id);
  },
  createPriceList(payload: http.PriceListPayload) {
    return http.createPriceList(payload);
  },
  updatePriceList(id: string, payload: http.PriceListPayload) {
    return http.updatePriceList(id, payload);
  },
  retirePriceList(id: string, expectedVersion?: number) {
    return http.retirePriceList(id, expectedVersion);
  },
  replacePriceListItems(id: string, items: http.PriceListItemInput[], expectedVersion?: number) {
    return http.replacePriceListItems(id, items, expectedVersion);
  },
  listVolumeTiers(query: http.Query = {}) {
    return http.listVolumeTiers(query);
  },
  createVolumeTier(payload: http.VolumeTierPayload) {
    return http.createVolumeTier(payload);
  },
  updateVolumeTier(id: string, payload: http.VolumeTierPayload) {
    return http.updateVolumeTier(id, payload);
  },
  deleteVolumeTier(id: string, expectedVersion?: number) {
    return http.deleteVolumeTier(id, expectedVersion);
  },

  // ---- Admin: promotions + daily offers (§12–§20) ------------------------
  listPromotions(query: http.Query = {}) {
    return http.listPromotions(query);
  },
  getPromotion(id: string) {
    return http.getPromotion(id);
  },
  createPromotion(payload: http.PromotionPayload) {
    return http.createPromotion(payload);
  },
  updatePromotion(id: string, payload: http.PromotionPayload) {
    return http.updatePromotion(id, payload);
  },
  transitionPromotion(id: string, action: http.PromotionAction, expectedVersion?: number) {
    return http.transitionPromotion(id, action, expectedVersion);
  },
  deletePromotion(id: string) {
    return http.deletePromotion(id);
  },
  listDailyOffers(query: http.Query = {}) {
    return http.listDailyOffers(query);
  },
  createDailyOffer(payload: http.DailyOfferPayload) {
    return http.createDailyOffer(payload);
  },
  updateDailyOffer(id: string, payload: http.DailyOfferPayload) {
    return http.updateDailyOffer(id, payload);
  },
  transitionDailyOffer(id: string, action: http.PromotionAction, expectedVersion?: number) {
    return http.transitionDailyOffer(id, action, expectedVersion);
  },
  deleteDailyOffer(id: string) {
    return http.deleteDailyOffer(id);
  },

  // ---- Admin: coupons (§18) ----------------------------------------------
  listCoupons(query: http.Query = {}) {
    return http.listCoupons(query);
  },
  getCoupon(id: string) {
    return http.getCoupon(id);
  },
  createCoupon(payload: http.CouponPayload) {
    return http.createCoupon(payload);
  },
  updateCoupon(id: string, payload: http.CouponPayload) {
    return http.updateCoupon(id, payload);
  },
  deleteCoupon(id: string) {
    return http.deleteCoupon(id);
  },
  listCouponReservations(query: http.Query = {}) {
    return http.listCouponReservations(query);
  },
  releaseCouponReservation(id: string, reason?: string | null) {
    return http.releaseCouponReservation(id, reason);
  },

  // ---- Admin: per-customer pricing (§08) ---------------------------------
  listCustomerPricing(query: http.Query = {}) {
    return http.listCustomerPricing(query);
  },
  assignCustomerPricing(customerId: number | string, payload: http.AssignCustomerPricingPayload) {
    return http.assignCustomerPricing(customerId, payload);
  },
  revokeCustomerPricing(assignmentId: string, reason?: string | null) {
    return http.revokeCustomerPricing(assignmentId, reason);
  },

  // ---- Admin: tax (§21) --------------------------------------------------
  listTaxConfigurations(query: http.Query = {}) {
    return http.listTaxConfigurations(query);
  },
  createTaxConfiguration(payload: http.TaxPayload) {
    return http.createTaxConfiguration(payload);
  },
  updateTaxConfiguration(id: string, payload: http.TaxPayload) {
    return http.updateTaxConfiguration(id, payload);
  },

  // ---- Admin: history + base price + preview (§22/§25/§26) ---------------
  listPriceHistory(query: http.Query = {}) {
    return http.listPriceHistory(query);
  },
  recordBasePrice(type: http.SellableType, id: number | string, payload: http.BasePricePayload) {
    return http.recordBasePrice(type, id, payload);
  },
  previewPricing(input: http.PreviewInput) {
    return http.previewPricing(input);
  },

  // ---- Admin: bulk + import/export (§30/§31) -----------------------------
  listBulkOperations(query: http.Query = {}) {
    return http.listBulkOperations(query);
  },
  getBulkOperation(id: string) {
    return http.getBulkOperation(id);
  },
  previewBulk(payload: http.BulkPreviewPayload) {
    return http.previewBulk(payload);
  },
  confirmBulk(id: string) {
    return http.confirmBulk(id);
  },
  startPriceImport(form: FormData) {
    return http.startPriceImport(form);
  },
  listPriceImports(query: http.Query = {}) {
    return http.listPriceImports(query);
  },
  getPriceImport(id: number | string) {
    return http.getPriceImport(id);
  },
  exportPricesUrl(query: http.Query = {}): string {
    return http.buildExportUrl(query);
  },
};
