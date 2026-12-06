import type {
  LocalizedString,
  Locale,
  RichText,
  RichTextBlock,
  RichTextInline,
} from '../services/types';

/**
 * Safe rich-text utilities. Content is stored as a structured AST (see
 * `RichText` in services/types.ts), never raw HTML. These helpers validate and
 * normalize that AST and resolve URLs against a strict allowlist so that
 * rendering can never execute `javascript:`/`data:` payloads.
 */

/** Protocols permitted for user-authored links. Internal paths are always OK. */
const ALLOWED_URL_PROTOCOLS = ['http:', 'https:', 'tel:', 'mailto:'] as const;

/**
 * True when `url` is safe to render as an anchor href:
 *  - internal paths (`/...`, `#...`, relative) — always allowed
 *  - absolute URLs with an allowlisted protocol (http/https/tel/mailto)
 * Everything else (javascript:, data:, vbscript:, ...) is rejected.
 */
export function isAllowedUrl(url: string): boolean {
  const value = (url ?? '').trim();
  if (value.length === 0) return false;
  // Fragment / query-only links are always internal.
  if (value.startsWith('#') || value.startsWith('?')) {
    return true;
  }
  // Internal absolute path — but reject protocol-relative `//evil.com`, which a
  // browser would resolve against the current scheme and navigate off-site.
  if (value.startsWith('/')) {
    return !value.startsWith('//');
  }
  // Reject anything with a control char or embedded newline before parsing.
  if (/[\u0000-\u001F\u007F]/.test(value)) return false;
  // A bare "example.com" style link is treated as internal-relative → disallow
  // to avoid protocol-relative //evil.com surprises unless it has a scheme.
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return false;
  try {
    const parsed = new URL(value);
    return (ALLOWED_URL_PROTOCOLS as readonly string[]).includes(
      parsed.protocol.toLowerCase(),
    );
  } catch {
    return false;
  }
}

/** Returns `url` when allowed, otherwise a safe no-op `#`. */
export function safeUrl(url: string): string {
  return isAllowedUrl(url) ? url.trim() : '#';
}

/** Whether an anchor to `url` should carry rel="noopener noreferrer" (external). */
export function isExternalUrl(url: string): boolean {
  return /^https?:/i.test(url.trim());
}

const HEADING_LEVELS = new Set([1, 2, 3]);

function sanitizeInline(node: RichTextInline): RichTextInline | null {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'text') {
    if (typeof node.text !== 'string') return null;
    // Strip control characters; keep the text otherwise verbatim.
    const text = node.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    return {
      type: 'text',
      text,
      ...(node.bold ? { bold: true } : {}),
      ...(node.italic ? { italic: true } : {}),
    };
  }
  if (node.type === 'link') {
    if (typeof node.text !== 'string' || typeof node.href !== 'string') return null;
    return { type: 'link', text: node.text, href: safeUrl(node.href) };
  }
  return null;
}

function sanitizeInlines(list: unknown): RichTextInline[] {
  if (!Array.isArray(list)) return [];
  const out: RichTextInline[] = [];
  for (const item of list) {
    const clean = sanitizeInline(item as RichTextInline);
    if (clean) out.push(clean);
  }
  return out;
}

function sanitizeBlock(node: RichTextBlock): RichTextBlock | null {
  if (!node || typeof node !== 'object') return null;
  switch (node.type) {
    case 'paragraph':
      return { type: 'paragraph', children: sanitizeInlines(node.children) };
    case 'heading': {
      const level = HEADING_LEVELS.has(node.level) ? node.level : 2;
      return { type: 'heading', level, children: sanitizeInlines(node.children) };
    }
    case 'list': {
      const items = Array.isArray(node.items)
        ? node.items.map((item) => sanitizeInlines(item))
        : [];
      return { type: 'list', ordered: Boolean(node.ordered), items };
    }
    case 'image': {
      if (typeof node.mediaId !== 'string') return null;
      return {
        type: 'image',
        mediaId: node.mediaId,
        ...(node.alt ? { alt: node.alt } : {}),
      };
    }
    case 'break':
      return { type: 'break' };
    default:
      return null;
  }
}

