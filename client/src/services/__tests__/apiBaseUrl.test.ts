import { describe, expect, it } from 'vitest';
import { buildApiUrl, getApiBaseUrl, normalizeApiBase } from '../http/client';

/**
 * Audit F02 — the production API-base contract:
 *   * the configured base is an ORIGIN or empty (same-origin);
 *   * a base that already carries /api/v1 never doubles the prefix;
 *   * a relative result resolves against the browser origin instead of
 *     throwing in `new URL`.
 *
 * `vi.stubEnv` does not reach `import.meta.env` in this project's vitest setup,
 * so the normalization rules are tested through the pure exported helper, and
 * the build/resolve behaviour through the shipped same-origin default.
 */
describe('normalizeApiBase (audit F02)', () => {
  it('an absolute origin passes through verbatim', () => {
    expect(normalizeApiBase('https://api.example.am')).toBe('https://api.example.am');
  });

  it('an absolute base carrying the prefix is trimmed, never doubled', () => {
    expect(normalizeApiBase('https://api.example.am/api/v1')).toBe('https://api.example.am');
    expect(normalizeApiBase('https://api.example.am/api/v1/')).toBe('https://api.example.am');
  });

  it('a relative prefixed base normalizes to same-origin (empty)', () => {
    expect(normalizeApiBase('/api/v1')).toBe('');
    expect(normalizeApiBase('/api/v1/')).toBe('');
    expect(normalizeApiBase('')).toBe('');
  });

  it('trailing slashes and surrounding whitespace are trimmed', () => {
    expect(normalizeApiBase('https://api.example.am///')).toBe('https://api.example.am');
    expect(normalizeApiBase('  https://api.example.am  ')).toBe('https://api.example.am');
  });

  it('an origin without the prefix keeps its trailing-slash trim only', () => {
    expect(normalizeApiBase('https://api.example.am/')).toBe('https://api.example.am');
  });
});

describe('buildApiUrl with the shipped same-origin default (audit F02)', () => {
  it('resolves the relative base against the browser origin', () => {
    expect(getApiBaseUrl()).toBe('');
    expect(buildApiUrl('/catalog/products')).toBe(
      `${window.location.origin}/api/v1/catalog/products`,
    );
  });

  it('appends the prefix exactly once', () => {
    const url = buildApiUrl('/health/ready');
    expect(url.split('/api/v1')).toHaveLength(2);
  });

  it('query serialization survives normalization', () => {
    const url = buildApiUrl('/catalog/products', { inStock: true, ids: ['1', '2'] });
    expect(url).toContain('inStock=1');
    expect(url).toContain('ids%5B%5D=1');
    expect(url).toContain('ids%5B%5D=2');
  });
});