import { normalizeCatalogKey } from '../../lib/utils';
import { request } from './client';

/**
 * Wishlist transport (V10 §2) — the persisted counterpart of the storefront's
 * favourite lists. The server owns the rows; the client store keeps mirroring
 * them to localStorage so the UI survives a fast reload, exactly as in demo
 * mode (§6: server is the authority, local mirror is UI convenience).
 *
 * Shapes mirror WishlistController: `items` contains stable sellable tokens,
 * newest first. Legacy numeric base-product ids are normalized client-side.
 */

export async function fetchWishlist(ownerKey: string): Promise<string[]> {
  const res = await request<{ items: string[] }>('/wishlist', {
    query: { ownerKey },
    anonymous: true,
  });

  return res.items.map(normalizeCatalogKey);
}

export async function toggleWishlist(
  ownerKey: string,
  sellable: string | number,
): Promise<{ added: boolean; items: string[] }> {
  const token = normalizeCatalogKey(String(sellable));
  const variant = /^variant:(\d+)$/.exec(token);
  const product = /^product:(\d+)$/.exec(token);
  const body = variant
    ? { ownerKey, variantId: Number(variant[1]) }
    : { ownerKey, productId: Number(product?.[1] ?? token) };

  const res = await request<{ added: boolean; items: string[] }>('/wishlist', {
    method: 'POST',
    body,
    anonymous: true,
  });

  return { added: res.added, items: res.items.map(normalizeCatalogKey) };
}

export async function mergeWishlist(
  guestOwnerKey: string,
  userId: string | number,
): Promise<string[]> {
  const res = await request<{ items: string[] }>('/wishlist/merge', {
    method: 'POST',
    body: { guestOwnerKey, userId: Number(userId) },
  });

  return res.items.map(normalizeCatalogKey);
}