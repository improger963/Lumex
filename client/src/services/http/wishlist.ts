import { request } from './client';

/**
 * Wishlist transport (V10 §2) — the persisted counterpart of the storefront's
 * favourite lists. The server owns the rows; the client store keeps mirroring
 * them to localStorage so the UI survives a fast reload, exactly as in demo
 * mode (§6: server is the authority, local mirror is UI convenience).
 *
 * Shapes mirror WishlistController: `items` is always an array of product id
 * strings, newest first.
 */

export async function fetchWishlist(ownerKey: string): Promise<string[]> {
  const res = await request<{ items: string[] }>('/wishlist', {
    query: { ownerKey },
    anonymous: true,
  });

  return res.items;
}

export async function toggleWishlist(
  ownerKey: string,
  productId: string | number,
): Promise<{ added: boolean; items: string[] }> {
  return request<{ added: boolean; items: string[] }>('/wishlist', {
    method: 'POST',
    body: { ownerKey, productId: Number(productId) },
    anonymous: true,
  });
}

export async function mergeWishlist(
  guestOwnerKey: string,
  userId: string | number,
): Promise<string[]> {
  const res = await request<{ items: string[] }>('/wishlist/merge', {
    method: 'POST',
    body: { guestOwnerKey, userId: Number(userId) },
  });

  return res.items;
}