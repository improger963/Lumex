import type { Capability } from './permissions';
import type {
  ContentKind,
  ContentRecord,
  ContentStatus,
} from '../services/types';

/**
 * Pure content-layer rules: publication effectiveness, version diff summaries
 * and per-kind authorization mapping. Kept framework-free so they are trivially
 * unit-testable (see src/lib/__tests__/contentRules.test.ts).
 */

/** Which capability gates each content kind (mirrors docs/ADMIN.md). */
export const KIND_CAPABILITY: Record<ContentKind, Capability> = {
  siteInfo: 'content.siteInfo',
  navigation: 'content.navigation',
  home: 'content.homeBuilder',
  banners: 'content.banners',
  heroSlides: 'content.merchandising',
  dailyOffer: 'content.merchandising',
  announcement: 'content.announcement',
  benefits: 'content.benefits',
  cta: 'content.cta',
  faq: 'content.faq',
  page: 'content.pages',
  consent: 'content.legal',
  seo: 'content.seo',
};

/** Singleton content kinds have one fixed record each (key === kind key). */
export const SINGLETON_CONTENT_KEYS: Record<
  Exclude<ContentKind, 'page'>,
  string
> = {
  siteInfo: 'site-info',
  navigation: 'navigation',
  home: 'home',
  banners: 'banners',
  heroSlides: 'hero-slides',
  dailyOffer: 'daily-offer',
  announcement: 'announcement',
  benefits: 'benefits',
  cta: 'cta',
  faq: 'faq',
  consent: 'consent',
  seo: 'seo',
};

/**
 * Phase 05 §1 — the eight tabs of the single Website Management workspace, in
 * tab order, each gated by the capabilities that used to gate its retired
 * standalone route. A tab is offered when the role holds at least one of them.
 */
export const WEBSITE_TABS = [
  'home',
  'sliders',
  'branding',
  'navigation',
  'pages',
  'faq',
  'seo',
  'media',
] as const;

export type WebsiteTab = (typeof WEBSITE_TABS)[number];

export const WEBSITE_TAB_CAPABILITIES: Record<WebsiteTab, readonly Capability[]> = {
  home: ['content.homeBuilder', 'content.announcement', 'content.benefits', 'content.cta'],
  sliders: ['content.merchandising', 'content.banners'],
  branding: ['content.siteInfo'],
  navigation: ['content.navigation'],
  pages: ['content.pages', 'content.legal'],
  faq: ['content.faq'],
  seo: ['content.seo'],
  media: ['content.media'],
};

/** Every capability that unlocks at least one workspace tab (sidebar gate). */
export const WEBSITE_CAPABILITIES: readonly Capability[] = [
  ...new Set(Object.values(WEBSITE_TAB_CAPABILITIES).flat()),
];

/**
 * Media library folders. Mirrors `MediaAsset::FOLDERS` on the server, which owns
 * the storage path; an unknown name is reduced to a safe segment there, so the
 * picker only ever offers these.
 */
export const MEDIA_FOLDERS = [
  'general',
  'heroes',
  'banners',
  'products',
  'pages',
  'campaigns',
  'documents',
] as const;

export type MediaFolder = (typeof MEDIA_FOLDERS)[number];

/** Existing static storefront routes; dynamic records are suggested by the editor. */
export const STOREFRONT_SEO_PATHS = [
  '/', '/catalog', '/brands', '/search', '/wishlist', '/compare', '/faq',
  '/cart', '/checkout', '/contact', '/track-order',
  '/legal/privacy', '/legal/terms', '/legal/returns', '/legal/delivery',
] as const;

/** Exact pathname only: no hosts, query strings, fragments, empty/dot segments or encoding. */
export function isSeoOverridePath(path: string): boolean {
  return path === '/' || (path.length <= 500 && /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(path));
}

/** Builds the stable key for a page record from its slug. */
export function pageKey(slug: string): string {
  return `page:${slug}`;
}

function toMs(value: string | undefined): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Whether a record should be visible to visitors at `now`:
 *  - `draft`     → never visible.
 *  - `published` → visible unless an unpublishAt has passed.
 *  - `scheduled` → visible only within [publishAt, unpublishAt).
 */
export function isPubliclyEffective(
  status: ContentStatus,
  publishAt: string | undefined,
  unpublishAt: string | undefined,
  now: number = Date.now(),
): boolean {
  if (status === 'draft') return false;
  const start = toMs(publishAt);
  const end = toMs(unpublishAt);
  if (start !== null && now < start) return false;
  if (end !== null && now >= end) return false;
  return true;
}

