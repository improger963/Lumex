import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Mail, MapPin, Phone, Printer } from 'lucide-react';
import { Breadcrumbs } from '../common/Breadcrumbs';
import { PageTransition } from '../common/PageTransition';
import { Button } from '../ui/button';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { LEGAL_LAST_UPDATED, type LegalSection } from '../../lib/legalContent';
import { formatPhone, formatShortDate, getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type LegalPageLayoutProps = {
  title: string;
  sections: readonly LegalSection[];
  extraContent?: ReactNode;
};

export function LegalPageLayout({
  title,
  sections,
  extraContent,
}: LegalPageLayoutProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const headingRef = useFocusHeading();
  const { data: settings } = useStoreSettings();

  const formattedUpdatedDate = formatShortDate(LEGAL_LAST_UPDATED, lang);
  const storePhone = formatPhone(settings?.contactPhone || t('footer.phone'));
  const storeEmail = settings?.contactEmail || t('footer.email');
  const storeAddress = settings
    ? getLocalized(settings.address, lang)
    : t('footer.address');

  return (
    <PageTransition className="space-y-8">
      <div className="no-print">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: title },
          ]}
        />
      </div>

      <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
        {/* Sticky desktop TOC */}
        <aside className="no-print lg:sticky lg:top-24 lg:w-64 lg:shrink-0">
          <nav
            aria-label={t('legal.tocTitle')}
            className="rounded-lg border border-lumex-mist bg-lumex-sand/60 p-4"
          >
            <p className="mb-3 font-heading text-small font-semibold text-lumex-graphite">
              {t('legal.tocTitle')}
            </p>
            <ol className="space-y-1.5 text-small">
              {sections.map((section, idx) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="block rounded-sm py-1 text-lumex-stone transition-colors hover:text-lumex-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-amber"
                  >
                    <span className="mr-1.5 font-mono text-caption text-lumex-stone">
                      {idx + 1}.
                    </span>
                    {section.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        {/* Main reading column (max-width 720px) */}
        <article className="min-w-0 max-w-[720px] flex-1 space-y-8 print:max-w-none">
          <header className="space-y-3 border-b border-lumex-mist pb-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-heading text-2xl font-bold text-lumex-graphite outline-none sm:text-h1"
              >
                {title}
              </h1>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="no-print shrink-0"
              >
                <Printer className="size-4" aria-hidden="true" />
                <span>{t('legal.print')}</span>
              </Button>
            </div>
            <p className="font-mono text-caption text-lumex-stone tabular-nums">
              {t('legal.lastUpdatedLabel', { date: formattedUpdatedDate })}
            </p>
          </header>

          <div className="space-y-8">
            {sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-24 space-y-3"
              >
                <h2 className="font-heading text-lg font-semibold text-lumex-graphite sm:text-h3">
                  {section.title}
                </h2>
                {section.paragraphs.map((p, idx) => (
                  <p
                    key={idx}
                    className="text-body leading-relaxed text-lumex-graphite/90"
                  >
                    {p}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="list-disc space-y-1.5 pl-5 text-body leading-relaxed text-lumex-graphite/90">
                    {section.bullets.map((bullet, idx) => (
                      <li key={idx}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          {extraContent}

          {/* Store contact summary */}
          <section className="rounded-lg border border-lumex-mist bg-lumex-sand/50 p-5 space-y-3">
            <h2 className="font-heading text-base font-semibold text-lumex-graphite">
              {t('footer.contactGroup')}
            </h2>
            <div className="grid grid-cols-1 gap-2 text-small text-lumex-stone sm:grid-cols-3">
              <p className="flex items-center gap-2 text-lumex-graphite">
                <Phone className="size-4 shrink-0 text-lumex-stone" aria-hidden="true" />
                <span className="font-mono tabular-nums">{storePhone}</span>
              </p>
              <p className="flex items-center gap-2 text-lumex-graphite">
                <Mail className="size-4 shrink-0 text-lumex-stone" aria-hidden="true" />
                <span>{storeEmail}</span>
              </p>
              <p className="flex items-center gap-2 text-lumex-graphite">
                <MapPin className="size-4 shrink-0 text-lumex-stone" aria-hidden="true" />
                <span>{storeAddress}</span>
              </p>
            </div>
          </section>

          {/* Mandatory informational disclaimer */}
          <footer className="rounded-lg border border-lumex-mist bg-white px-5 py-4 text-small text-lumex-stone">
            {t('legal.disclaimer')}
          </footer>
        </article>
      </div>
    </PageTransition>
  );
}
