import type {
  PriceLabelData,
  PriceLabelTemplate,
  PriceLabelTemplatePayload,
  SellableTarget,
} from '../../lib/priceLabels/types';
import * as http from './priceLabels';

/**
 * HTTP transport for the price-label slice (§12).
 *
 * Thin, honest wrapper over the `priceLabels` module: every call goes straight to
 * the real backend and a failing call is surfaced UNCHANGED. There is no demo
 * template list, no mock label data and no client-side price fallback — an
 * unreachable server must never let an operator print a sticker that looks real but
 * was invented locally (§6). Realtime publishing of template changes is the
 * server's job (admin-only channel), so the transport does not echo it; the react
 * hooks invalidate the query families instead.
 */

export const priceLabelsTransport = {
  listTemplates(): Promise<PriceLabelTemplate[]> {
    return http.listTemplates();
  },

  getTemplate(id: string): Promise<PriceLabelTemplate> {
    return http.getTemplate(id);
  },

  createTemplate(payload: PriceLabelTemplatePayload): Promise<PriceLabelTemplate> {
    return http.createTemplate(payload);
  },

  updateTemplate(id: string, payload: Partial<PriceLabelTemplatePayload>): Promise<PriceLabelTemplate> {
    return http.updateTemplate(id, payload);
  },

  duplicateTemplate(id: string): Promise<PriceLabelTemplate> {
    return http.duplicateTemplate(id);
  },

  setDefaultTemplate(id: string): Promise<PriceLabelTemplate> {
    return http.setDefaultTemplate(id);
  },

  deleteTemplate(id: string): Promise<void> {
    return http.deleteTemplate(id);
  },

  resolveLabels(targets: SellableTarget[]): Promise<Record<string, PriceLabelData>> {
    return http.resolveLabels(targets);
  },

  logPrint(entry: http.PrintLogEntry): Promise<{ recorded: boolean }> {
    return http.logPrint(entry);
  },
};
