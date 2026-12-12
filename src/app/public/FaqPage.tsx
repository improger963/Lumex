import { Fragment, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, HelpCircle } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { RichText } from '../../components/common/RichText';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { useContentLang, useContentTranslator, useFaq } from '../../hooks/useContent';
import { resolveLocalizedRichText, richTextToPlainText } from '../../lib/richText';
import { buildBreadcrumbJsonLd, resolveCanonicalUrl, usePageSeo, type JsonLdSchema } from '../../lib/seo';
import { buildCanonicalUrl } from '../../lib/seoConfig';
import { cn } from '../../lib/utils';
import type { RichText as RichTextAst } from '../../services/types';

type FaqEntry = {
  q: string;
  a: string;
  /** Optional topic heading rendered above the first question of a group. */
  topic?: string;
  /** CMS answers keep their structured AST so formatting survives. */
  nodes?: RichTextAst;
};

export function FaqPage() {
  const { t } = useTranslation();
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const headingRef = useFocusHeading();
  const accordionId = useId();
  const { faq } = useFaq();
  const tr = useContentTranslator();
  const lang = useContentLang();

  const items = useMemo(() => {
    const cmsCategories = faq?.categories ?? [];
    const categoryOrder = new Map(cmsCategories.map((category) => [category.id, category.order]));
    const categoryTitle = new Map(cmsCategories.map((category) => [category.id, tr(category.title)]));
    const orderOf = (item: { categoryId?: string }) =>
      item.categoryId ? categoryOrder.get(item.categoryId) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;

    // Group by CMS category (falling back to the item order) so editors keep
    // their topical sections instead of a flat list.
    const sorted = [...(faq?.items ?? [])]
      .filter((item) => item.enabled)
      .sort((a, b) => orderOf(a) - orderOf(b) || a.order - b.order);

    let previousCategory: string | undefined;
    const fromCms: FaqEntry[] = sorted
      .map((item) => {
        const nodes = resolveLocalizedRichText(item.answer, lang);
        const topic =
          item.categoryId && item.categoryId !== previousCategory
            ? categoryTitle.get(item.categoryId)
            : undefined;
        previousCategory = item.categoryId;
        return {
          q: tr(item.question),
          a: richTextToPlainText(nodes),
          nodes,
          ...(topic ? { topic } : {}),
        };
      })
      .filter((item) => item.q.length > 0);
    if (fromCms.length > 0) return fromCms;

    const raw = t('trust.faqItems', { returnObjects: true });
    return Array.isArray(raw) ? (raw as FaqEntry[]) : [];
  }, [faq, lang, t, tr]);

  const canonical = resolveCanonicalUrl('/faq', lang);
  const homeUrl = buildCanonicalUrl('/', '', lang);

  const faqSchema: JsonLdSchema = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    }),
    [items],
  );

  usePageSeo({
    title: t('trust.faqTitle'),
    description: t('trust.faqSubtitle'),
    canonical,
    jsonLd: [
      faqSchema,
      buildBreadcrumbJsonLd([
        { name: t('common.breadcrumbHome'), url: homeUrl },
        { name: t('trust.faqTitle'), url: canonical ?? homeUrl },
      ]),
    ],
  });

  return (
    <div className="lumex-customer-surface mx-auto max-w-3xl space-y-6 sm:space-y-8">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('trust.faqTitle') },
        ]}
      />

      <header className="space-y-3 border-b border-border-subtle pb-6">
        <span className="flex size-12 items-center justify-center rounded-control bg-emerald-50 text-emerald-800"><HelpCircle className="size-6" aria-hidden="true" strokeWidth={1.75} /></span>
        <h1 ref={headingRef} tabIndex={-1} className="font-heading text-section font-bold text-ink outline-none">{t('trust.faqTitle')}</h1>
        <p className="text-body leading-relaxed text-ink-muted">{t('trust.faqSubtitle')}</p>
      </header>

      <div className="space-y-3">
        {items.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <Fragment key={item.q}>
              {item.topic ? (
                <h2 className="pt-2 text-small font-semibold uppercase tracking-wide text-ink-muted">
                  {item.topic}
                </h2>
              ) : null}
              <Card className={cn('overflow-hidden', isOpen && 'border-emerald-200')}>
                <h2>
                  <button
                    type="button"
                    id={`${accordionId}-trigger-${idx}`}
                    aria-controls={`${accordionId}-panel-${idx}`}
                    aria-expanded={isOpen}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-4 text-left transition-colors duration-(--motion-button) hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:gap-4 sm:px-6"
                  >
                    <span className="flex min-w-0 items-center gap-3 font-heading text-body font-semibold text-ink">
                      <HelpCircle className="size-5 shrink-0 text-emerald-700" aria-hidden="true" strokeWidth={1.75} />
                      <span className="min-w-0 break-words">{item.q}</span>
                    </span>
                    <ChevronDown
                      className={cn('size-5 shrink-0 text-ink-muted transition-transform duration-(--motion-standard) motion-reduce:transition-none', isOpen && 'rotate-180')}
                      aria-hidden="true"
                    />
                  </button>
                </h2>
                <div
                  id={`${accordionId}-panel-${idx}`}
                  role="region"
                  aria-labelledby={`${accordionId}-trigger-${idx}`}
                  hidden={!isOpen}
                  className="border-t border-border-subtle bg-surface-muted/45 px-4 py-5 text-body leading-relaxed text-ink-muted [overflow-wrap:anywhere] sm:px-6"
                >
                  {item.nodes && item.nodes.length > 0 ? <RichText nodes={item.nodes} lang={lang} /> : item.a}
                </div>
              </Card>
            </Fragment>
          );
        })}
      </div>

      <div className="flex flex-col gap-4 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-1">
          <p className="font-heading text-h4 text-ink">
            {t('trust.callbackTitle')}
          </p>
          <p className="text-small text-ink-muted">{t('trust.callbackDesc')}</p>
        </div>
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link to="/contact" />}
          className="min-h-12 w-full shrink-0 py-3 sm:w-auto"
        >
          {t('nav.contact')}
        </Button>
      </div>
    </div>
  );
}
