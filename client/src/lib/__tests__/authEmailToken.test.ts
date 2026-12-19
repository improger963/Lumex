import { describe, expect, it } from 'vitest';
import { readEmailToken } from '../authEmailToken';

const TOKEN = 'aB3dE6fH9jK2mN5pQ8rS1tU4vW7xZ0cB3dE6fH9jK2mN5pQ8';

describe('readEmailToken', () => {
  it('reads the token from the URL fragment (never sent to the server)', () => {
    expect(readEmailToken('', `#token=${TOKEN}`)).toBe(TOKEN);
  });

  it('falls back to the query string for links already in inboxes', () => {
    expect(readEmailToken(`?token=${TOKEN}`, '')).toBe(TOKEN);
  });

  it('prefers the fragment when both forms are present', () => {
    expect(readEmailToken(`?token=${TOKEN}`, '#token=fragmentValue')).toBe('fragmentValue');
  });

  it('decodes url-encoded tokens', () => {
    expect(readEmailToken('', `#token=${encodeURIComponent('abc+/=def')}`)).toBe('abc+/=def');
  });

  it('returns an empty string when the link carries no token', () => {
    expect(readEmailToken('', '')).toBe('');
    expect(readEmailToken('?lang=ru', '')).toBe('');
    expect(readEmailToken('', '#section')).toBe('');
  });

  it('keeps other fragment parameters out of the token', () => {
    expect(readEmailToken('', `#token=${TOKEN}&src=email`)).toBe(TOKEN);
  });
});
