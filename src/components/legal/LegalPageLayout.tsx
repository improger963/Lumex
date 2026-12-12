import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronDown, Mail, MapPin, Phone, Printer } from 'lucide-react';
import { Breadcrumbs } from '../common/Breadcrumbs';
import { PageTransition } from '../common/PageTransition';
import { Button } from '../ui/button';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { LEGAL_LAST_UPDATED, type LegalSection } from '../../lib/legalContent';
import { formatTelHref } from '../../lib/contact';
import { formatPhone, formatShortDate, getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type LegalPageLayoutProps = {
  title: string;
  sections: readonly LegalSection[];
  tocSections?: readonly { id: string; title: string }[];
  extraContent?: ReactNode;
};

export function LegalPageLayout({
  title,
  sections,
  tocSections,
  extraContent,
}: LegalPageLayoutProps) {
  const navSections = tocSections ?? sections;
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const headingRef = useFocusHeading();
  const { data: settings } = useStoreSettings();

  const formattedUpdatedDate = formatShortDate(LEGAL_LAST_UPDATED, lang);
  const rawPhone = settings?.contactPhone?.trim() || '';
  const storePhone = rawPhone ? formatPhone(rawPhone) : t('customerSpace.dataUnavailable');
  const storeEmail = settings?.contactEmail?.trim() || '';
  const storeAddress = settings ? getLocalized(settings.address, lang) : '';

  return (
    <PageTransition className="lumex-customer-surface space-y-6 sm:space-y-8">
      <div className="no-print">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: title },
          ]}
        />
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        {/* Mobile collapsible TOC accordion */}
        <details className="no-print group rounded-card border border-border-subtle bg-surface shadow-1 lg:hidden">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-small font-semibold text-ink">
            <span className="text-overline uppercase">{t('legal.tocTitle')}</span>
            <ChevronDown
              className="size-4 shrink-0 text-ink-muted transition-transform duration-(--motion-standard) group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <nav aria-label={t('legal.tocTitle')} className="border-t border-border-subtle px-4 py-3">
            <ol className="space-y-1 text-small">
              {navSections.map((section, idx) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="flex min-h-11 items-center rounded-control px-2 py-2 text-ink-muted transition-colors hover:bg-surface-muted hover:text-emerald-800"
                  >
                    <span className="mr-2 text-caption font-bold text-emerald-800 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span className="min-w-0 break-words">{section.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </details>

        {/* Sticky desktop TOC */}
        <aside className="no-print hidden lg:sticky lg:top-24 lg:block lg:w-[248px] lg:shrink-0">
          <nav
            aria-label={t('legal.tocTitle')}
            className="max-h-[calc(100dvh-7rem)] overflow-y-auto overscroll-contain rounded-card border border-border-subtle bg-surface p-4 shadow-1"
          >
            <p className="mb-3 text-overline uppercase text-ink">
              {t('legal.tocTitle')}
            </p>
            <ol className="space-y-2 text-small">
              {navSections.map((section, idx) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="flex min-h-11 items-start rounded-control px-2 py-3 text-ink-muted transition-colors duration-(--motion-button) hover:bg-surface-muted hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    <span className="mr-2 text-caption font-bold text-emerald-800 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span className="min-w-0 break-words">{section.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        {/* Main reading column (max-width 720px) */}
        <article className="min-w-0 max-w-[720px] flex-1 space-y-8 print:max-w-none">
          <header className="space-y-3 border-b border-border-subtle pb-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-heading text-section font-bold text-ink outline-none"
              >
                {title}
              </h1>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => window.print()}
                className="no-print shrink-0"
              >
                <Printer className="size-4" aria-hidden="true" strokeWidth={1.75} />
                <span>{t('legal.print')}</span>
              </Button>
            </div>
            <p className="text-caption text-ink-muted tabular-nums">
              {t('legal.lastUpdatedLabel', { date: formattedUpdatedDate })}
            </p>
          </header>

          <div className="space-y-8">
            {sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-28 space-y-3 [overflow-wrap:anywhere]"
              >
                <h2 className="font-heading text-h3 font-bold text-ink">
                  {section.title}
                </h2>
                {section.paragraphs.map((p, idx) => (
                  <p
                    key={idx}
                    className="text-body leading-relaxed text-ink/90"
                  >
                    {p}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="list-disc space-y-2 pl-5 text-body leading-relaxed text-ink/90 marker:text-emerald-600">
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
          <section className="space-y-3 rounded-card border border-border-subtle bg-surface-muted/70 p-4 sm:p-5">
            <h2 className="font-heading text-h4 text-ink">
              {t('footer.contactGroup')}
            </h2>
            <div className="grid grid-cols-1 gap-3 text-small text-ink-muted sm:grid-cols-2">
              <p className="flex min-w-0 items-center gap-2 text-ink">
                <Phone className="size-4 shrink-0 text-emerald-800" aria-hidden="true" strokeWidth={1.75} />
                {rawPhone ? <a href={formatTelHref(rawPhone)} className="inline-flex min-h-11 items-center break-words font-semibold text-emerald-800 tabular-nums hover:underline">{storePhone}</a> : <span>{storePhone}</span>}
              </p>
              <p className="flex min-w-0 items-center gap-2 text-ink">
                <Mail className="size-4 shrink-0 text-emerald-800" aria-hidden="true" strokeWidth={1.75} />
                {storeEmail ? <a href={`mailto:${storeEmail}`} className="inline-flex min-h-11 min-w-0 items-center break-all font-semibold text-emerald-800 hover:underline">{storeEmail}</a> : <span>{t('customerSpace.dataUnavailable')}</span>}
              </p>
              <p className="flex min-w-0 items-center gap-2 text-ink sm:col-span-2">
                <MapPin className="size-4 shrink-0 text-emerald-800" aria-hidden="true" strokeWidth={1.75} />
                <span className="min-w-0 break-words">{storeAddress || t('customerSpace.dataUnavailable')}</span>
              </p>
            </div>
            <div className="no-print flex flex-wrap gap-3 border-t border-border-subtle pt-3">
              <Button variant="outline" nativeButton={false} render={<Link to="/contact" />}>{t('nav.contact')}</Button>
              <Button variant="ghost" nativeButton={false} render={<Link to="/faq" />}>{t('trust.faqNav')}</Button>
            </div>
          </section>

          {/* Mandatory informational disclaimer */}
          <footer className="rounded-card border border-border-subtle bg-surface px-5 py-4 text-small text-ink-muted shadow-1">
            {t('legal.disclaimer')}
          </footer>
        </article>
      </div>
    </PageTransition>
  );
}
