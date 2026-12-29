import type {
  PriceLabelData,
  PriceLabelTemplate,
  PriceLabelTemplatePayload,
  SellableTarget,
} from '../../lib/priceLabels/types';
import { request } from './client';

/**
 * Price-label designer over the real backend contract (§12).
 *
 * Two clearly separated surfaces mirror the server policy:
 *   • Template CRUD lives under `/admin/price-labels/templates` and is admin-only
 *     (`priceLabels.manage`); the optimistic-lock `expectedVersion` travels with
 *     every save so a concurrent edit answers `409 VERSION_CONFLICT` unchanged.
 *   • Batch data resolution + the print log live under `/admin/price-labels/...`
 *     and are open to any holder of `priceLabels` OR `priceLabels.manage` so
 *     product staff can generate and print without ever editing a template.
 *
 * There is deliberately no fallback and no cache of prices: `resolveLabels` asks
 * the server to re-run the pricing engine for the exact targets on every call, so
 * a sticker is never produced from a stale client value (§6). Requests are bounded
 * (max 200 targets server-side), never one-per-product (§10).
 */

const BASE = '/admin/price-labels';
const TEMPLATES = `${BASE}/templates`;

type TemplatePage = { items: PriceLabelTemplate[] };
type LabelsPage = { items: Record<string, PriceLabelData> };

export function listTemplates(): Promise<PriceLabelTemplate[]> {
  return request<TemplatePage>(TEMPLATES).then((page) => page.items ?? []);
}

export function getTemplate(id: string): Promise<PriceLabelTemplate> {
  return request<PriceLabelTemplate>(`${TEMPLATES}/${encodeURIComponent(id)}`);
}

export function createTemplate(payload: PriceLabelTemplatePayload): Promise<PriceLabelTemplate> {
  return request<PriceLabelTemplate>(TEMPLATES, { method: 'POST', body: payload });
}

export function updateTemplate(
  id: string,
  payload: Partial<PriceLabelTemplatePayload>,
): Promise<PriceLabelTemplate> {
  return request<PriceLabelTemplate>(`${TEMPLATES}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

/** POST .../templates/{id}/duplicate — server-suffixed copy, returns the new row. */
export function duplicateTemplate(id: string): Promise<PriceLabelTemplate> {
  return request<PriceLabelTemplate>(`${TEMPLATES}/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
  });
}

/** POST .../templates/{id}/default — atomically makes this the sole default. */
export function setDefaultTemplate(id: string): Promise<PriceLabelTemplate> {
  return request<PriceLabelTemplate>(`${TEMPLATES}/${encodeURIComponent(id)}/default`, {
    method: 'POST',
  });
}

export function deleteTemplate(id: string): Promise<void> {
  return request<void>(`${TEMPLATES}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/**
 * POST /admin/price-labels/labels — one bounded batch resolve (§10). Returns a map
 * keyed "type:id" so the caller reads each row back by target without relying on
 * array ordering. The response is the ONLY source of label money (§6).
 */
export function resolveLabels(targets: SellableTarget[]): Promise<Record<string, PriceLabelData>> {
  return request<LabelsPage>(`${BASE}/labels`, {
    method: 'POST',
    body: { targets },
    timeoutMs: 20_000,
  }).then((res) => res.items ?? {});
}

export interface PrintLogEntry {
  templateId: string | null;
  labelCount: number;
  mode: 'standard' | 'thermal';
  languages: string[];
}

/** POST /admin/price-labels/print-log — record a batch that reached a printer (§12). */
export function logPrint(entry: PrintLogEntry): Promise<{ recorded: boolean }> {
  return request<{ recorded: boolean }>(`${BASE}/print-log`, {
    method: 'POST',
    body: {
      templateId: entry.templateId === null ? undefined : Number(entry.templateId),
      labelCount: entry.labelCount,
      mode: entry.mode,
      languages: entry.languages,
    },
  });
}
