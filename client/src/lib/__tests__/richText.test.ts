import { describe, expect, it } from 'vitest';
import {
  isAllowedUrl,
  isEmptyRichText,
  isExternalUrl,
  plainTextToRichText,
  resolveLocalized,
  resolveLocalizedRichText,
  resolvePlaceholders,
  richTextToPlainText,
  safeUrl,
  sanitizeRichText,
} from '../richText';
import type { RichText } from '../../services/types';

describe('richText · URL allowlist', () => {
  it('allows http/https/tel/mailto and internal paths', () => {
    expect(isAllowedUrl('https://lumex.am')).toBe(true);
    expect(isAllowedUrl('http://lumex.am/catalog')).toBe(true);
    expect(isAllowedUrl('tel:+37410123456')).toBe(true);
    expect(isAllowedUrl('mailto:info@lumex.am')).toBe(true);
    expect(isAllowedUrl('/catalog')).toBe(true);
    expect(isAllowedUrl('#reviews')).toBe(true);
    expect(isAllowedUrl('?sort=new')).toBe(true);
  });

  it('rejects script/data/vbscript payloads', () => {
    expect(isAllowedUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedUrl('JaVaScRiPt:alert(1)')).toBe(false);
    expect(isAllowedUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedUrl('vbscript:msgbox(1)')).toBe(false);
  });

  it('rejects scheme-less and protocol-relative URLs', () => {
    expect(isAllowedUrl('example.com')).toBe(false);
    expect(isAllowedUrl('//evil.com')).toBe(false);
    expect(isAllowedUrl('')).toBe(false);
    expect(isAllowedUrl('   ')).toBe(false);
  });

  it('rejects URLs with embedded control characters / newlines', () => {
    expect(isAllowedUrl('https://lumex.am/\u0000evil')).toBe(false);
    expect(isAllowedUrl('java\nscript:alert(1)')).toBe(false);
  });

  it('safeUrl neutralizes disallowed URLs to "#"', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('#');
    expect(safeUrl('//evil.com')).toBe('#');
    expect(safeUrl('https://lumex.am')).toBe('https://lumex.am');
  });

  it('isExternalUrl flags only http(s)', () => {
    expect(isExternalUrl('https://lumex.am')).toBe(true);
    expect(isExternalUrl('http://lumex.am')).toBe(true);
    expect(isExternalUrl('tel:+37410123456')).toBe(false);
    expect(isExternalUrl('/catalog')).toBe(false);
  });
});

describe('richText · sanitizer', () => {
  it('drops unknown node types and non-array input', () => {
    expect(sanitizeRichText('nope')).toEqual([]);
    expect(sanitizeRichText([{ type: 'script', src: 'x' }])).toEqual([]);
    expect(sanitizeRichText([null, undefined, 42])).toEqual([]);
  });

  it('neutralizes an unsafe link href but keeps the node', () => {
    const clean = sanitizeRichText([
      {
        type: 'paragraph',
        children: [{ type: 'link', text: 'click', href: 'javascript:alert(1)' }],
      },
    ]);
    expect(clean).toEqual([
      { type: 'paragraph', children: [{ type: 'link', text: 'click', href: '#' }] },
    ]);
  });

  it('clamps an out-of-range heading level to 2', () => {
    const clean = sanitizeRichText([
      { type: 'heading', level: 6, children: [{ type: 'text', text: 'H' }] },
    ]);
    expect(clean[0]).toMatchObject({ type: 'heading', level: 2 });
  });

  it('strips control characters from text and preserves bold/italic flags', () => {
    const clean = sanitizeRichText([
      {
        type: 'paragraph',
        children: [
          { type: 'text', text: 'a\u0000b\u0007c', bold: true },
          { type: 'text', text: 'plain' },
        ],
      },
    ]);
    const block = clean[0];
    expect(block.type).toBe('paragraph');
    if (block.type === 'paragraph') {
      expect(block.children[0]).toEqual({ type: 'text', text: 'abc', bold: true });
      expect(block.children[1]).toEqual({ type: 'text', text: 'plain' });
    }
  });

  it('keeps image nodes with a string mediaId and drops malformed ones', () => {
    const clean = sanitizeRichText([
      { type: 'image', mediaId: 'media-1' },
      { type: 'image' },
    ]);
    expect(clean).toEqual([{ type: 'image', mediaId: 'media-1' }]);
  });

  it('is idempotent', () => {
    const input: RichText = [
      { type: 'heading', level: 1, children: [{ type: 'text', text: 'Hi' }] },
      {
        type: 'list',
        ordered: true,
        items: [[{ type: 'text', text: 'one' }]],
      },
    ];
    const once = sanitizeRichText(input);
    const twice = sanitizeRichText(once);
    expect(twice).toEqual(once);
  });
});

