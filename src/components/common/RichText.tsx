import type { ReactNode } from 'react';
import { LumexImage } from './LumexImage';
import {
  isExternalUrl,
  sanitizeRichText,
} from '../../lib/richText';
import type {
  LocalizedString,
  Locale,
  RichText as RichTextAst,
  RichTextInline,
} from '../../services/types';

export type MediaResolver = (
  mediaId: string,
) => { url: string; alt?: LocalizedString } | null | undefined;

type RichTextProps = {
  /** Rich-text AST. Sanitized again at render time for defence in depth. */
  nodes: RichTextAst | undefined;
  lang: Locale;
  resolveMedia?: MediaResolver;
  className?: string;
};

function renderInlines(
  inlines: RichTextInline[],
  lang: Locale,
  keyPrefix: string,
): ReactNode[] {
  return inlines.map((inline, index) => {
    const key = `${keyPrefix}-i${index}`;
    if (inline.type === 'link') {
      const external = isExternalUrl(inline.href);
      return (
        <a
          key={key}
          href={inline.href}
          className="text-emerald-700 underline underline-offset-2 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          {...(external
            ? { target: '_blank', rel: 'noopener noreferrer' }
            : {})}
        >
          {inline.text}
        </a>
      );
    }
    const text = inline.text;
    if (inline.bold && inline.italic) {
      return (
        <strong key={key}>
          <em>{text}</em>
        </strong>
      );
    }
    if (inline.bold) return <strong key={key}>{text}</strong>;
    if (inline.italic) return <em key={key}>{text}</em>;
    return <span key={key}>{text}</span>;
  });
}

/**
 * Renders a sanitized rich-text AST to React elements. Never uses
 * dangerouslySetInnerHTML: every node is mapped to a real element and every
 * link href has already passed the URL allowlist in `sanitizeRichText`.
 */
export function RichText({
  nodes,
  lang,
  resolveMedia,
  className,
}: RichTextProps) {
  const safe = sanitizeRichText(nodes);
  if (safe.length === 0) return null;

  return (
    <div className={className}>
      {safe.map((block, index) => {
        const key = `b${index}`;
        switch (block.type) {
          case 'heading': {
            const headingId = `section-${index}`;
            const children = renderInlines(block.children, lang, key);
            if (block.level === 1) {
              return (
                <h1 id={headingId} key={key} className="scroll-mt-28 font-heading text-h3 font-bold text-ink">
                  {children}
                </h1>
              );
            }
            if (block.level === 2) {
              return (
                <h2 id={headingId} key={key} className="scroll-mt-28 font-heading text-h4 font-bold text-ink">
                  {children}
                </h2>
              );
            }
            return (
              <h3 id={headingId} key={key} className="scroll-mt-28 font-heading text-body font-semibold text-ink">
                {children}
              </h3>
            );
          }
          case 'list': {
            const items = block.items.map((item, itemIndex) => (
              <li key={`${key}-li${itemIndex}`}>
                {renderInlines(item, lang, `${key}-li${itemIndex}`)}
              </li>
            ));
            return block.ordered ? (
              <ol
                key={key}
                className="my-3 list-decimal space-y-1 pl-5 text-small text-ink-muted"
              >
                {items}
              </ol>
            ) : (
              <ul
                key={key}
                className="my-3 list-disc space-y-1 pl-5 text-small text-ink-muted"
              >
                {items}
              </ul>
            );
          }
          case 'image': {
            const media = resolveMedia?.(block.mediaId);
            if (!media?.url) return null;
            const alt = block.alt?.[lang] ?? media.alt?.[lang] ?? '';
            return (
              <LumexImage
                key={key}
                src={media.url}
                alt={alt}
                className="my-4 rounded-card"
                imgClassName="object-cover"
              />
            );
          }
          case 'break':
            return <br key={key} />;
          case 'paragraph':
          default:
            return (
              <p key={key} className="my-2 text-small leading-relaxed text-ink-muted">
                {renderInlines(block.children, lang, key)}
              </p>
            );
        }
      })}
    </div>
  );
}
