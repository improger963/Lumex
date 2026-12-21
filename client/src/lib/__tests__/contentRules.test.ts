import { describe, expect, it } from 'vitest';
import {
  KIND_CAPABILITY,
  MAX_CONTENT_VERSIONS,
  SINGLETON_CONTENT_KEYS,
  checkLocalized,
  isPubliclyEffective,
  isRecordEffective,
  isValidContentData,
  isSeoOverridePath,
  STOREFRONT_SEO_PATHS,
  nextScheduleBoundary,
  pageKey,
  summarizeContentDiff,
  type CompletenessIssue,
} from '../contentRules';

describe('SEO override pathname validation', () => {
  it('accepts every existing static storefront suggestion and record paths', () => {
    for (const path of [...STOREFRONT_SEO_PATHS, '/category/drills', '/brand/bosch', '/product/gsr-12v', '/page/about']) {
      expect(isSeoOverridePath(path)).toBe(true);
    }
  });
  it.each(['', 'catalog', '//example.com', 'https://example.com/catalog', '/catalog?sort=price', '/catalog#top', '/catalog/', '/a/../b', '/a%2fb', '/a b', `/${'x'.repeat(500)}`])('rejects ambiguous or invalid path %s', (path) => {
    expect(isSeoOverridePath(path)).toBe(false);
  });
});

const NOW = Date.parse('2026-06-01T12:00:00.000Z');
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

describe('contentRules · publication effectiveness', () => {
  it('never shows a draft', () => {
    expect(isPubliclyEffective('draft', undefined, undefined, NOW)).toBe(false);
    expect(isPubliclyEffective('draft', iso(-1000), undefined, NOW)).toBe(false);
  });

  it('shows a published record until its unpublish window passes', () => {
    expect(isPubliclyEffective('published', undefined, undefined, NOW)).toBe(true);
    expect(isPubliclyEffective('published', undefined, iso(1000), NOW)).toBe(true);
    expect(isPubliclyEffective('published', undefined, iso(-1000), NOW)).toBe(false);
  });

  it('shows a scheduled record only inside [publishAt, unpublishAt)', () => {
    expect(isPubliclyEffective('scheduled', iso(1000), undefined, NOW)).toBe(false);
    expect(isPubliclyEffective('scheduled', iso(-1000), undefined, NOW)).toBe(true);
    expect(
      isPubliclyEffective('scheduled', iso(-1000), iso(1000), NOW),
    ).toBe(true);
    expect(
      isPubliclyEffective('scheduled', iso(-2000), iso(-1000), NOW),
    ).toBe(false);
  });

  it('ignores invalid date strings (treated as no bound)', () => {
    expect(isPubliclyEffective('published', 'not-a-date', undefined, NOW)).toBe(
      true,
    );
  });

  it('isRecordEffective wraps the same logic over a record shape', () => {
    expect(
      isRecordEffective({ status: 'published' }, NOW),
    ).toBe(true);
    expect(
      isRecordEffective({ status: 'scheduled', publishAt: iso(5000) }, NOW),
    ).toBe(false);
  });
});

describe('contentRules · next schedule boundary', () => {
  it('returns undefined when nothing is scheduled in the future', () => {
    expect(nextScheduleBoundary([], NOW)).toBeUndefined();
    expect(
      nextScheduleBoundary(
        [
          { status: 'published' },
          { status: 'published', unpublishAt: iso(-1000) },
          { status: 'published', publishAt: iso(-5000) },
        ],
        NOW,
      ),
    ).toBeUndefined();
  });

  it('picks the earliest future publish or unpublish instant', () => {
    const soon = Date.parse(iso(2_000));
    const later = Date.parse(iso(9_000));
    expect(
      nextScheduleBoundary(
        [
          { status: 'scheduled', publishAt: iso(9_000) },
          { status: 'published', unpublishAt: iso(2_000) },
          { status: 'published', unpublishAt: iso(5_000) },
        ],
        NOW,
      ),
    ).toBe(soon);
    expect(later).toBeGreaterThan(soon);
  });

  it('ignores draft records because visitors never see them', () => {
    expect(
      nextScheduleBoundary(
        [
          { status: 'draft', publishAt: iso(1_000) },
          { status: 'scheduled', publishAt: iso(4_000) },
        ],
        NOW,
      ),
    ).toBe(Date.parse(iso(4_000)));
  });

  it('ignores invalid timestamps', () => {
    expect(
      nextScheduleBoundary(
        [{ status: 'published', unpublishAt: 'not-a-date' }],
        NOW,
      ),
    ).toBeUndefined();
  });
});

