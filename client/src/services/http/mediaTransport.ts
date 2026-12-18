import type { LocalizedString, MediaAsset } from '../types';
import { ApiError } from '../types';
import * as mock from '../mockApi';
import * as http from './media';
import { getApiTransport } from './client';

/**
 * Transport selector for the media library (V9 §2).
 *
 * - `VITE_API_TRANSPORT=mock` (default): assets are rows in the IndexedDB media
 *   store and an upload is a data URL, exactly as the offline demo has always
 *   behaved. Nothing about the existing library screen changes.
 *
 * - `VITE_API_TRANSPORT=http`: the bytes go to `/api/v1/admin/media` as a real
 *   multipart post, land on a Laravel disk, come back optimized, and every device
 *   and session sees the same library. No fallback to mock: a picture that only
 *   exists in one browser is not a media library.
 *
 * The one input difference is the file itself. {@link MediaUploadRequest} carries
 * `file` for the server and `url` for the demo, and this module checks which one
 * the active transport needs instead of guessing — posting a data URL to a disk
 * would store it as a text file and "succeed".
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

/**
 * What an admin screen hands the upload API.
 *
 * `file` is the real bytes; `url` is the demo's already-in-memory data URL.
 * `folder`/`visibility` are storage concerns the server owns — the demo has no
 * folders and no private documents, so supplying them offline is refused rather
 * than quietly dropped.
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
function backendOnly(feature: string): Promise<never> {
  return Promise.reject(
    new ApiError(501, 'NOT_IMPLEMENTED', `${feature} requires VITE_API_TRANSPORT=http`),
  );
}

export const mediaTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  /** Newest first. The screen filters by search/folder client-side. */
  listMediaAssets(params: http.MediaListParams = {}): Promise<MediaAsset[]> {
    if (mode() !== 'http') return mock.listMediaAssets();
    return http.listMediaAssets(params);
  },

  /** Stores a new image and returns the optimized projection. */
  upload(request: MediaUploadRequest): Promise<MediaAsset> {
    if (mode() !== 'http') {
      if (!request.url) {
        return Promise.reject(
          new ApiError(400, 'MEDIA_SOURCE_REQUIRED', 'A data URL is required in demo mode'),
        );
      }
      if (request.folder !== undefined || request.visibility !== undefined) {
        return backendOnly('Media folders and private documents');
      }
      return mock.createMediaAsset({
        url: request.url,
        filename: request.filename,
        alt: request.alt,
        ...(request.width !== undefined ? { width: request.width } : {}),
        ...(request.height !== undefined ? { height: request.height } : {}),
      });
    }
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
   * it keeps rendering. The demo has no bytes of its own to replace — its asset
   * IS a data URL held by the uploader — so this is a server-only operation.
   */
  replace(id: string, file: File): Promise<MediaAsset> {
    if (mode() !== 'http') return backendOnly('Replacing media bytes');
    return http.replaceMediaAsset(id, file);
  },

  /** Alt text, and optionally the folder the asset is organized under. */
  updateAlt(id: string, alt: LocalizedString, folder?: string): Promise<MediaAsset> {
    if (mode() !== 'http') {
      if (folder !== undefined) return backendOnly('Media folders');
      return mock.updateMediaAssetAlt(id, alt);
    }
    return http.updateMediaAssetAlt(id, alt, folder);
  },

  /** Content keys referencing this asset — the answer to "can I delete it?". */
  getUsage(id: string): Promise<string[]> {
    if (mode() !== 'http') return mock.getMediaAssetUsage(id);
    return http.getMediaAssetUsage(id);
  },

  /**
   * Safe delete. Both transports refuse while a record still points at the asset
   * (`MEDIA_IN_USE`), so the screen's warning is the same offline and online.
   */
  delete(id: string): Promise<{ deleted: boolean }> {
    if (mode() !== 'http') return mock.deleteMediaAsset(id);
    return http.deleteMediaAsset(id);
  },
};