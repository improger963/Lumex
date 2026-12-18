import type { CompletenessIssue } from '../../lib/contentRules';
import type {
  ContentKind,
  ContentListEntry,
  ContentPayload,
  ContentRecord,
  ContentVersionSnapshot,
  PublicSiteContent,
} from '../types';
import { ApiError } from '../types';
import * as mock from '../mockApi';
import * as http from './content';
import { getApiTransport } from './client';

/**
 * Transport selector for the CMS (V9 §1).
 *
 * Two explicit modes, never blended:
 *
 * - `VITE_API_TRANSPORT=mock` (default): the IndexedDB content store keeps running
 *   exactly as before, seeded from `contentSeed.ts`, so the offline demo and every
 *   existing screen are untouched.
 *
 * - `VITE_API_TRANSPORT=http`: every read and write goes to `/api/v1/site/content`
 *   or `/api/v1/admin/content`, and the server's projection IS the storefront's
 *   content. There is deliberately no fallback to mock: an unreachable backend must
 *   never silently present baked-in copy as if an operator had published it, which
 *   is the one thing the CMS cannot afford to fake.
 *
 * The demo answered `null` for a record that is not there and `[]` for a record with
 * no history. The server answers 404 for both, which is the same statement, so
 * {@link asMissing} keeps the contract identical instead of turning a deleted page
 * into an error screen.
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

/** A 404 from a record-addressed route means "not there", exactly as the demo's null. */
function asMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND';
}

export const contentTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---- Storefront aggregate (public) ------------------------------------
  getPublicSiteContent(): Promise<PublicSiteContent> {
    if (mode() !== 'http') return mock.getPublicSiteContent();
    return http.fetchSiteContent();
  },

  /** Staff preview with drafts included. Session-only; never a public route. */
  previewSiteContent(): Promise<PublicSiteContent> {
    if (mode() !== 'http') return mock.previewSiteContent();
    return http.previewSiteContent();
  },

  // ---- Authoring ---------------------------------------------------------
  listContentRecords(kind?: ContentKind): Promise<ContentListEntry[]> {
    if (mode() !== 'http') return mock.listContentRecords(kind);
    return http.listContentRecords(kind);
  },

  async getContentRecord(key: string): Promise<ContentRecord | null> {
    if (mode() !== 'http') return mock.getContentRecord(key);
    try {
      return await http.getContentRecord(key);
    } catch (error) {
      if (asMissing(error)) return null;
      throw error;
    }
  },

  async listContentVersions(key: string): Promise<ContentVersionSnapshot[]> {
    if (mode() !== 'http') return mock.listContentVersions(key);
    try {
      return await http.listContentVersions(key);
    } catch (error) {
      if (asMissing(error)) return [];
      throw error;
    }
  },

  saveContentDraft(key: string, payload: ContentPayload): Promise<ContentRecord> {
    if (mode() !== 'http') return mock.saveContentDraft(key, payload);
    return http.saveContentDraft(key, payload);
  },

  publishContentRecord(key: string, expectedVersion?: number): Promise<ContentRecord> {
    if (mode() !== 'http') return mock.publishContentRecord(key, expectedVersion);
    return http.publishContentRecord(key, expectedVersion);
  },

  unpublishContentRecord(key: string, expectedVersion?: number): Promise<ContentRecord> {
    if (mode() !== 'http') return mock.unpublishContentRecord(key, expectedVersion);
    return http.unpublishContentRecord(key, expectedVersion);
  },

  scheduleContentRecord(
    key: string,
    publishAt: string,
    unpublishAt?: string,
    expectedVersion?: number,
  ): Promise<ContentRecord> {
    if (mode() !== 'http') {
      return mock.scheduleContentRecord(key, publishAt, unpublishAt, expectedVersion);
    }
    return http.scheduleContentRecord(key, publishAt, unpublishAt, expectedVersion);
  },

  revertContentToVersion(key: string, version: number): Promise<ContentRecord> {
    if (mode() !== 'http') return mock.revertContentToVersion(key, version);
    return http.revertContentToVersion(key, version);
  },

  checkContentCompleteness(): Promise<CompletenessIssue[]> {
    if (mode() !== 'http') return mock.checkContentCompleteness();
    return http.checkContentCompleteness();
  },

  // ---- Static pages ------------------------------------------------------
  createContentPage(input: Parameters<typeof http.createContentPage>[0]): Promise<ContentRecord> {
    if (mode() !== 'http') {
      // The demo has no page-creation path: pages exist only because the seed wrote
      // them. Rejecting loudly is honest; inventing a record in this browser only
      // would look like a published page that no other device can see.
      return Promise.reject(
        new ApiError(
          501,
          'NOT_IMPLEMENTED',
          'Creating a static page requires VITE_API_TRANSPORT=http',
        ),
      );
    }
    return http.createContentPage(input);
  },

  deleteContentPage(slug: string): Promise<{ deleted: boolean }> {
    if (mode() !== 'http') {
      return Promise.reject(
        new ApiError(501, 'NOT_IMPLEMENTED', 'Deleting a static page requires VITE_API_TRANSPORT=http'),
      );
    }
    return http.deleteContentPage(slug);
  },
};