/** Convenience wrapper over a full record. */
export function isRecordEffective(
  record: Pick<ContentRecord, 'status' | 'publishAt' | 'unpublishAt'>,
  now: number = Date.now(),
): boolean {
  return isPubliclyEffective(
    record.status,
    record.publishAt,
    record.unpublishAt,
    now,
  );
}

/**
 * Earliest future schedule boundary across every content record.
 *
 * The storefront uses this to refetch exactly when scheduled content becomes
 * visible or expires, so a schedule never needs a manual reload. Draft records
 * are ignored (visitors never see them) and past timestamps are skipped.
 */
export function nextScheduleBoundary(
  records: Array<Pick<ContentRecord, 'status' | 'publishAt' | 'unpublishAt'>>,
  now: number = Date.now(),
): number | undefined {
  let next: number | undefined;
  for (const record of records) {
    if (record.status === 'draft') continue;
    for (const stamp of [record.publishAt, record.unpublishAt]) {
      const at = toMs(stamp);
      if (at === null || at <= now) continue;
      if (next === undefined || at < next) next = at;
    }
  }
  return next;
}

/** Max retained versions per record (last 20, newest first). */
export const MAX_CONTENT_VERSIONS = 20;

/**
 * Human-readable summary of what changed between two content payloads. Compares
 * top-level keys and, for arrays, reports the length delta. Deterministic and
 * locale-free so it can be stored in the audit log and version history.
 */
export function summarizeContentDiff(
  before: unknown,
  after: unknown,
): string {
  const beforeObj = (before ?? {}) as Record<string, unknown>;
  const afterObj = (after ?? {}) as Record<string, unknown>;
  const keys = Array.from(
    new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]),
  ).sort();

  const changes: string[] = [];
  for (const key of keys) {
    const b = beforeObj[key];
    const a = afterObj[key];
    if (deepEqual(b, a)) continue;
    if (Array.isArray(b) || Array.isArray(a)) {
      const bl = Array.isArray(b) ? b.length : 0;
      const al = Array.isArray(a) ? a.length : 0;
      changes.push(`${key} (${bl}→${al})`);
    } else if (a === undefined) {
      changes.push(`${key} removed`);
    } else if (b === undefined) {
      changes.push(`${key} added`);
    } else {
      changes.push(`${key} changed`);
    }
  }
  return changes.length > 0 ? changes.join(', ') : 'no field changes';
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Completeness check for the content dashboard: missing translations, empty
 * required localized fields, expired banners, images without alt. Pure over a
 * PublicSiteContent-ish shape so it can run in tests without a DB.
 */
export type CompletenessIssue = {
  severity: 'error' | 'warning';
  code:
    | 'missing_translation'
    | 'empty_field'
    | 'expired_banner'
    | 'missing_alt'
    | 'broken_link';
  where: string;
  detail: string;
};

export function checkLocalized(
  value: { hy: string; ru: string } | undefined,
  where: string,
  issues: CompletenessIssue[],
  opts: { required?: boolean } = {},
): void {
  const hy = value?.hy?.trim() ?? '';
  const ru = value?.ru?.trim() ?? '';
  if (hy.length === 0 && ru.length === 0) {
    if (opts.required) {
      issues.push({
        severity: 'error',
        code: 'empty_field',
        where,
        detail: 'Both hy and ru are empty',
      });
    }
    return;
  }
  if (ru.length === 0) {
    issues.push({
      severity: 'warning',
      code: 'missing_translation',
      where,
      detail: 'Missing ru translation',
    });
  }
}

/**
 * Whether a stored content data payload is structurally usable for `kind`.
 * Accepts `unknown` because it validates data read back from IndexedDB, which
 * may be malformed or from an older shape.
 */
export function isValidContentData(
  kind: ContentKind,
  data: unknown,
): boolean {
  if (data === undefined || data === null) return false;
  switch (kind) {
    case 'home':
      return Array.isArray((data as { blocks?: unknown }).blocks);
    case 'navigation':
      return Array.isArray((data as { header?: unknown }).header);
    case 'banners':
      return Array.isArray((data as { items?: unknown }).items);
    case 'heroSlides':
      return Array.isArray((data as { slides?: unknown }).slides);
    case 'dailyOffer':
      return typeof (data as { mode?: unknown }).mode === 'string';
    case 'faq':
      return Array.isArray((data as { items?: unknown }).items);
    case 'page':
      return typeof (data as { slug?: unknown }).slug === 'string';
    default:
      return typeof data === 'object';
  }
}
