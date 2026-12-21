/**
 * BUG-017 — a product discount has to reach the promotion engine.
 *
 * The campaign editor used to save a product discount through `adminUpdateProduct`,
 * a catalog endpoint that has no `discount` field: the request was validated, the
 * unknown key dropped and a 200 came back, so the screen reported a discount that
 * was never stored. These tests pin the replacement seam: one campaign per save,
 * written to `/admin/pricing/promotions` with one product target per member, and
 * reported back from the server's own response instead of from the typed input.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import * as http from '../http/client';
import { bulkSetDiscountsActive, saveProductCampaign } from '../http/promotions';
import {
  adminPatchProducts,
  adminRunProductOperation,
  toProductPatchBody,
} from '../http/catalog';
import { describeBulkDiscountOutcome } from '../../lib/promotions';
import { usePromotionAction, useSaveProductPromotion } from '../../hooks/admin/useAdminPromotions';
import { queryKeys } from '../../lib/queryKeys';
import {
  ApiError,
  type ProductBulkPatch,
  type ProductDiscount,
  type ProductPayload,
} from '../types';

vi.mock('../http/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../http/client')>();
  return { ...actual, request: vi.fn() };
});

const DISCOUNT: ProductDiscount = { type: 'percent', value: 20, active: true };

/** What PromotionResource answers for a saved campaign, loaded rule set included. */
function savedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '77',
    reference: 'P-77',
    status: 'active',
    statusLabel: 'Active',
    effectiveStatus: 'active',
    priority: 10,
    isExclusive: false,
    isDailyOffer: false,
    displayPriority: null,
    mediaRef: null,
    startsAt: null,
    endsAt: null,
    usageLimit: null,
    perCustomerLimit: null,
    usedCount: 0,
    title: { hy: 'Winter', ru: 'Winter' },
    description: null,
    targets: [
      { type: 'product', id: '15', exclude: false },
      { type: 'product', id: '16', exclude: false },
    ],
    conditions: [],
    benefits: [{ type: 'percent', percent: 20, amount: null, salePrice: null, cap: null }],
    version: 2,
    internalNotes: null,
    createdAt: '2026-12-21T09:00:00+04:00',
    updatedAt: '2026-12-21T09:00:00+04:00',
    ...overrides,
  };
}

function requestBody(): Record<string, unknown> {
  const call = vi.mocked(http.request).mock.calls.at(-1);
  return (call?.[1] as { body: Record<string, unknown> }).body;
}

describe('saveProductCampaign writes through the promotion engine', () => {
  beforeEach(() => vi.mocked(http.request).mockReset());

  it('creates one campaign carrying every selected product', async () => {
    vi.mocked(http.request).mockResolvedValue({ promotion: savedRow(), created: true });

    const result = await saveProductCampaign({ productIds: ['15', '16'], discount: DISCOUNT });

    const call = vi.mocked(http.request).mock.calls[0];
    expect(call[0]).toBe('/admin/pricing/promotions');
    expect((call[1] as { method: string }).method).toBe('POST');

    const body = requestBody();
    expect(body.targets).toEqual([
      { type: 'product', id: '15' },
      { type: 'product', id: '16' },
    ]);
    expect(body.benefits).toEqual([{ type: 'percent', percent: 20 }]);
    // Operator intent only — window arithmetic stays on the server (§17).
    expect(body.status).toBe('active');

    // Reported from the stored row, not from what was typed.
    expect(result).toMatchObject({
      campaignId: '77',
      created: true,
      status: 'active',
      effectiveStatus: 'active',
      productIds: ['15', '16'],
      benefit: { type: 'percent', value: 20 },
    });
  });

  it('patches the existing campaign with its own version token', async () => {
    vi.mocked(http.request).mockResolvedValue({ promotion: savedRow(), created: false });

    await saveProductCampaign({
      productIds: ['15', '16'],
      discount: { ...DISCOUNT, type: 'fixed', value: 300 },
      campaignId: '77',
      expectedVersion: 2,
    });

    const call = vi.mocked(http.request).mock.calls[0];
    expect(call[0]).toBe('/admin/pricing/promotions/77');
    expect((call[1] as { method: string }).method).toBe('PATCH');
    expect(requestBody()).toMatchObject({
      benefits: [{ type: 'fixed', amount: 300 }],
      expectedVersion: 2,
    });
  });

  it('refuses to save a campaign with no member', async () => {
    await expect(
      saveProductCampaign({ productIds: [], discount: DISCOUNT, campaignId: '77' }),
    ).rejects.toMatchObject({ status: 422, code: 'TARGET_REQUIRED' });

    // Sending empty targets would strip every product from the stored campaign.
    expect(http.request).not.toHaveBeenCalled();
  });

  it('reports a paused campaign as inactive rather than as a live discount', async () => {
    vi.mocked(http.request).mockResolvedValue({
      promotion: savedRow({ status: 'paused', effectiveStatus: 'paused' }),
      created: false,
    });

    const result = await saveProductCampaign({
      productIds: ['15', '16'],
      discount: { ...DISCOUNT, active: false },
      campaignId: '77',
    });

    expect(requestBody().status).toBe('paused');
    expect(result.effectiveStatus).toBe('paused');
  });

  it('never invents a benefit the server did not return', async () => {
    vi.mocked(http.request).mockResolvedValue({
      promotion: savedRow({ targets: null, benefits: null, status: 'draft', effectiveStatus: 'draft' }),
      created: true,
    });

    const result = await saveProductCampaign({ productIds: ['15'], discount: DISCOUNT });

    expect(result.benefit).toBeNull();
    expect(result.status).toBe('draft');
    expect(result.campaignId).toBe('77');
  });
});

