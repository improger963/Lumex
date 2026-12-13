import { describe, expect, it } from 'vitest';
import {
  checkPublicContentCompleteness,
  commitContentVersion,
} from '../mockApiContent';
import { MAX_CONTENT_VERSIONS } from '../../lib/contentRules';
import type {
  Banner,
  ContentRecord,
  ContentVersionSnapshot,
  HeroBlock,
  LocalizedString,
  PublicSiteContent,
  SiteInfoContent,
} from '../types';

const ACTOR = { id: 'u-admin', name: 'Admin' };
const L = (hy: string, ru: string): LocalizedString => ({ hy, ru });

const SITE_INFO: SiteInfoContent = {
  brandName: L('LUMEX', 'ЛЮМЕКС'),
  tagline: L('Գործիքներ', 'Инструменты'),
  description: L('Նկարագրություն', 'Описание'),
  copyright: L('© LUMEX', '© LUMEX'),
};

function makeRecord(overrides?: Partial<ContentRecord>): ContentRecord {
  return {
    id: 'content-site-info',
    kind: 'siteInfo',
    key: 'site-info',
    status: 'draft',
    data: SITE_INFO,
    version: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'Seed',
    updatedById: 'system',
    history: [],
    ...overrides,
  };
}

function makeContent(
  overrides?: Partial<PublicSiteContent>,
): PublicSiteContent {
  return {
    siteInfo: SITE_INFO,
    navigation: {
      header: [],
      megaMenuFeatured: [],
      footerColumns: [],
      bottomNav: [],
    },
    home: { blocks: [] },
    banners: [],
    announcement: null,
    benefits: { items: [] },
    cta: null,
    faq: { categories: [], items: [] },
    consent: {
      cookieBanner: {
        title: L('Cookies', 'Cookies'),
        text: L('text', 'текст'),
        acceptLabel: L('Accept', 'Принять'),
        rejectLabel: L('Reject', 'Отклонить'),
      },
    },
    seo: {
      titleTemplate: '%s — LUMEX',
      defaultDescription: L('desc', 'описание'),
      hreflang: { hy: 'hy', ru: 'ru' },
      overrides: [],
    },
    pages: {},
    ...overrides,
  };
}

describe('content engine · commitContentVersion', () => {
  it('bumps the version, swaps in new data and snapshots the previous', () => {
    const record = makeRecord();
    const nextData: SiteInfoContent = {
      ...SITE_INFO,
      brandName: L('LUMEX', 'LUMEX RU'),
    };
    const next = commitContentVersion(record, nextData, ACTOR);

    expect(next.version).toBe(2);
    expect(next.data).toBe(nextData);
    expect(next.history).toHaveLength(1);
    expect(next.history[0].version).toBe(1);
    expect(next.history[0].data).toEqual(SITE_INFO);
    expect(next.updatedBy).toBe('Admin');
    expect(next.updatedById).toBe('u-admin');
  });

  it('records a deterministic diff summary on the snapshot', () => {
    const record = makeRecord();
    const nextData: SiteInfoContent = {
      ...SITE_INFO,
      tagline: L('new', 'new'),
    };
    const next = commitContentVersion(record, nextData, ACTOR);
    expect(next.history[0].diffSummary).toContain('tagline');
  });

  it('preserves status by default and applies an override when given', () => {
    const record = makeRecord({ status: 'draft' });
    expect(commitContentVersion(record, SITE_INFO, ACTOR).status).toBe('draft');
    expect(
      commitContentVersion(record, SITE_INFO, ACTOR, { status: 'published' })
        .status,
    ).toBe('published');
  });

  it('caps history at MAX_CONTENT_VERSIONS, newest first', () => {
    const fullHistory: ContentVersionSnapshot[] = Array.from(
      { length: MAX_CONTENT_VERSIONS },
      (_, i) => ({
        version: MAX_CONTENT_VERSIONS - i,
        data: SITE_INFO,
        diffSummary: '',
        updatedAt: '2026-01-01T00:00:00.000Z',
        updatedBy: 'Seed',
        updatedById: 'system',
      }),
    );
    const record = makeRecord({
      version: MAX_CONTENT_VERSIONS + 1,
      history: fullHistory,
    });
    const next = commitContentVersion(record, SITE_INFO, ACTOR);

    expect(next.history).toHaveLength(MAX_CONTENT_VERSIONS);
    expect(next.history[0].version).toBe(MAX_CONTENT_VERSIONS + 1);
    expect(next.version).toBe(MAX_CONTENT_VERSIONS + 2);
  });

  it('supports revert by re-committing a historical snapshot', () => {
    const record = makeRecord();
    const v2Data: SiteInfoContent = { ...SITE_INFO, brandName: L('B', 'B') };
    const v2 = commitContentVersion(record, v2Data, ACTOR);
    // Revert = commit the data captured in the v1 snapshot.
    const reverted = commitContentVersion(v2, v2.history[0].data, ACTOR);
    expect(reverted.version).toBe(3);
    expect(reverted.data).toEqual(SITE_INFO);
  });
});

describe('content engine · completeness', () => {
  it('reports no issues for fully translated seed content', () => {
    expect(checkPublicContentCompleteness(makeContent())).toEqual([]);
  });

  it('flags a required field empty in both locales as an error', () => {
    const issues = checkPublicContentCompleteness(
      makeContent({
        siteInfo: { ...SITE_INFO, brandName: L('', '') },
      }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'empty_field',
        where: 'siteInfo.brandName',
      }),
    );
  });

  it('flags a hero with no headline', () => {
    const hero: HeroBlock = {
      id: 'hero',
      kind: 'hero',
      enabled: true,
      order: 0,
      headline: L('', ''),
      subtext: L('s', 's'),
      primaryCta: { label: L('Shop', 'В магазин'), url: '/catalog' },
    };
    const issues = checkPublicContentCompleteness(
      makeContent({ home: { blocks: [hero] } }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: 'empty_field',
        where: 'home.hero.headline',
      }),
    );
  });

  it('flags a missing ru translation as a warning', () => {
    const issues = checkPublicContentCompleteness(
      makeContent({
        benefits: {
          items: [
            {
              id: 'b1',
              icon: 'Truck',
              title: L('Առաքում', ''),
              text: L('t', 't'),
              enabled: true,
            },
          ],
        },
      }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'missing_translation',
        where: 'benefits.b1.title',
      }),
    );
  });

  it('flags an expired banner', () => {
    const banner: Banner = {
      id: 'bn1',
      title: L('Sale', 'Скидка'),
      placement: 'home',
      priority: 1,
      enabled: true,
      endsAt: new Date(Date.now() - 60_000).toISOString(),
    };
    const issues = checkPublicContentCompleteness(
      makeContent({ banners: [banner] }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'expired_banner', where: 'banner.bn1' }),
    );
  });
});
