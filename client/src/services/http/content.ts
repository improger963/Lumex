import type { CompletenessIssue } from '../../lib/contentRules';
import type {
  ContentKind,
  ContentListEntry,
  ContentPayload,
  ContentRecord,
  ContentVersionSnapshot,
  PublicSiteContent,
} from '../types';
import { request } from './client';

/**
 * CMS content over `/api/v1/site/content` and `/api/v1/admin/content` (V9 §1).
 *
 * The server was written against `client/src/services/types.ts`, so most of the
 * wire is already the storefront shape and this module deliberately does not
 * re-invent it. What it does normalize is the small set of places where an
 * absent server value and an absent client value are not the same statement:
 *
 * - `ContentResource` omits `publishAt`/`unpublishAt` when no window is set,
 *   which is exactly the client's `field?: string`. Sending an explicit null
 *   back would clear a schedule the operator never touched, so the payload is
 *   forwarded as authored and never padded.
 * - `nextScheduleChangeAt` is `null` on the wire when nothing is scheduled; the
 *   client type is `number | undefined`, and the schedule-refresh hook reads it
 *   as "no refetch timer". Null is dropped rather than passed through.
 * - Records are addressed by their authoring KEY (`site-info`, `page:about`).
 *   A page key carries a colon, so the segment is encoded with the colon kept
 *   literal — that is the form the route pattern and the contract tests use.
 *
 * Public reads are anonymous; every admin read/write rides the session cookie.
 */

const ADMIN = '/admin/content';

/** A page key is `page:{slug}`; the colon belongs in the path, not in `%3A`. */
function recordPath(key: string, suffix = ''): string {
  const encoded = encodeURIComponent(key).replace(/%3A/gi, ':');
  return `${ADMIN}/${encoded}${suffix}`;
}

/**
 * The one place the wire and the client type disagree: `nextScheduleChangeAt` is
 * `null` when nothing is scheduled, while the client types it `number | undefined`
 * and the schedule-refresh hook reads it as "no refetch timer". Every other
 * optional key is either an object or a legitimate `| null` the client already
 * handles, so the aggregate is otherwise forwarded untouched.
 */
function normalizeAggregate(raw: PublicSiteContent): PublicSiteContent {
  if (raw.nextScheduleChangeAt !== null) return raw;
  const content: PublicSiteContent = { ...raw };
  delete content.nextScheduleChangeAt;
  return content;
}

// ---------------------------------------------------------------- PUBLIC

/**
 * The whole storefront CMS in one read: homepage sections, live banners and hero
 * slides, the daily-offer slot, FAQ, legal copy, published pages, SEO defaults
 * and the public media map. Never auth-gated, and drafts are structurally absent
 * from the projection, so this cannot leak an unpublished campaign.
 */
export function fetchSiteContent(): Promise<PublicSiteContent> {
  return request<PublicSiteContent>('/site/content', { anonymous: true }).then(normalizeAggregate);
}

// ------------------------------------------------------------------ STAFF

/** Hub rows for every record the caller may manage (identity, status, version). */
export function listContentRecords(kind?: ContentKind): Promise<ContentListEntry[]> {
  return request<ContentListEntry[]>(ADMIN, { query: { kind } });
}

/** One authored record, including its retained history. */
export function getContentRecord(key: string): Promise<ContentRecord> {
  return request<ContentRecord>(recordPath(key));
}

/** Retained snapshots, newest first. Empty when the record has no history yet. */
export function listContentVersions(key: string): Promise<ContentVersionSnapshot[]> {
  return request<ContentVersionSnapshot[]>(recordPath(key, '/versions'));
}

/**
 * Saves an authored document. `status` rides along only when the operator changed
 * it — an omitted status leaves the record where it is, which is why the mock's
 * "always draft" default is NOT reproduced here: silently demoting a published
 * page on every save would take the storefront dark.
 */
export function saveContentDraft(key: string, payload: ContentPayload): Promise<ContentRecord> {
  return request<ContentRecord>(recordPath(key), {
    method: 'PUT',
    body: {
      data: payload.data,
      ...(payload.status !== undefined ? { status: payload.status } : {}),
      ...(payload.publishAt !== undefined ? { publishAt: payload.publishAt } : {}),
      ...(payload.unpublishAt !== undefined ? { unpublishAt: payload.unpublishAt } : {}),
      ...(payload.expectedVersion !== undefined
        ? { expectedVersion: payload.expectedVersion }
        : {}),
    },
  });
}

/** Publishes now and clears any window, exactly as the demo does. */
export function publishContentRecord(key: string, expectedVersion?: number): Promise<ContentRecord> {
  return request<ContentRecord>(recordPath(key, '/publish'), {
    method: 'POST',
    body: expectedVersion !== undefined ? { expectedVersion } : {},
  });
}

export function unpublishContentRecord(
  key: string,
  expectedVersion?: number,
): Promise<ContentRecord> {
  return request<ContentRecord>(recordPath(key, '/unpublish'), {
    method: 'POST',
    body: expectedVersion !== undefined ? { expectedVersion } : {},
  });
}

/** Schedules a window; `unpublishAt` omitted means "no end". */
export function scheduleContentRecord(
  key: string,
  publishAt: string,
  unpublishAt?: string,
  expectedVersion?: number,
): Promise<ContentRecord> {
  return request<ContentRecord>(recordPath(key, '/schedule'), {
    method: 'POST',
    body: {
      publishAt,
      ...(unpublishAt ? { unpublishAt } : {}),
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    },
  });
}

/** Reverts to a stored version — a NEW version, never a rewrite of history. */
export function revertContentToVersion(key: string, version: number): Promise<ContentRecord> {
  return request<ContentRecord>(recordPath(key, '/revert'), {
    method: 'POST',
    body: { version },
  });
}

/** Editorial QA over what a visitor would see, computed on read. */
export function checkContentCompleteness(): Promise<CompletenessIssue[]> {
  return request<CompletenessIssue[]>(`${ADMIN}/completeness`);
}

/** Staff preview of the aggregate with drafts included (uncached, session-only). */
export function previewSiteContent(): Promise<PublicSiteContent> {
  return request<PublicSiteContent>(`${ADMIN}/preview`).then(normalizeAggregate);
}

/** A new static page. The engine derives the key `page:{slug}` and rejects a duplicate. */
export function createContentPage(document: {
  slug: string;
  title: { hy?: string | null; ru?: string | null };
  body?: Record<string, unknown>;
  status?: string;
  seoTitleHy?: string | null;
  seoTitleRu?: string | null;
  seoDescriptionHy?: string | null;
  seoDescriptionRu?: string | null;
}): Promise<ContentRecord> {
  return request<ContentRecord>(`${ADMIN}/pages`, { method: 'POST', body: document });
}

/** Deletes a page by SLUG — the record key is always derived from it. */
export async function deleteContentPage(slug: string): Promise<{ deleted: boolean }> {
  await request<void>(`${ADMIN}/pages/${encodeURIComponent(slug)}`, { method: 'DELETE' });
  return { deleted: true };
}