describe('the catalog endpoint is no longer a discount writer', () => {
  it('sends no discount key on a product patch', () => {
    // The stale call shape from before BUG-017: the field is gone from the
    // contract, and the wire body must not grow it back.
    const body = toProductPatchBody({
      price: 1000,
      discount: DISCOUNT,
    } as unknown as ProductPayload);

    expect(body).not.toHaveProperty('discount');
  });
});

describe('useSaveProductPromotion busts the pricing and discount caches', () => {
  beforeEach(() => vi.mocked(http.request).mockReset());

  it('invalidates the price card and the Discounts worklist on success', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.priceCard('product', '15'), { price: 800 });
    queryClient.setQueryData(queryKeys.admin.discounts, []);
    queryClient.setQueryData(queryKeys.pricing.promotions, []);
    vi.mocked(http.request).mockResolvedValue({ promotion: savedRow(), created: true });

    const { result } = renderHook(() => useSaveProductPromotion(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });

    await result.current.mutateAsync({ productIds: ['15', '16'], discount: DISCOUNT });

    await waitFor(() => {
      expect(queryClient.getQueryState(queryKeys.priceCard('product', '15'))).toMatchObject({
        isInvalidated: true,
      });
      expect(queryClient.getQueryState(queryKeys.admin.discounts)).toMatchObject({
        isInvalidated: true,
      });
      expect(queryClient.getQueryState(queryKeys.pricing.promotions)).toMatchObject({
        isInvalidated: true,
      });
    });

    expect(vi.mocked(http.request).mock.calls.map(([path]) => path)).toEqual([
      '/admin/pricing/promotions',
    ]);
  });

  it('fails instead of reporting a success that touched nothing', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useSaveProductPromotion(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });

    await expect(
      result.current.mutateAsync({ productIds: [], discount: DISCOUNT }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(http.request).not.toHaveBeenCalled();
  });
});

