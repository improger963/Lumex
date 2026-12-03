import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, HelpCircle } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EditorialHeader } from '../../components/common/EditorialHeader';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { buildBreadcrumbJsonLd, usePageSeo, type JsonLdSchema } from '../../lib/seo';
import { cn } from '../../lib/utils';

type FaqEntry = {
  q: string;
  a: string;
};

export function FaqPage() {
  const { t } = useTranslation();
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const items = useMemo(() => {
    const raw = t('trust.faqItems', { returnObjects: true });
    return Array.isArray(raw) ? (raw as FaqEntry[]) : [];
  }, [t]);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/faq`;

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
    title: `${t('trust.faqTitle')} — LUMEX`,
    description: t('trust.faqSubtitle'),
    canonical,
    jsonLd: [
      faqSchema,
      buildBreadcrumbJsonLd([
        { name: t('common.breadcrumbHome'), url: `${origin}/` },
        { name: t('trust.faqTitle'), url: canonical },
      ]),
    ],
  });

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('trust.faqTitle') },
        ]}
      />

      <EditorialHeader
        eyebrow={t('trust.faqNav')}
        title={t('trust.faqTitle')}
        subtitle={t('trust.faqSubtitle')}
      />

      <div className="space-y-3">
        {items.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <Card key={item.q} className="overflow-hidden">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenIndex(isOpen ? null : idx)}
                className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:gap-4 sm:px-6"
              >
                <span className="flex min-w-0 items-center gap-3 font-heading text-base font-semibold text-ink">
                  <HelpCircle className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span className="min-w-0 break-words">{item.q}</span>
                </span>
                <ChevronDown
                  className={cn(
                    'size-4 shrink-0 text-ink-muted transition-transform duration-200',
                    isOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
              {isOpen && (
                <div className="border-t border-border-subtle bg-surface-muted/45 px-4 py-4 text-body leading-relaxed text-ink-muted sm:px-6">
                  {item.a}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <div className="flex flex-col gap-4 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-1">
          <p className="font-heading text-base font-bold text-ink">
            {t('trust.callbackTitle')}
          </p>
          <p className="text-small text-ink-muted">{t('trust.callbackDesc')}</p>
        </div>
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link to="/contact" />}
          className="w-full shrink-0 sm:w-auto"
        >
          {t('nav.contact')}
        </Button>
      </div>
    </div>
  );
}
