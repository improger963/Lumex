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
import * as http from './content';

/**
 * HTTP transport for the CMS (V9 §1).
 *
 * Every read and write goes to `/api/v1/site/content` or
 * `/api/v1/admin/content`, and the server's projection IS the storefront's
 * content. There is deliberately no fallback: an unreachable backend must never
 * silently present baked-in copy as if an operator had published it, which is
 * the one thing the CMS cannot afford to fake.
 *
 * The server answers 404 for a record that is not there, so {@link asMissing}
 * keeps that as "missing" instead of turning a deleted page into an error screen.
 */

/** A 404 from a record-addressed route means "not there", exactly as the demo's null. */
function asMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND';
}

export const contentTransport = {

  // ---- Storefront aggregate (public) ------------------------------------
  getPublicSiteContent(): Promise<PublicSiteContent> {
    return http.fetchSiteContent();
  },

  /** Staff preview with drafts included. Session-only; never a public route. */
  previewSiteContent(): Promise<PublicSiteContent> {
    return http.previewSiteContent();
  },

  // ---- Authoring ---------------------------------------------------------
  listContentRecords(kind?: ContentKind): Promise<ContentListEntry[]> {
    return http.listContentRecords(kind);
  },

  async getContentRecord(key: string): Promise<ContentRecord | null> {
    try {
      return await http.getContentRecord(key);
    } catch (error) {
      if (asMissing(error)) return null;
      throw error;
    }
  },

  async listContentVersions(key: string): Promise<ContentVersionSnapshot[]> {
    try {
      return await http.listContentVersions(key);
    } catch (error) {
      if (asMissing(error)) return [];
      throw error;
    }
  },

  saveContentDraft(key: string, payload: ContentPayload): Promise<ContentRecord> {
    return http.saveContentDraft(key, payload);
  },

  publishContentRecord(key: string, expectedVersion?: number): Promise<ContentRecord> {
    return http.publishContentRecord(key, expectedVersion);
  },

  unpublishContentRecord(key: string, expectedVersion?: number): Promise<ContentRecord> {
    return http.unpublishContentRecord(key, expectedVersion);
  },

  scheduleContentRecord(
    key: string,
    publishAt: string,
    unpublishAt?: string,
    expectedVersion?: number,
  ): Promise<ContentRecord> {
    return http.scheduleContentRecord(key, publishAt, unpublishAt, expectedVersion);
  },

  revertContentToVersion(key: string, version: number): Promise<ContentRecord> {
    return http.revertContentToVersion(key, version);
  },

  checkContentCompleteness(): Promise<CompletenessIssue[]> {
    return http.checkContentCompleteness();
  },

  // ---- Static pages ------------------------------------------------------
  createContentPage(input: Parameters<typeof http.createContentPage>[0]): Promise<ContentRecord> {
    return http.createContentPage(input);
  },

  deleteContentPage(slug: string): Promise<{ deleted: boolean }> {
    return http.deleteContentPage(slug);
  },
};