describe('richText · emptiness / plain text', () => {
  it('detects empty rich text', () => {
    expect(isEmptyRichText(undefined)).toBe(true);
    expect(isEmptyRichText([])).toBe(true);
    expect(
      isEmptyRichText([{ type: 'paragraph', children: [{ type: 'text', text: '  ' }] }]),
    ).toBe(true);
    expect(
      isEmptyRichText([{ type: 'paragraph', children: [{ type: 'text', text: 'x' }] }]),
    ).toBe(false);
    expect(isEmptyRichText([{ type: 'image', mediaId: 'm' }])).toBe(false);
  });

  it('flattens to plain text', () => {
    const nodes: RichText = [
      { type: 'heading', level: 2, children: [{ type: 'text', text: 'Title' }] },
      {
        type: 'paragraph',
        children: [
          { type: 'text', text: 'Hello ' },
          { type: 'link', text: 'world', href: 'https://lumex.am' },
        ],
      },
    ];
    expect(richTextToPlainText(nodes)).toBe('Title\nHello world');
  });

  it('builds rich text from plain text lines', () => {
    expect(plainTextToRichText('a\n\nb')).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'a' }] },
      { type: 'paragraph', children: [{ type: 'text', text: 'b' }] },
    ]);
  });
});

describe('richText · placeholders', () => {
  it('resolves known tokens and leaves unknown ones visible', () => {
    expect(
      resolvePlaceholders('Call {{phone}} or {{ email }}', {
        phone: '+374',
        email: 'a@b.c',
      }),
    ).toBe('Call +374 or a@b.c');
    expect(resolvePlaceholders('{{missing}}', {})).toBe('{{missing}}');
  });

  it('is safe on non-string input', () => {
    expect(resolvePlaceholders(undefined as unknown as string, {})).toBe('');
  });
});

describe('richText · localized fallback chain', () => {
  it('prefers the requested locale', () => {
    expect(resolveLocalized({ hy: 'բարև', ru: 'привет' }, 'ru')).toBe('привет');
    expect(resolveLocalized({ hy: 'բարև', ru: 'привет' }, 'hy')).toBe('բարև');
  });

  it('falls back to the other locale when the requested one is blank', () => {
    expect(resolveLocalized({ hy: 'բարև', ru: '   ' }, 'ru')).toBe('բարև');
    expect(resolveLocalized({ hy: '', ru: 'привет' }, 'hy')).toBe('привет');
  });

  it('falls back to the seed default, then to empty string', () => {
    expect(resolveLocalized({ hy: '', ru: '' }, 'hy', 'LUMEX')).toBe('LUMEX');
    expect(resolveLocalized(undefined, 'hy', 'LUMEX')).toBe('LUMEX');
    expect(resolveLocalized(null, 'ru')).toBe('');
  });

  it('never returns the literal string "undefined"', () => {
    const result = resolveLocalized(undefined, 'hy');
    expect(result).toBe('');
    expect(result).not.toContain('undefined');
  });

  it('resolves localized rich text with cross-locale fallback', () => {
    const value = {
      hy: [{ type: 'paragraph', children: [{ type: 'text', text: 'hy' }] }] as RichText,
      ru: [] as RichText,
    };
    expect(resolveLocalizedRichText(value, 'ru')).toEqual(value.hy);
    expect(resolveLocalizedRichText({ hy: [], ru: [] }, 'hy')).toEqual([]);
  });
});
