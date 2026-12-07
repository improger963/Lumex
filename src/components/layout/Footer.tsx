import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import {
  useContentTranslator,
  useNavigation,
  useSiteBrand,
  useSiteInfo,
} from '../../hooks/useContent';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { invalidateDomain } from '../../lib/queryKeys';
import { isExternalUrl, safeUrl } from '../../lib/richText';
import { newsletterSchema, type NewsletterFormValues } from '../../lib/validation';
import { cn, formatPhone, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { MessengerLinks } from '../communication/MessengerLinks';
import { LanguageSwitch } from '../common/LanguageSwitch';
import { Logo } from './Logo';

export function Footer() {
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();
  const { navigation } = useNavigation();
  const { siteInfo } = useSiteInfo();
  const { brandName, legalName, taxId } = useSiteBrand();
  const tr = useContentTranslator();
  const [subscribed, setSubscribed] = useState(false);
  const [openSection, setOpenSection] = useState<'catalog' | 'info' | 'contact' | null>('contact');
  const year = new Date().getFullYear();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<NewsletterFormValues>({
    resolver: zodResolver(newsletterSchema),
    defaultValues: { email: '' },
  });

  const onSubscribe = async (values: NewsletterFormValues) => {
    try {
      await api.subscribeNewsletter(values.email, lang);
      invalidateDomain(queryClient, 'moderationChanged');
      setSubscribed(true);
      reset();
      toast.success(t('trust.newsletterSuccess'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const tagline = settings ? getLocalized(settings.tagline, lang) : t('brand.tagline');
  const address = settings ? getLocalized(settings.address, lang) : t('footer.address');
  const rawPhone = settings?.contactPhone || t('footer.phone');
  const phone = formatPhone(rawPhone);
  const telHref = `tel:${rawPhone.replace(/[^+\d]/g, '')}`;
  const email = settings?.contactEmail || t('footer.email');
  const hours = settings ? getLocalized(settings.workingHours, lang) : t('footer.hours');
  // CMS-authored copyright may embed a {{year}} token that i18next does not
  // interpolate; resolve it here so the rendered line always shows the current
  // year while preserving the admin-editable string.
  const copyrightText = (
    tr(siteInfo?.copyright, '') || t('footer.copyright', { year })
  ).replace(/\{\{\s*year\s*\}\}/g, String(year));
  // Product and cart routes stack a sticky action bar above the mobile bottom
  // nav; reserve that height so the newsletter form stays tappable.
  const hasStickyBar =
    location.pathname.startsWith('/product/') || location.pathname === '/cart';

  const cmsColumns = (navigation?.footerColumns ?? [])
    .map((column) => ({
      ...column,
      links: column.links.filter((link) => link.enabled && link.url),
    }))
    .filter((column) => column.links.length > 0);

  const linkClass =
    'inline-flex min-h-11 md:min-h-0 items-center text-ink-subtle transition-colors hover:text-white';

  return (
    <footer className="no-print relative mt-8 overflow-hidden rounded-t-hero bg-obsidian-900 text-white">
      <div
        style={{ paddingBottom: 'max(6rem, calc(var(--lumex-floating-bottom, 0px) + var(--lumex-support-height, 0px) + 68px))' }}
        className={cn(
          'lumex-container pt-12 pb-24 sm:pt-14 md:pb-16 lg:pt-16',
          hasStickyBar &&
            'pb-[calc(9.75rem+env(safe-area-inset-bottom,0px))] md:pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]',
        )}
      >
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-12 lg:gap-10">
          <div className="space-y-4 md:col-span-2 lg:col-span-4 lg:pr-6">
            <Logo size="md" variant="light" />
            <p className="font-heading text-h4 leading-snug text-white">
              «{tagline}»
            </p>
            <p className="text-small leading-relaxed text-ink-subtle">
              {tr(siteInfo?.description, t('brand.about'))}
            </p>
            {(legalName && legalName !== brandName) || taxId ? (
              <p className="text-caption text-ink-subtle">
                {[legalName !== brandName ? legalName : '', taxId ? `${t('admin.cms.field.taxId')}: ${taxId}` : '']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}

            {/* Newsletter signup */}
            <div className="space-y-3 border-t border-obsidian-800 pt-5">
              <p className="text-caption font-semibold uppercase tracking-wider text-emerald-300">
                {t('trust.newsletterTitle')}
              </p>
              <p className="text-caption text-ink-subtle">
                {t('trust.newsletterDesc')}
              </p>
              <form
                onSubmit={handleSubmit(onSubscribe)}
                className="flex flex-col gap-2 sm:flex-row"
                noValidate
              >
                <Input
                  type="email"
                  autoComplete="email"
                  placeholder={t('trust.newsletterPlaceholder')}
                  aria-label={t('trust.newsletterPlaceholder')}
                  aria-invalid={Boolean(errors.email)}
                  {...register('email')}
                  className="h-11 rounded-control border-obsidian-700 bg-obsidian-800 text-white placeholder:text-ink-subtle hover:border-obsidian-700 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/30"
                />
                <Button
                  type="submit"
                  size="sm"
                  loading={isSubmitting}
                  className="h-11 min-h-11 shrink-0 px-5"
                >
                  {t('trust.newsletterBtn')}
                </Button>
              </form>
              {errors.email?.message && (
                <p className="text-caption text-lumex-error-on-dark">
                  {t(errors.email.message)}
                </p>
              )}
              {subscribed && !errors.email && (
                <p className="text-caption text-emerald-300">
                  {t('trust.newsletterSuccess')}
                </p>
              )}
            </div>
          </div>

          <div className="border-t border-obsidian-800 pt-4 md:border-t-0 md:pt-0 lg:col-span-2 lg:col-start-6">
            <button
              type="button"
              onClick={() => setOpenSection(openSection === 'catalog' ? null : 'catalog')}
              aria-expanded={openSection === 'catalog'}
              className="flex min-h-11 w-full items-center justify-between text-left md:hidden"
            >
              <span className="text-caption font-semibold uppercase tracking-wider text-emerald-300">
                {t('footer.catalogGroup')}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'size-4 text-ink-subtle transition-transform',
                  openSection === 'catalog' && 'rotate-180',
                )}
              />
            </button>
            <p className="hidden text-caption font-semibold uppercase tracking-wider text-emerald-300 md:mb-4 md:block">
              {t('footer.catalogGroup')}
            </p>
            <ul
              className={cn(
                'mt-2 space-y-1 text-small md:mt-0 md:block md:space-y-3',
                openSection === 'catalog' ? 'block' : 'hidden',
              )}
            >
              <li>
                <Link to="/" className={linkClass}>
                  {t('nav.home')}
                </Link>
              </li>
              <li>
                <Link to="/catalog" className={linkClass}>
                  {t('nav.catalog')}
                </Link>
              </li>
              <li>
                <Link to="/catalog?discounted=true" className={linkClass}>
                  {t('home.featured.tabDiscounts')}
                </Link>
              </li>
              <li>
                <Link
                  to="/brands"
                  className="inline-flex min-h-11 items-center font-semibold text-white transition-colors hover:text-emerald-500 md:min-h-0"
                >
                  {t('nav.brands')}
                </Link>
              </li>
              <li>
                <Link to="/wishlist" className={linkClass}>
                  {t('wishlist.title')}
                </Link>
              </li>
              <li>
                <Link to="/compare" className={linkClass}>
                  {t('compare.title')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="border-t border-obsidian-800 pt-4 md:border-t-0 md:pt-0 lg:col-span-2">
            <button
              type="button"
              onClick={() => setOpenSection(openSection === 'info' ? null : 'info')}
              aria-expanded={openSection === 'info'}
              className="flex min-h-11 w-full items-center justify-between text-left md:hidden"
            >
              <span className="text-caption font-semibold uppercase tracking-wider text-emerald-300">
                {t('footer.infoGroup')}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'size-4 text-ink-subtle transition-transform',
                  openSection === 'info' && 'rotate-180',
                )}
              />
            </button>
            <p className="hidden text-caption font-semibold uppercase tracking-wider text-emerald-300 md:mb-4 md:block">
              {t('footer.infoGroup')}
            </p>
            <ul
              className={cn(
                'mt-2 space-y-1 text-small md:mt-0 md:block md:space-y-3',
                openSection === 'info' ? 'block' : 'hidden',
              )}
            >
              <li>
                <Link
                  to="/track-order"
                  className="inline-flex min-h-11 items-center font-semibold text-white transition-colors hover:text-emerald-500 md:min-h-0"
                >
                  {t('nav.trackOrder')}
                </Link>
              </li>
              <li>
                <Link to="/faq" className={linkClass}>
                  {t('trust.faqTitle')}
                </Link>
              </li>
              <li>
                <Link to="/account" className={linkClass}>
                  {t('nav.account')}
                </Link>
              </li>
              <li>
                <Link to="/legal/delivery" className={linkClass}>
                  {t('pages.deliveryTitle')}
                </Link>
              </li>
              <li>
                <Link to="/legal/returns" className={linkClass}>
                  {t('pages.returnsTitle')}
                </Link>
              </li>
              <li>
                <Link to="/legal/privacy" className={linkClass}>
                  {t('pages.privacyTitle')}
                </Link>
              </li>
              <li>
                <Link to="/legal/terms" className={linkClass}>
                  {t('pages.termsTitle')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="border-t border-obsidian-800 pt-4 md:border-t-0 md:pt-0 lg:col-span-3">
            <button
              type="button"
              onClick={() => setOpenSection(openSection === 'contact' ? null : 'contact')}
              aria-expanded={openSection === 'contact'}
              className="flex min-h-11 w-full items-center justify-between text-left md:hidden"
            >
              <span className="text-caption font-semibold uppercase tracking-wider text-emerald-300">
                {t('footer.contactGroup')}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'size-4 text-ink-subtle transition-transform',
                  openSection === 'contact' && 'rotate-180',
                )}
              />
            </button>
            <p className="hidden text-caption font-semibold uppercase tracking-wider text-emerald-300 md:mb-4 md:block">
              {t('footer.contactGroup')}
            </p>
            <ul
              className={cn(
                'mt-2 space-y-2 text-small text-ink-subtle md:mt-0 md:block md:space-y-3',
                openSection === 'contact' ? 'block' : 'hidden',
              )}
            >
              <li>
                <Link
                  to="/contact"
                  className="inline-flex min-h-11 items-center gap-2 font-semibold text-white transition-colors hover:text-emerald-500 md:min-h-0"
                >
                  <span>{t('nav.contact')}</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </li>
              <li>{address}</li>
              <li>
                <a
                  href={telHref}
                  className="inline-flex min-h-11 items-center font-semibold text-white tabular-nums transition-colors hover:text-emerald-500 md:min-h-0"
                >
                  {phone}
                </a>
              </li>
              <li>
                <a href={`mailto:${email}`} className={cn(linkClass, 'break-all')}>
                  {email}
                </a>
              </li>
              <li>{hours}</li>
              <li>
                <Link to="/contact" className={linkClass}>
                  {t('trust.callbackTitle')}
                </Link>
              </li>
              <li className="pt-1">
                <MessengerLinks
                  context={{ type: 'generic' }}
                  variant="footer"
                  showCallUs={false}
                />
              </li>
            </ul>
          </div>
        </div>

        {cmsColumns.length > 0 && (
          <div className="mt-10 grid grid-cols-1 gap-8 border-t border-obsidian-800 pt-8 sm:grid-cols-2 lg:grid-cols-4">
            {cmsColumns.map((column) => (
              <div key={column.id}>
                <p className="mb-4 text-caption font-semibold uppercase tracking-wider text-emerald-300">
                  {tr(column.title)}
                </p>
                <ul className="space-y-2 text-small">
                  {column.links.map((link) => {
                    const cleanUrl = safeUrl(link.url);
                    const useAnchor =
                      isExternalUrl(cleanUrl) ||
                      cleanUrl.startsWith('mailto:') ||
                      cleanUrl.startsWith('tel:');
                    return (
                      <li key={link.id}>
                        {useAnchor ? (
                          <a
                            href={cleanUrl}
                            target={isExternalUrl(cleanUrl) ? '_blank' : undefined}
                            rel={isExternalUrl(cleanUrl) ? 'noopener noreferrer' : undefined}
                            className={linkClass}
                          >
                            {tr(link.label)}
                          </a>
                        ) : (
                          <Link to={cleanUrl} className={linkClass}>
                            {tr(link.label)}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}

        <div className="mt-10 flex flex-col gap-4 border-t border-obsidian-800 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-caption text-ink-subtle">
            {copyrightText}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/track-order"
              className="text-caption font-semibold text-white transition-colors hover:text-emerald-400"
            >
              {t('nav.trackOrder')}
            </Link>
            <LanguageSwitch tone="dark" />
          </div>
        </div>
      </div>
    </footer>
  );
}