describe('contentRules · diff summary', () => {
  it('reports scalar changes, adds and removes', () => {
    expect(summarizeContentDiff({ a: 1 }, { a: 2 })).toBe('a changed');
    expect(summarizeContentDiff({}, { b: 1 })).toBe('b added');
    expect(summarizeContentDiff({ c: 1 }, {})).toBe('c removed');
  });

  it('reports array length deltas', () => {
    expect(summarizeContentDiff({ items: [1, 2] }, { items: [1, 2, 3] })).toBe(
      'items (2→3)',
    );
  });

  it('returns a stable message when nothing changed', () => {
    expect(summarizeContentDiff({ a: 1 }, { a: 1 })).toBe('no field changes');
    expect(summarizeContentDiff(undefined, undefined)).toBe('no field changes');
  });

  it('sorts multiple changed keys deterministically', () => {
    expect(summarizeContentDiff({ b: 1, a: 1 }, { b: 2, a: 2 })).toBe(
      'a changed, b changed',
    );
  });
});

describe('contentRules · keys and capability mapping', () => {
  it('builds a stable page key from a slug', () => {
    expect(pageKey('about')).toBe('page:about');
    expect(pageKey('privacy')).toBe('page:privacy');
  });

  it('maps every content kind to a capability', () => {
    expect(KIND_CAPABILITY.siteInfo).toBe('content.siteInfo');
    expect(KIND_CAPABILITY.home).toBe('content.homeBuilder');
    expect(KIND_CAPABILITY.page).toBe('content.pages');
    expect(KIND_CAPABILITY.consent).toBe('content.legal');
    expect(KIND_CAPABILITY.seo).toBe('content.seo');
  });

  it('has a singleton key for every non-page kind', () => {
    expect(SINGLETON_CONTENT_KEYS.siteInfo).toBe('site-info');
    expect(SINGLETON_CONTENT_KEYS.home).toBe('home');
    expect(SINGLETON_CONTENT_KEYS.faq).toBe('faq');
  });

  it('caps retained versions at 20', () => {
    expect(MAX_CONTENT_VERSIONS).toBe(20);
  });
});

describe('contentRules · structural validation', () => {
  it('validates container kinds by their array/string shape', () => {
    expect(isValidContentData('home', { blocks: [] })).toBe(true);
    expect(isValidContentData('home', {})).toBe(false);
    expect(isValidContentData('navigation', { header: [] })).toBe(true);
    expect(isValidContentData('banners', { items: [] })).toBe(true);
    expect(isValidContentData('faq', { items: [] })).toBe(true);
    expect(isValidContentData('page', { slug: 'about' })).toBe(true);
    expect(isValidContentData('page', { slug: 42 })).toBe(false);
  });

  it('rejects null/undefined data', () => {
    expect(isValidContentData('siteInfo', undefined)).toBe(false);
    expect(isValidContentData('siteInfo', null)).toBe(false);
    expect(isValidContentData('siteInfo', {})).toBe(true);
  });
});

describe('contentRules · completeness checks', () => {
  it('flags a required field that is empty in both locales as an error', () => {
    const issues: CompletenessIssue[] = [];
    checkLocalized({ hy: '', ru: '' }, 'siteInfo.brandName', issues, {
      required: true,
    });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'empty_field',
        where: 'siteInfo.brandName',
      }),
    ]);
  });

  it('flags a missing ru translation as a warning', () => {
    const issues: CompletenessIssue[] = [];
    checkLocalized({ hy: 'բարև', ru: '' }, 'siteInfo.tagline', issues);
    expect(issues).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'missing_translation' }),
    ]);
  });

  it('reports nothing when both locales are present', () => {
    const issues: CompletenessIssue[] = [];
    checkLocalized({ hy: 'բարև', ru: 'привет' }, 'x', issues, { required: true });
    expect(issues).toEqual([]);
  });

  it('treats a non-required all-empty field as silent', () => {
    const issues: CompletenessIssue[] = [];
    checkLocalized({ hy: '', ru: '' }, 'optional', issues);
    expect(issues).toEqual([]);
  });
});
