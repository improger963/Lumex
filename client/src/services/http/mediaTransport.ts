import type { LocalizedString } from '../types';
import { ApiError } from '../types';
import * as http from './media';

/**
 * HTTP transport for the media library (V9 §2).
 *
 * Uploads go to `/api/v1/admin/media` as a real multipart post, land on a
 * Laravel disk, come back optimized, and every device and session sees the same
 * library. No fallback: a picture that only exists in one browser is not a
 * media library.
 *
 * Uploads require real `file` bytes — a data URL is refused rather than stored
 * as a text file that would "succeed".
 */

/**
 * What an admin screen hands the upload API.
 *
 * `file` is the real bytes (required). `url` is a legacy field kept for old
 * callers; the server path ignores it. `folder`/`visibility` are storage
 * concerns the server owns.
 */
export type MediaUploadRequest = {
  file?: File;
  url?: string;
  filename: string;
  alt: LocalizedString;
  width?: number;
  height?: number;
  folder?: string;
  visibility?: 'public' | 'private';
};

/** A feature the demo cannot represent honestly. */

/**
 * What the library screen gets back: the storefront `MediaAsset` plus the
 * admin-only projection (folder, visibility, bytes, version, optimized preview).
 */
export type MediaProjection = http.BackendMediaAsset;

export const mediaTransport = {

  /** Newest first. `q`, `folder` and `visibility` are applied by the server. */
  listMediaAssets(params: http.MediaListParams = {}): Promise<MediaProjection[]> {
    return http.listMediaAssets(params);
  },

  /** Stores a new image and returns the optimized projection. */
  upload(request: MediaUploadRequest): Promise<MediaProjection> {
    if (!request.file) {
      return Promise.reject(
        new ApiError(400, 'MEDIA_FILE_REQUIRED', 'The image file is required to upload'),
      );
    }
    return http.uploadMediaAsset({
      file: request.file,
      filename: request.filename || request.file.name,
      ...(request.folder !== undefined ? { folder: request.folder } : {}),
      ...(request.visibility !== undefined ? { visibility: request.visibility } : {}),
      alt: request.alt,
    });
  },

  /**
   * Swaps the bytes behind an existing asset so every content record referencing
   * it keeps rendering.
   */
  replace(id: string, file: File): Promise<MediaProjection> {
    return http.replaceMediaAsset(id, file);
  },

  /** Alt text, and optionally the folder the asset is organized under. */
  updateAlt(id: string, alt: LocalizedString, folder?: string): Promise<MediaProjection> {
    return http.updateMediaAssetAlt(id, alt, folder);
  },

  /** Content keys referencing this asset — the answer to "can I delete it?". */
  getUsage(id: string): Promise<string[]> {
    return http.getMediaAssetUsage(id);
  },

  /**
   * Safe delete. Refuses while a record still points at the asset
   * (`MEDIA_IN_USE`), so the screen's warning is the same everywhere.
   */
  delete(id: string): Promise<{ deleted: boolean }> {
    return http.deleteMediaAsset(id);
  },
};