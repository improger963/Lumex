import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { priceLabelsTransport } from '../../services/http/priceLabelsTransport';
import type {
  PriceLabelData,
  PriceLabelTemplatePayload,
  SellableTarget,
} from '../../lib/priceLabels/types';
import type { PrintLogEntry } from '../../services/http/priceLabels';
import { useAuthStore } from '../../store/authStore';

/**
 * React Query bindings for the Visual Price Label Designer (§12).
 *
 * Reads reuse the shared `queryKeys.priceLabels` family and every template write
 * invalidates it through `invalidateDomain(queryClient, 'priceLabelTemplateChanged')`
 * so an open designer, the template list and the audit trail stay in sync without a
 * manual refetch — the same invalidation discipline every other admin slice uses.
 * Batch label resolution and the print log are pure mutations: they return data or
 * acknowledge a print and intentionally invalidate nothing (no product row changes,
 * no catalog mutation).
 */

function useHasAny(...capabilities: string[]): boolean {
  const status = useAuthStore((s) => s.sessionStatus);
  const permissions = useAuthStore((s) => s.permissions);
  if (status !== 'authenticated') return false;
  // Permissions are still hydrating → optimistically allow so the read fires and the
  // server (the real authority) answers 403 if it disagrees; a resolved list that
  // lacks the capability gates the request off entirely.
  if (permissions === null) return true;
  return capabilities.some((c) => permissions.includes(c));
}

export function useCanViewPriceLabels(): boolean {
  return useHasAny('priceLabels', 'priceLabels.manage');
}

export function useCanManagePriceLabels(): boolean {
  return useHasAny('priceLabels.manage');
}

export function usePriceLabelTemplates() {
  const enabled = useCanViewPriceLabels();
  return useQuery({
    queryKey: queryKeys.priceLabels.templates,
    queryFn: () => priceLabelsTransport.listTemplates(),
    enabled,
    staleTime: 30_000,
  });
}

export function usePriceLabelTemplate(id: string | null) {
  return useQuery({
    queryKey: queryKeys.priceLabels.template(id ?? undefined),
    queryFn: () => priceLabelsTransport.getTemplate(id as string),
    enabled: Boolean(id),
    staleTime: 15_000,
  });
}

export function useCreatePriceLabelTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: PriceLabelTemplatePayload) => priceLabelsTransport.createTemplate(payload),
    onSuccess: (created) => {
      invalidateDomain(queryClient, 'priceLabelTemplateChanged', { entityId: created.id });
    },
  });
}

export function useUpdatePriceLabelTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<PriceLabelTemplatePayload> }) =>
      priceLabelsTransport.updateTemplate(id, payload),
    onSuccess: (updated) => {
      invalidateDomain(queryClient, 'priceLabelTemplateChanged', { entityId: updated.id });
    },
  });
}

export function useDuplicatePriceLabelTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => priceLabelsTransport.duplicateTemplate(id),
    onSuccess: (copy) => {
      invalidateDomain(queryClient, 'priceLabelTemplateChanged', { entityId: copy.id });
    },
  });
}

export function useSetDefaultPriceLabelTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => priceLabelsTransport.setDefaultTemplate(id),
    onSuccess: () => {
      // The default flag moves from one row to another, so the whole list busts.
      invalidateDomain(queryClient, 'priceLabelTemplateChanged');
    },
  });
}

export function useDeletePriceLabelTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => priceLabelsTransport.deleteTemplate(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'priceLabelTemplateChanged', { entityId: id });
    },
  });
}

/**
 * POST /admin/price-labels/labels — one bounded batch (§10). Returns the keyed map
 * directly; callers use it immediately to render/PDF/print and NEVER persist it, so
 * a sticker always carries freshly resolved money rather than a cache (§6).
 */
export function useResolvePriceLabels() {
  return useMutation({
    mutationFn: (targets: SellableTarget[]): Promise<Record<string, PriceLabelData>> =>
      priceLabelsTransport.resolveLabels(targets),
  });
}

export function useLogPriceLabelPrint() {
  return useMutation({
    mutationFn: (entry: PrintLogEntry) => priceLabelsTransport.logPrint(entry),
  });
}
