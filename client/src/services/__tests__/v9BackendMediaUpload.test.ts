/**
 * V9 §2 — the media upload contract.
 *
 * The HTTP media module is mocked so the branch under test runs without a
 * server: a screen that posts only a data URL is refused with
 * `MEDIA_FILE_REQUIRED` rather than sending the base64 string as if it were
 * bytes, while a screen that hands over a real `File` posts it as multipart.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as http from '../http/client';
import { catalogTransport } from '../http/catalogTransport';
import { toProductPatchBody, toProductWriteBody } from '../http/catalog';
import { ApiError, type ProductPayload } from '../types';
import type { BackendMediaAsset } from '../http/media';
import { uploadMediaAsset } from '../http/media';
import { mediaTransport } from '../http/mediaTransport';

vi.mock('../http/media', () => ({ uploadMediaAsset: vi.fn() }));

const DATA_URL = 'data:image/webp;base64,AAAAAAAA';
const ALT = { hy: '', ru: '' };

const STORED: BackendMediaAsset = {
  id: 'asset-1',
  url: '/storage/media/heroes/a.webp',
  filename: 'a.webp',
  alt: ALT,
  createdAt: '2026-12-17T09:00:00',
  folder: 'heroes',
  visibility: 'public',
};

describe('V9 media upload demands the real file', () => {
  it('refuses an upload whose only source is a data URL', async () => {
    await expect(
      mediaTransport.upload({ url: DATA_URL, filename: 'a.webp', alt: ALT }),
    ).rejects.toMatchObject({ status: 400, code: 'MEDIA_FILE_REQUIRED' });
    expect(uploadMediaAsset).not.toHaveBeenCalled();
  });

  it('posts the actual bytes for a real file', async () => {
    vi.mocked(uploadMediaAsset).mockResolvedValue(STORED);
    const file = new File(['bytes'], 'hero.webp', { type: 'image/webp' });

    await expect(
      mediaTransport.upload({ file, filename: 'hero.webp', alt: ALT, folder: 'heroes' }),
    ).resolves.toBe(STORED);

    expect(uploadMediaAsset).toHaveBeenCalledWith({
      file,
      filename: 'hero.webp',
      alt: ALT,
      folder: 'heroes',
    });
  });
});

const PRODUCT_PAYLOAD: ProductPayload = {
  slug: 'bug-015', sku: 'LX-015', name: { hy: 'Draft', ru: '' },
  description: ALT, categoryId: '15', brandId: '', price: 1200,
  images: [], specs: [], stock: 0, active: false, attributes: { power: 0, grounded: false },
};
const PRODUCT_ROW = {
  ...PRODUCT_PAYLOAD, id: '15', version: 2, priceMinor: 120000,
  currency: 'AMD', variants: [], createdAt: null, updatedAt: null,
};

describe('BUG-015 catalog saves and media recovery', () => {
  afterEach(() => vi.restoreAllMocks());

  it('writes typed attributes and distinguishes omitted from explicitly cleared category values', () => {
    expect(toProductWriteBody(PRODUCT_PAYLOAD)).toMatchObject({
      price: 1200, status: 'draft', categoryId: 15, attributes: { power: 0, grounded: false },
    });
    expect(toProductPatchBody({ attributes: {} })).toEqual({ attributes: {} });
    expect(toProductPatchBody({ categoryId: '' })).toEqual({ categoryId: null });
    expect(toProductPatchBody({ price: 1200 })).toEqual({ price: 1200 });
  });

  it('retains completed uploads and retries the saved product without reuploading or deleting images early', async () => {
    const completed = '/storage/products/completed.webp';
    const pending = '/storage/products/pending.webp';
    const previous = '/storage/products/previous.webp';
    const request = vi.spyOn(http, 'request')
      .mockResolvedValueOnce(PRODUCT_ROW)
      .mockResolvedValueOnce({ items: [{ id: 'old', url: previous }] })
      .mockResolvedValueOnce({ id: 'complete', url: completed })
      .mockRejectedValueOnce(new ApiError(503, 'NETWORK_ERROR', 'Upload failed'));
    const failure = await catalogTransport.adminCreateProduct({
      ...PRODUCT_PAYLOAD, images: [DATA_URL, pending],
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: 'PRODUCT_SAVE_PARTIAL', details: {
      productId: '15', version: 2, images: [completed, pending],
    } });
    expect(request.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
    request.mockResolvedValueOnce({ ...PRODUCT_ROW, version: 3 })
      .mockResolvedValueOnce({ items: [{ id: 'old', url: previous }, { id: 'complete', url: completed }] })
      .mockResolvedValueOnce({ id: 'pending', url: pending })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ ...PRODUCT_ROW, version: 3, images: [{ id: 'complete', url: completed }, { id: 'pending', url: pending }] });
    await expect(catalogTransport.adminUpdateProduct('15', {
      ...PRODUCT_PAYLOAD, images: [completed, pending], expectedVersion: 2,
    })).resolves.toMatchObject({ id: '15', images: [completed, pending] });
    expect(request.mock.calls.filter(([path, options]) => path === '/admin/catalog/products' && options?.method === 'POST')).toHaveLength(1);
    expect(request.mock.calls.filter(([, options]) => options?.body instanceof FormData)).toHaveLength(3);
  });

  it('retains normalized image URLs when the final product read fails', async () => {
    const completed = '/storage/products/completed.webp';
    vi.spyOn(http, 'request').mockResolvedValueOnce(PRODUCT_ROW)
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ id: 'complete', url: completed })
      .mockRejectedValueOnce(new ApiError(503, 'NETWORK_ERROR', 'Read failed'));
    await expect(catalogTransport.adminCreateProduct({ ...PRODUCT_PAYLOAD, images: [DATA_URL] }))
      .rejects.toMatchObject({ code: 'PRODUCT_SAVE_PARTIAL', details: { productId: '15', images: [completed] } });
  });

  it('does not wrap a rejected product insert as a partial save', async () => {
    const error = new ApiError(422, 'MISSING_REQUIRED_ATTRIBUTE', 'Required', { attributeCode: 'power' });
    const request = vi.spyOn(http, 'request').mockRejectedValueOnce(error);
    await expect(catalogTransport.adminCreateProduct(PRODUCT_PAYLOAD)).rejects.toBe(error);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('uses the protected staff projection for preview without weakening public reads', async () => {
    const request = vi.spyOn(http, 'request').mockResolvedValue(PRODUCT_ROW);
    await catalogTransport.getProduct('bug-015', { allowInactivePreview: true });
    expect(request).toHaveBeenLastCalledWith('/admin/catalog/products/preview/bug-015');
    await catalogTransport.getProduct('bug-015');
    expect(request.mock.calls[1][0]).toBe('/catalog/products/bug-015');
  });
});