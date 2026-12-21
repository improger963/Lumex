import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BRAND_NAME,
  DEFAULT_TITLE_TEMPLATE,
  formatBrandTitle,
  resolveBrandTitle,
  resolveBrandName,
} from '../brand';

describe('brand constants', () => {
  it('keeps the seeded brand and template in sync', () => {
    expect(DEFAULT_BRAND_NAME).toBe('LUMEX');
    expect(DEFAULT_TITLE_TEMPLATE).toBe('%s — LUMEX');
  });

  it('defaults only missing brand values and preserves explicit emptiness', () => {
    expect(resolveBrandName('')).toBe('');
    expect(resolveBrandName(undefined)).toBe(DEFAULT_BRAND_NAME);
    expect(resolveBrandName('  ACME  ')).toBe('ACME');
  });
});

describe('resolveBrandTitle', () => {
  it('keeps the default output byte-identical while the brand is LUMEX', () => {
    expect(resolveBrandTitle('Զամբյուղ — LUMEX')).toBe('Զամբյուղ — LUMEX');
    expect(resolveBrandTitle('Կատալոգ — LUMEX')).toBe('Կատալոգ — LUMEX');
    expect(resolveBrandTitle('404 — Էջը չի գտնվել — LUMEX')).toBe(
      '404 — Էջը չի գտնվել — LUMEX',
    );
    expect(resolveBrandTitle('Պատվեր ORD-1 — LUMEX', 'LUMEX')).toBe(
      'Պատվեր ORD-1 — LUMEX',
    );
  });

  it('appends the configured brand to a brand-less title', () => {
    expect(resolveBrandTitle('Առաքում')).toBe('Առաքում — LUMEX');
    expect(resolveBrandTitle('Առաքում', 'ACME')).toBe('Առաքում — ACME');
  });

  it('rebuilds a legacy hardcoded suffix with the admin brand', () => {
    expect(resolveBrandTitle('Կատալոգ — LUMEX', 'ACME')).toBe('Կատալոգ — ACME');
    expect(resolveBrandTitle('404 — Էջը չի գտնվել — LUMEX', 'ACME')).toBe(
      '404 — Էջը չի գտնվել — ACME',
    );
  });

  it('normalises the legacy pipe separator to the configured template', () => {
    expect(resolveBrandTitle('403 — Արգելված է | LUMEX')).toBe(
      '403 — Արգելված է — LUMEX',
    );
  });

  it('does not duplicate a title that is already the brand', () => {
    expect(resolveBrandTitle('LUMEX')).toBe('LUMEX');
    expect(resolveBrandTitle('ACME', 'ACME')).toBe('ACME');
  });

  it('resolves an empty title to the brand', () => {
    expect(resolveBrandTitle('')).toBe('LUMEX');
    expect(resolveBrandTitle('   ', 'ACME')).toBe('ACME');
  });

  it('honours a custom template from admin content', () => {
    expect(resolveBrandTitle('Զամբյուղ — LUMEX', 'ACME', '%s :: LUMEX')).toBe(
      'Զամբյուղ :: ACME',
    );
  });

  it('keeps a product name that contains a separator intact besides the brand', () => {
    expect(resolveBrandTitle('Bosch GSR — 12V')).toBe('Bosch GSR — 12V — LUMEX');
  });
});

describe('explicit empty identity and SEO configuration', () => {
  it('does not revive a bundled brand suffix or a cleared title template', () => {
    expect(resolveBrandTitle('Catalog — LUMEX', '')).toBe('Catalog');
    expect(formatBrandTitle('Catalog', undefined, '')).toBe('Catalog');
    expect(formatBrandTitle('Catalog', '', 'ACME')).toBe('');
    expect(resolveBrandTitle('ACME', 'ACME', '')).toBe('');
  });
});

describe('formatBrandTitle', () => {
  it('appends the configured brand through the template', () => {
    expect(formatBrandTitle('Կատալոգ')).toBe('Կատալոգ — LUMEX');
    expect(formatBrandTitle('Կատալոգ', '%s — LUMEX', 'ACME')).toBe(
      'Կատալոգ — ACME',
    );
  });
});
