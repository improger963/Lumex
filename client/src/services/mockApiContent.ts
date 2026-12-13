import type { IDBPDatabase } from 'idb';
import { DEFAULT_TITLE_TEMPLATE } from '../lib/brand';
import { can, type Capability } from '../lib/permissions';
import {
  KIND_CAPABILITY,
  MAX_CONTENT_VERSIONS,
  SINGLETON_CONTENT_KEYS,
  isRecordEffective,
  nextScheduleBoundary,
  summarizeContentDiff,
  type CompletenessIssue,
} from '../lib/contentRules';
import { generateSalt } from './crypto';
import { getDb, type LumexDB } from './db';
import { ensureContentSeeded } from './contentSeed';
import {
  ApiError,
  type ContentDataByKind,
  type ContentKind,
  type ContentListEntry,
  type ContentPayload,
  type ContentRecord,
  type ContentStatus,
  type ContentVersionSnapshot,
  type DailyOfferContent,
  type MediaAsset,
  type PageContent,
  type PublicSiteContent,
  type LocalizedString,
} from './types';
import {
  assertExpectedVersion,
  nextVersion,
  recordAuditLog,
  requireAuthorizedSession,
  simulateNetwork,
} from './mockApiCore';

/**
 * CMS content engine (see docs/CONTENT.md). Every mutation:
 *  1. checks the role capability INSIDE the api (not only in the UI),
 *  2. bumps the version + pushes a diff-summary snapshot (last 20),
 *  3. writes an audit-log entry,
 *  4. returns the committed record so the caller (apiClient) can publish a
 *     single `content.changed` realtime event and invalidate via the central map.
 */

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${generateSalt().slice(0, 6)}`;
}

async function preparedDb(): Promise<IDBPDatabase<LumexDB>> {
  await simulateNetwork(false);
  const db = await getDb();
  await ensureContentSeeded(db);
  return db;
}

function capabilityForKind(kind: ContentKind): Capability {
  return KIND_CAPABILITY[kind];
}

function assertCanManageContent(
  role: 'admin' | 'manager' | 'customer',
  kind: ContentKind,
): void {
  const capability = capabilityForKind(kind);
  if (!can(role, capability)) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      `Role '${role}' cannot manage content kind '${kind}'`,
      { requiredCapability: capability },
    );
  }
}

function assertCapability(
  role: 'admin' | 'manager' | 'customer',
  capability: Capability,
  label: string,
): void {
  if (!can(role, capability)) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      `Role '${role}' lacks capability '${capability}' (${label})`,
      { requiredCapability: capability },
    );
  }
}

function toListEntry(record: ContentRecord): ContentListEntry {
  return {
    id: record.id,
    kind: record.kind,
    key: record.key,
    status: record.status,
    version: record.version,
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
    ...(record.publishAt ? { publishAt: record.publishAt } : {}),
    ...(record.unpublishAt ? { unpublishAt: record.unpublishAt } : {}),
  };
}

function getDataForKind<K extends ContentKind>(
  record: ContentRecord | undefined,
  kind: K,
): ContentDataByKind[K] | undefined {
  if (!record || record.kind !== kind) return undefined;
  return record.data as ContentDataByKind[K];
}

/**
 * Produces the next committed record: pushes the CURRENT data into history
 * (capped), bumps the version and stamps the actor. Pure over its inputs so it
 * is deterministic and testable.
 */
export function commitContentVersion(
  record: ContentRecord,
  nextData: ContentDataByKind[ContentKind],
  actor: { id: string; name: string },
  opts: { status?: ContentStatus; publishAt?: string; unpublishAt?: string } = {},
): ContentRecord {
  const snapshot: ContentVersionSnapshot = {
    version: record.version,
    data: record.data,
    diffSummary: summarizeContentDiff(record.data, nextData),
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
    updatedById: record.updatedById,
  };
  const history = [snapshot, ...record.history].slice(0, MAX_CONTENT_VERSIONS);
  return {
    ...record,
    data: nextData,
    version: nextVersion(record.version),
    status: opts.status ?? record.status,
    ...(opts.publishAt !== undefined ? { publishAt: opts.publishAt } : {}),
    ...(opts.unpublishAt !== undefined ? { unpublishAt: opts.unpublishAt } : {}),
    history,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.name,
    updatedById: actor.id,
  };
}

// ---------------------------------------------------------------- READS

/** Staff read of a single content record (capability-checked by kind). */
export async function getContentRecord(key: string): Promise<ContentRecord | null> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const record = (await db.get('content', `content-${key}`)) ?? null;
  if (record) assertCanManageContent(user.role, record.kind);
  return record;
}

/** Staff list of content records, filtered to what the role may manage. */
export async function listContentRecords(
  kind?: ContentKind,
): Promise<ContentListEntry[]> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const all = kind
    ? await db.getAllFromIndex('content', 'by-kind', kind)
    : await db.getAll('content');
  return all
    .filter((record) => can(user.role, capabilityForKind(record.kind)))
    .map(toListEntry)
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
}

/** Version history for a record (newest first). */
export async function listContentVersions(
  key: string,
): Promise<ContentVersionSnapshot[]> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const record = await db.get('content', `content-${key}`);
  if (!record) return [];
  assertCanManageContent(user.role, record.kind);
  return record.history;
}

// ------------------------------------------------------------- MUTATIONS

async function mutateContent(
  key: string,
  action: string,
  mutate: (record: ContentRecord) => ContentRecord,
): Promise<ContentRecord> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const existing = await db.get('content', `content-${key}`);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', `Content '${key}' not found`);
  }
  assertCanManageContent(user.role, existing.kind);
  const before = existing.data;
  const next = mutate(existing);
  await db.put('content', next);
  await recordAuditLog(db, {
    actor: user,
    action,
    entityType: `content.${next.kind}`,
    entityId: next.key,
    summary: summarizeContentDiff(before, next.data),
    before,
    after: next.data,
  });
  return next;
}

/** Saves a draft (or updates data in place) with optimistic-concurrency check. */
export async function saveContentDraft(
  key: string,
  payload: ContentPayload,
): Promise<ContentRecord> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const existing = await db.get('content', `content-${key}`);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', `Content '${key}' not found`);
  }
  assertCanManageContent(user.role, existing.kind);
  assertExpectedVersion(existing, payload.expectedVersion);

  const next = commitContentVersion(existing, payload.data, user, {
    status: payload.status ?? 'draft',
    ...(payload.publishAt !== undefined ? { publishAt: payload.publishAt } : {}),
    ...(payload.unpublishAt !== undefined
      ? { unpublishAt: payload.unpublishAt }
      : {}),
  });
  await db.put('content', next);
  await recordAuditLog(db, {
    actor: user,
    action: 'content.saveDraft',
    entityType: `content.${next.kind}`,
    entityId: next.key,
    summary: summarizeContentDiff(existing.data, next.data),
    before: existing.data,
    after: next.data,
  });
  return next;
}

/** Publishes a record immediately (clears any schedule window). */
export async function publishContentRecord(
  key: string,
  expectedVersion?: number,
): Promise<ContentRecord> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const existing = await db.get('content', `content-${key}`);
  if (existing && typeof expectedVersion === 'number') {
    assertExpectedVersion(existing, expectedVersion);
  }
  return mutateContent(key, 'content.publish', (record) => ({
    ...record,
    status: 'published',
    publishAt: undefined,
    unpublishAt: undefined,
    version: nextVersion(record.version),
    updatedAt: new Date().toISOString(),
  }));
}

/** Unpublishes a record (back to draft; hidden from the storefront). */
export async function unpublishContentRecord(
  key: string,
  expectedVersion?: number,
): Promise<ContentRecord> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const existing = await db.get('content', `content-${key}`);
  if (existing && typeof expectedVersion === 'number') {
    assertExpectedVersion(existing, expectedVersion);
  }
  return mutateContent(key, 'content.unpublish', (record) => ({
    ...record,
    status: 'draft',
    version: nextVersion(record.version),
    updatedAt: new Date().toISOString(),
  }));
}

/** Schedules publish/unpublish timestamps. */
export async function scheduleContentRecord(
  key: string,
  publishAt: string,
  unpublishAt?: string,
  expectedVersion?: number,
): Promise<ContentRecord> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const existing = await db.get('content', `content-${key}`);
  if (existing && typeof expectedVersion === 'number') {
    assertExpectedVersion(existing, expectedVersion);
  }
  if (Number.isNaN(new Date(publishAt).getTime())) {
    throw new ApiError(400, 'INVALID_DATE', 'publishAt is not a valid date');
  }
  return mutateContent(key, 'content.schedule', (record) => ({
    ...record,
    status: 'scheduled',
    publishAt,
    ...(unpublishAt ? { unpublishAt } : { unpublishAt: undefined }),
    version: nextVersion(record.version),
    updatedAt: new Date().toISOString(),
  }));
}

/** Reverts a record's data to a stored historical version (creates a new version). */
export async function revertContentToVersion(
  key: string,
  version: number,
): Promise<ContentRecord> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const existing = await db.get('content', `content-${key}`);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', `Content '${key}' not found`);
  }
  assertCanManageContent(user.role, existing.kind);
  const target = existing.history.find((entry) => entry.version === version);
  if (!target) {
    throw new ApiError(404, 'VERSION_NOT_FOUND', `Version ${version} not found`);
  }
  const next = commitContentVersion(existing, target.data, user);
  await db.put('content', next);
  await recordAuditLog(db, {
    actor: user,
    action: 'content.revert',
    entityType: `content.${next.kind}`,
    entityId: next.key,
    summary: `Reverted to version ${version}`,
    before: existing.data,
    after: next.data,
  });
  return next;
}

// ------------------------------------------------------ PUBLIC AGGREGATE

function emptyLocalizedString(): LocalizedString {
  return { hy: '', ru: '' };
}

/** True when `now` sits inside an optional [startsAt, endsAt) window. */
function withinWindow(
  startsAt: string | undefined,
  endsAt: string | undefined,
  now: number,
): boolean {
  if (startsAt && new Date(startsAt).getTime() > now) return false;
  if (endsAt && new Date(endsAt).getTime() <= now) return false;
  return true;
}

/**
 * Resolve the administratively scheduled daily offers into the single offer the
 * storefront card receives.
 *
 * Conflict rule (deterministic): among the enabled entries whose window is open,
 * the highest `priority` wins; ties break on the later `startsAt`, then on list
 * order. With no live entry the base fields of the record apply, so disabling an
 * entry always degrades to the default offer instead of an empty card.
 */
function resolveDailyOffer(
  record: DailyOfferContent,
  now: number,
): DailyOfferContent | null {
  if (!record.enabled) return null;

  const winner = (record.scheduled ?? [])
    .map((entry, index) => ({ entry, index }))
    .filter(
      ({ entry }) =>
        entry.enabled && withinWindow(entry.startsAt, entry.endsAt, now),
    )
    .sort((a, b) => {
      if (b.entry.priority !== a.entry.priority) {
        return b.entry.priority - a.entry.priority;
      }
      const aStart = a.entry.startsAt
        ? new Date(a.entry.startsAt).getTime()
        : 0;
      const bStart = b.entry.startsAt
        ? new Date(b.entry.startsAt).getTime()
        : 0;
      if (bStart !== aStart) return bStart - aStart;
      return a.index - b.index;
    })[0];

  const merged: DailyOfferContent = winner
    ? {
        ...record,
        mode: record.mode === 'hidden' ? 'hidden' : winner.entry.productId ? 'manual' : record.mode,
        productId: winner.entry.productId ?? record.productId,
        imageMediaId: winner.entry.imageMediaId ?? record.imageMediaId,
        imageUrl: winner.entry.imageUrl ?? record.imageUrl,
        label: winner.entry.label ?? record.label,
        heading: winner.entry.heading ?? record.heading,
        note: winner.entry.note ?? record.note,
        ctaLabel: winner.entry.ctaLabel ?? record.ctaLabel,
        showCountdown: winner.entry.showCountdown,
        startsAt: winner.entry.startsAt,
        endsAt: winner.entry.endsAt,
        scheduled: undefined,
      }
    : { ...record, scheduled: undefined };

  if (merged.mode === 'hidden') return null;
  if (!withinWindow(merged.startsAt, merged.endsAt, now)) return null;
  return merged;
}

/**
 * One aggregated read of everything the storefront needs, resolved to only the
 * publicly-effective records at `now`. Public: no auth required.
 */
export async function getPublicSiteContent(
  now: number = Date.now(),
): Promise<PublicSiteContent> {
  const db = await preparedDb();
  return assembleSiteContent(db, now, false);
}

/**
 * Staff-only preview aggregate that includes draft/scheduled records regardless
 * of their effective window (used by the admin Preview with a visible ribbon).
 */
export async function previewSiteContent(): Promise<PublicSiteContent> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  return assembleSiteContent(db, Date.now(), true);
}

async function assembleSiteContent(
  db: IDBPDatabase<LumexDB>,
  now: number,
  includeDrafts: boolean,
): Promise<PublicSiteContent> {
  const [all, mediaList] = await Promise.all([
    db.getAll('content'),
    db.getAll('media'),
  ]);
  const mediaUrls = Object.fromEntries(mediaList.map((m) => [m.id, m]));
  const visible = includeDrafts
    ? all
    : all.filter((record) => isRecordEffective(record, now));

  const byKey = new Map(visible.map((record) => [record.key, record]));
  const pick = <K extends ContentKind>(
    kind: K,
    key: string,
  ): ContentDataByKind[K] | undefined => getDataForKind(byKey.get(key), kind);

  const pages: Record<string, PageContent> = {};
  for (const record of visible) {
    if (record.kind !== 'page') continue;
    const page = record.data as PageContent;
    pages[page.slug] = page;
  }

  const siteInfo = pick('siteInfo', SINGLETON_CONTENT_KEYS.siteInfo);
  const announcement = pick(
    'announcement',
    SINGLETON_CONTENT_KEYS.announcement,
  );
  const cta = pick('cta', SINGLETON_CONTENT_KEYS.cta);
  const heroSlidesRecord =
    pick('heroSlides', SINGLETON_CONTENT_KEYS.heroSlides) ?? {
      enabled: true,
      autoplayMs: 6000,
      transition: 'fade' as const,
      slides: [],
    };
  const dailyOfferRecord =
    pick('dailyOffer', SINGLETON_CONTENT_KEYS.dailyOffer) ?? null;
  // Only the public aggregate carries the next schedule boundary; the staff
  // preview already shows drafts and must not auto-refresh on a schedule.
  const nextScheduleChangeAt = includeDrafts
    ? undefined
    : nextScheduleBoundary(all, now);

  return {
    ...(nextScheduleChangeAt !== undefined ? { nextScheduleChangeAt } : {}),
    siteInfo:
      siteInfo ?? {
        brandName: emptyLocalizedString(),
        tagline: emptyLocalizedString(),
        description: emptyLocalizedString(),
        copyright: emptyLocalizedString(),
      },
    navigation:
      pick('navigation', SINGLETON_CONTENT_KEYS.navigation) ?? {
        header: [],
        megaMenuFeatured: [],
        footerColumns: [],
        bottomNav: [],
      },
    home: pick('home', SINGLETON_CONTENT_KEYS.home) ?? { blocks: [] },
    banners: (pick('banners', SINGLETON_CONTENT_KEYS.banners) ?? { items: [] })
      .items.filter(
        (banner) =>
          banner.enabled &&
          withinWindow(banner.startsAt, banner.endsAt, now),
      )
      .sort((a, b) => b.priority - a.priority),
    heroSlides: {
      ...heroSlidesRecord,
      slides: heroSlidesRecord.slides
        .filter(
          (slide) =>
            slide.enabled && withinWindow(slide.startsAt, slide.endsAt, now),
        )
        .sort((a, b) => a.order - b.order),
    },
    dailyOffer: dailyOfferRecord
      ? resolveDailyOffer(dailyOfferRecord, now)
      : null,
    announcement:
      announcement && announcement.enabled ? announcement : null,
    benefits: pick('benefits', SINGLETON_CONTENT_KEYS.benefits) ?? { items: [] },
    cta: cta && cta.enabled ? cta : null,
    faq: pick('faq', SINGLETON_CONTENT_KEYS.faq) ?? { categories: [], items: [] },
    consent: pick('consent', SINGLETON_CONTENT_KEYS.consent) ?? {
      cookieBanner: {
        title: emptyLocalizedString(),
        text: emptyLocalizedString(),
        acceptLabel: emptyLocalizedString(),
        rejectLabel: emptyLocalizedString(),
      },
    },
    seo: pick('seo', SINGLETON_CONTENT_KEYS.seo) ?? {
      titleTemplate: DEFAULT_TITLE_TEMPLATE,
      defaultDescription: emptyLocalizedString(),
      hreflang: { hy: 'hy', ru: 'ru' },
      overrides: [],
    },
    pages,
    mediaUrls,
  };
}

// ----------------------------------------------------------------- MEDIA

/** Lists all media assets, newest first. */
export async function listMediaAssets(): Promise<MediaAsset[]> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  const all = await db.getAll('media');
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Registers an uploaded image (data URL or path) with hy/ru alt text. */
export async function createMediaAsset(input: {
  url: string;
  filename: string;
  alt: LocalizedString;
  width?: number;
  height?: number;
}): Promise<MediaAsset> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  assertCapability(user.role, 'content.media', 'media upload');
  const asset: MediaAsset = {
    id: newId('media'),
    url: input.url,
    filename: input.filename,
    alt: input.alt,
    ...(input.width ? { width: input.width } : {}),
    ...(input.height ? { height: input.height } : {}),
    createdAt: new Date().toISOString(),
    uploadedBy: user.name,
  };
  await db.put('media', asset);
  await recordAuditLog(db, {
    actor: user,
    action: 'media.create',
    entityType: 'media',
    entityId: asset.id,
    summary: `Uploaded ${asset.filename}`,
    after: { id: asset.id, filename: asset.filename },
  });
  return asset;
}

/** Updates the hy/ru alt text of a media asset. */
export async function updateMediaAssetAlt(
  id: string,
  alt: LocalizedString,
): Promise<MediaAsset> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const asset = await db.get('media', id);
  if (!asset) throw new ApiError(404, 'NOT_FOUND', `Media '${id}' not found`);
  const next: MediaAsset = { ...asset, alt };
  await db.put('media', next);
  await recordAuditLog(db, {
    actor: user,
    action: 'media.updateAlt',
    entityType: 'media',
    entityId: id,
    summary: 'Updated alt text',
    before: asset.alt,
    after: alt,
  });
  return next;
}

/** Where a media asset is referenced across content (blocks deletion if used). */
export async function getMediaAssetUsage(id: string): Promise<string[]> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  const records = await db.getAll('content');
  const usedBy: string[] = [];
  for (const record of records) {
    // A media id is an opaque token; a serialized scan is exact and side-effect free.
    if (JSON.stringify(record.data).includes(id)) {
      usedBy.push(record.key);
    }
  }
  return usedBy;
}

/** Deletes a media asset only when it is not referenced by any content. */
export async function deleteMediaAsset(id: string): Promise<{ deleted: boolean }> {
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const usage = await getMediaAssetUsage(id);
  if (usage.length > 0) {
    throw new ApiError(409, 'MEDIA_IN_USE', 'Media is referenced by content', {
      usedBy: usage,
    });
  }
  await db.delete('media', id);
  await recordAuditLog(db, {
    actor: user,
    action: 'media.delete',
    entityType: 'media',
    entityId: id,
    summary: 'Deleted unused media',
  });
  return { deleted: true };
}

// --------------------------------------------------------- COMPLETENESS

/** Public helper so tests can exercise the checker without a DB. */
export function checkPublicContentCompleteness(
  content: PublicSiteContent,
): CompletenessIssue[] {
  const issues: CompletenessIssue[] = [];
  const check = (
    value: LocalizedString | undefined,
    where: string,
    required = false,
  ) => {
    const hy = value?.hy?.trim() ?? '';
    const ru = value?.ru?.trim() ?? '';
    if (!hy && !ru) {
      if (required) {
        issues.push({
          severity: 'error',
          code: 'empty_field',
          where,
          detail: 'Both hy and ru are empty',
        });
      }
      return;
    }
    if (!ru) {
      issues.push({
        severity: 'warning',
        code: 'missing_translation',
        where,
        detail: 'Missing ru translation',
      });
    }
  };

  check(content.siteInfo.brandName, 'siteInfo.brandName', true);
  check(content.siteInfo.tagline, 'siteInfo.tagline');

  const hero = content.home.blocks.find((b) => b.kind === 'hero');
  if (hero && hero.kind === 'hero') {
    check(hero.headline, 'home.hero.headline', true);
    check(hero.subtext, 'home.hero.subtext');
  }

  for (const slide of content.heroSlides?.slides ?? []) {
    check(slide.heading, `heroSlide.${slide.id}.heading`, true);
    check(slide.description, `heroSlide.${slide.id}.description`);
  }

  if (content.dailyOffer) {
    check(content.dailyOffer.heading, 'dailyOffer.heading');
    const now = Date.now();
    if (
      content.dailyOffer.endsAt &&
      new Date(content.dailyOffer.endsAt).getTime() <= now
    ) {
      issues.push({
        severity: 'warning',
        code: 'expired_banner',
        where: 'dailyOffer',
        detail: 'Daily offer end date has passed',
      });
    }
  }

  for (const item of content.benefits.items) {
    check(item.title, `benefits.${item.id}.title`, true);
    check(item.text, `benefits.${item.id}.text`);
  }

  if (content.cta) {
    check(content.cta.title, 'cta.title', true);
    check(content.cta.text, 'cta.text');
  }

  for (const item of content.faq.items) {
    check(item.question, `faq.${item.id}.question`, true);
  }

  const now = Date.now();
  for (const banner of content.banners) {
    check(banner.title, `banner.${banner.id}.title`, true);
    if (banner.endsAt && new Date(banner.endsAt).getTime() <= now) {
      issues.push({
        severity: 'warning',
        code: 'expired_banner',
        where: `banner.${banner.id}`,
        detail: 'Banner end date has passed',
      });
    }
  }

  return issues;
}

/** Admin completeness dashboard data. */
export async function checkContentCompleteness(): Promise<CompletenessIssue[]> {
  const { db } = await requireAuthorizedSession(['admin', 'manager']);
  await ensureContentSeeded(db);
  const content = await assembleSiteContent(db, Date.now(), true);
  return checkPublicContentCompleteness(content);
}