/**
 * Deep-sanitizes a rich-text AST: drops unknown node types, neutralizes unsafe
 * URLs, clamps heading levels and strips control characters. Idempotent.
 */
export function sanitizeRichText(nodes: unknown): RichText {
  if (!Array.isArray(nodes)) return [];
  const out: RichTextBlock[] = [];
  for (const node of nodes) {
    const clean = sanitizeBlock(node as RichTextBlock);
    if (clean) out.push(clean);
  }
  return out;
}

/** True when a rich-text AST has no visible content. */
export function isEmptyRichText(nodes: RichText | undefined): boolean {
  if (!Array.isArray(nodes) || nodes.length === 0) return true;
  return nodes.every((block) => {
    if (block.type === 'image') return false;
    if (block.type === 'break') return false;
    if (block.type === 'list') {
      return block.items.every((item) =>
        item.every((inline) => inline.text.trim().length === 0),
      );
    }
    return block.children.every((inline) => inline.text.trim().length === 0);
  });
}

function inlineToText(inline: RichTextInline): string {
  return inline.text;
}

/** Flattens a rich-text AST to plain text (used for search + diff summaries). */
export function richTextToPlainText(nodes: RichText | undefined): string {
  if (!Array.isArray(nodes)) return '';
  return nodes
    .map((block) => {
      if (block.type === 'image') return '';
      if (block.type === 'break') return '\n';
      if (block.type === 'list') {
        return block.items
          .map((item) => item.map(inlineToText).join(''))
          .join('\n');
      }
      return block.children.map(inlineToText).join('');
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Resolves `{{token}}` placeholders (e.g. {{phone}}, {{email}}, {{address}},
 * {{hours}}) against a map. Unknown placeholders are left untouched so a typo
 * is visible rather than silently blank.
 */
export function resolvePlaceholders(
  text: string,
  values: Record<string, string | undefined>,
): string {
  if (typeof text !== 'string') return '';
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const replacement = values[key];
    return replacement === undefined ? match : replacement;
  });
}

/**
 * Content fallback chain for a localized string: requested locale → the other
 * locale → `seedDefault` → ''. Never returns a raw key or "undefined".
 */
export function resolveLocalized(
  value: LocalizedString | undefined | null,
  lang: Locale,
  seedDefault?: string,
): string {
  const primary = value?.[lang]?.trim();
  if (primary && primary.length > 0) return value![lang];
  const other: Locale = lang === 'ru' ? 'hy' : 'ru';
  const fallback = value?.[other]?.trim();
  if (fallback && fallback.length > 0) return value![other];
  if (seedDefault !== undefined) return seedDefault;
  return '';
}

/** Picks the localized rich-text branch for `lang`, falling back to the other. */
export function resolveLocalizedRichText(
  value: { hy: RichText; ru: RichText } | undefined | null,
  lang: Locale,
): RichText {
  const primary = value?.[lang];
  if (primary && !isEmptyRichText(primary)) return primary;
  const other: Locale = lang === 'ru' ? 'hy' : 'ru';
  const fallback = value?.[other];
  if (fallback && !isEmptyRichText(fallback)) return fallback;
  return [];
}

/** Convenience: build a single-paragraph rich-text AST from plain text lines. */
export function plainTextToRichText(text: string): RichText {
  const lines = (text ?? '').split(/\r?\n/).filter((line) => line.trim().length > 0);
  return lines.map((line) => ({
    type: 'paragraph' as const,
    children: [{ type: 'text' as const, text: line }],
  }));
}

/** Extracts TOC anchor entries matching RichText component's heading IDs. */
export function extractRichTextHeadings(
  nodes: RichText | undefined,
): { id: string; title: string }[] {
  const safe = sanitizeRichText(nodes);
  const headings: { id: string; title: string }[] = [];
  safe.forEach((block, index) => {
    if (block.type !== 'heading') return;
    const title = block.children.map((inline) => inline.text).join('').trim();
    if (!title) return;
    headings.push({ id: `section-${index}`, title });
  });
  return headings;
}