describe('usePromotionAction moves the campaign, never the product rows', () => {
  beforeEach(() => vi.mocked(http.request).mockReset());

  const members = [
    { id: '15', discount: { ...DISCOUNT, campaignId: '77' } },
    { id: '16', discount: { ...DISCOUNT, campaignId: '77' } },
  ];

  function hook() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    return {
      queryClient,
      ...renderHook(() => usePromotionAction(), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
      }),
    };
  }

  it('pauses through the audited lifecycle endpoint', async () => {
    vi.mocked(http.request).mockResolvedValue({
      promotion: savedRow({ status: 'paused', effectiveStatus: 'paused' }),
    });

    const { result } = hook();
    const saved = await result.current.mutateAsync({ members, action: 'pause' });

    // One lifecycle call for the whole campaign, instead of a product patch per member.
    expect(vi.mocked(http.request).mock.calls.map(([path]) => path)).toEqual([
      '/admin/pricing/promotions/77/transition',
    ]);
    expect((vi.mocked(http.request).mock.calls[0][1] as { body: unknown }).body).toMatchObject({
      action: 'pause',
    });
    expect(saved).toMatchObject({ campaignId: '77', effectiveStatus: 'paused' });
  });

  it('archives through the same state machine', async () => {
    vi.mocked(http.request).mockResolvedValue({
      promotion: savedRow({ status: 'archived', effectiveStatus: 'archived' }),
    });

    const { result } = hook();
    await result.current.mutateAsync({ members, action: 'archive' });

    expect(vi.mocked(http.request).mock.calls[0][0]).toBe('/admin/pricing/promotions/77/transition');
  });

  it('refuses to report success for members that carry no discount', async () => {
    const { result, queryClient } = hook();
    queryClient.setQueryData(queryKeys.admin.discounts, []);

    await expect(
      result.current.mutateAsync({ members: [{ id: '15' }], action: 'pause' }),
    ).rejects.toMatchObject({ status: 409, code: 'PROMOTION_NOT_APPLIED' });

    expect(http.request).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(queryKeys.admin.discounts)).not.toMatchObject({
      isInvalidated: true,
    });
  });
});

describe('the directory cannot write a discount onto a product row', () => {
  beforeEach(() => vi.mocked(http.request).mockReset());

  const productRow = {
    id: 15,
    slug: 'a',
    sku: 'LX-15',
    name: { hy: 'A', ru: 'A' },
    price: 1000,
    priceMinor: 100000,
    active: true,
  };

  /** The patch shape the directory used to stage; the type no longer allows it. */
  const discountPatch = { discount: DISCOUNT } as unknown as ProductBulkPatch;

  it('refuses a staged operation per row instead of listing it as applied', async () => {
    vi.mocked(http.request).mockResolvedValue(productRow);

    const results = await adminRunProductOperation(
      { operationId: 'op-1', ids: ['15'], operation: { kind: 'update', patch: discountPatch } },
      false,
    );

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ id: '15', errorCode: 'NOT_IMPLEMENTED' });
    // Only the read ran: an empty write body is what used to come back as a success.
    expect(vi.mocked(http.request)).toHaveBeenCalledTimes(1);
  });

  it('refuses the direct bulk verb before issuing any request', async () => {
    await expect(adminPatchProducts(['15'], discountPatch)).rejects.toMatchObject({
      code: 'NOT_IMPLEMENTED',
    });
    expect(http.request).not.toHaveBeenCalled();
  });
});

describe('bulk discount reporting reflects the engine, not the intent', () => {
  beforeEach(() => vi.mocked(http.request).mockReset());

  it('separates moved rows from refused ones', () => {
    expect(describeBulkDiscountOutcome({ updated: ['15', '16'], failed: [] })).toEqual({
      kind: 'applied',
      changed: 2,
      refused: 0,
    });
    expect(
      describeBulkDiscountOutcome({ updated: ['15'], failed: [{ id: '16', reason: 'WINDOW_REQUIRED' }] }),
    ).toEqual({ kind: 'partial', changed: 1, refused: 1 });
    expect(
      describeBulkDiscountOutcome({ updated: [], failed: [{ id: '16', reason: 'WINDOW_REQUIRED' }] }),
    ).toEqual({ kind: 'noop', changed: 0, refused: 1 });
  });

  it('counts the rows the server re-read after the write', async () => {
    vi.mocked(http.request).mockResolvedValue({
      updated: [{ id: 15 }, { id: 16 }],
      failed: [{ id: '17', reason: 'WINDOW_REQUIRED' }],
    });

    await expect(bulkSetDiscountsActive(['15', '16', '17'], true)).resolves.toEqual({
      updated: ['15', '16'],
      failed: [{ id: '17', reason: 'WINDOW_REQUIRED' }],
    });
    expect(vi.mocked(http.request).mock.calls[0][0]).toBe('/admin/pricing/product-discounts/bulk');
  });
});
