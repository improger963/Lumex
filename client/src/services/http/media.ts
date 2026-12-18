import type { LocalizedString, MediaAsset } from '../types';
import { getApiBaseUrl, request } from './client';

/**
 * Media library over `/api/v1/admin/media` (V9 §2).
 *
 * Uploads are real multipart posts, not the demo's data URLs: the bytes have to
 * land on a Laravel disk so an image survives a browser, a device and a re-login,
 * and so the optimization pass has a file to work on. That is the one place this
 * module's input is NOT the mock's — {@link uploadMediaAsset} takes a `File`.
 *
 * Privacy is carried by the projection, not by a flag the client checks: a private
 * asset has `url: null` and no public path anywhere in the JSON, so the renderer
 * resolves it through {@link absoluteDownloadUrl} — an authorized API route fetched
 * with the session. Public assets keep their storage URL and never touch it.
 */

const BASE = '/admin/media';

/** Library extras the demo type ignores; additive, so `MediaAsset` still fits. */
export type BackendMediaAsset = MediaAsset & {
  folder?: string;
  visibility?: 'public' | 'private';
  version?: number;
  downloadUrl?: string;
  previewUrl?: string;
  bytes?: number;
  mime?: string;
};

export interface MediaUploadInput {
  file: File;
  filename?: string;
  folder?: string;
  visibility?: 'public' | 'private';
  alt?: LocalizedString;
}

export interface MediaListParams {
  folder?: string;
  visibility?: 'public' | 'private';
  q?: string;
}

/** A byte fetch has no useful 8s ceiling; a large original legitimately takes longer. */
const UPLOAD_TIMEOUT_MS = 60_000;

/** Absolute URL of the authorized download route (the only path to private bytes). */
export function absoluteDownloadUrl(downloadUrl: string): string {
  if (downloadUrl.startsWith('http')) return downloadUrl;
  return `${getApiBaseUrl()}${downloadUrl.startsWith('/') ? '' : '/'}${downloadUrl}`;
}

/**
 * What the wire actually carries. `url` is nullable here — that is the privacy
 * contract — while the client type requires a string, so {@link normalizeAsset}
 * resolves it before anything is handed to a screen.
 */
type BackendAssetWire = Omit<BackendMediaAsset, 'url'> & {
  url: string | null;
};

/**
 * The base fields the storefront renders. A private asset borrows the download
 * route as its `url` so an `<img>` in the library still shows something the
 * operator is allowed to see; nothing in the public aggregate ever reaches here,
 * because the server's media map only contains public assets.
 */
function normalizeAsset(asset: BackendAssetWire): BackendMediaAsset {
  const { url, ...rest } = asset;
  return {
    ...rest,
    url: url ?? (asset.downloadUrl ? absoluteDownloadUrl(asset.downloadUrl) : ''),
  };
}

/** Newest first, as the library screen expects. A bare array — the screen filters client-side. */
export function listMediaAssets(params: MediaListParams = {}): Promise<BackendMediaAsset[]> {
  return request<BackendAssetWire[]>(BASE, {
    query: { folder: params.folder, visibility: params.visibility, q: params.q },
  }).then((assets) => assets.map(normalizeAsset));
}

function toFormData(input: MediaUploadInput): FormData {
  const form = new FormData();
  form.append('file', input.file);
  if (input.filename) form.append('filename', input.filename);
  if (input.folder) form.append('folder', input.folder);
  if (input.visibility) form.append('visibility', input.visibility);
  // Nested keys: the validator reads `alt.hy` / `alt.ru`, so a flattened
  // `alt` string would arrive as a string and fail the array rule.
  if (input.alt) {
    form.append('alt[hy]', input.alt.hy ?? '');
    form.append('alt[ru]', input.alt.ru ?? '');
  }
  return form;
}

/** Stores a new asset and returns the optimized projection (201). */
export function uploadMediaAsset(input: MediaUploadInput): Promise<BackendMediaAsset> {
  return request<BackendAssetWire>(BASE, {
    method: 'POST',
    body: toFormData(input),
    timeoutMs: UPLOAD_TIMEOUT_MS,
  }).then(normalizeAsset);
}

/**
 * Swaps the bytes behind an existing asset. The id survives, so every content
 * record referencing it keeps rendering without a rewrite.
 */
export function replaceMediaAsset(id: string, file: File): Promise<BackendMediaAsset> {
  const form = new FormData();
  form.append('file', file);
  return request<BackendAssetWire>(`${BASE}/${encodeURIComponent(id)}/replace`, {
    method: 'POST',
    body: form,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  }).then(normalizeAsset);
}

/** Alt text (and optionally the folder) of one asset. */
export function updateMediaAssetAlt(
  id: string,
  alt: LocalizedString,
  folder?: string,
): Promise<BackendMediaAsset> {
  return request<BackendAssetWire>(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { alt, ...(folder !== undefined ? { folder } : {}) },
  }).then(normalizeAsset);
}

/** Content keys referencing this asset — the "can I delete it?" answer. */
export function getMediaAssetUsage(id: string): Promise<string[]> {
  return request<string[]>(`${BASE}/${encodeURIComponent(id)}/usage`);
}

/**
 * Safe delete: the server answers 409 MEDIA_IN_USE while a record still points at
 * the asset, and 204 once it is gone. The demo returned `{deleted: true}`, so the
 * empty body is mapped back rather than handed to callers as `undefined`.
 */
export async function deleteMediaAsset(id: string): Promise<{ deleted: boolean }> {
  await request<void>(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  return { deleted: true };
}