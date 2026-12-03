import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { newsletterSchema, type NewsletterFormValues } from '../../lib/validation';
import { formatPhone, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Logo } from './Logo';

export function Footer() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();
  const [subscribed, setSubscribed] = useState(false);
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
  const paymentLabels = [t('footer.paymentCashShort'), t('footer.paymentTransferShort')];

  const linkClass =
    'inline-block text-ink-subtle transition-colors hover:text-white';

  return (
    <footer className="no-print relative mt-8 overflow-hidden rounded-t-hero bg-obsidian-900 text-white">
      <div className="mx-auto max-w-[1320px] px-4 py-14 sm:px-6 lg:py-16">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4 lg:pr-6">
            <Logo size="md" variant="light" />
            <p className="font-heading text-lg font-bold leading-snug text-white">
              «{tagline}»
            </p>
            <p className="text-small leading-relaxed text-ink-subtle">
              {t('brand.about')}
            </p>

            {/* Newsletter signup */}
            <div className="space-y-2.5 border-t border-obsidian-800 pt-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-500">
                {t('trust.newsletterTitle')}
              </p>
              <p className="text-caption text-ink-subtle">
                {t('trust.newsletterDesc')}
              </p>
              <form
                onSubmit={handleSubmit(onSubscribe)}
                className="flex gap-2"
                noValidate
              >
                <Input
                  type="email"
                  placeholder={t('trust.newsletterPlaceholder')}
                  aria-label={t('trust.newsletterPlaceholder')}
                  aria-invalid={Boolean(errors.email)}
                  {...register('email')}
                  className="h-11 rounded-control border-obsidian-700 bg-obsidian-800 text-small text-white placeholder:text-ink-subtle hover:border-obsidian-700 focus-visible:border-emerald-500 focus-visible:ring-emerald-500/30"
                />
                <Button
                  type="submit"
                  size="sm"
                  loading={isSubmitting}
                  className="h-11 shrink-0 px-5"
                >
                  {t('trust.newsletterBtn')}
                </Button>
              </form>
              {errors.email?.message && (
                <p className="text-caption text-status-danger">
                  {t(errors.email.message)}
                </p>
              )}
              {subscribed && !errors.email && (
                <p className="text-caption text-emerald-500">
                  {t('trust.newsletterSuccess')}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-4 lg:col-span-2 lg:col-start-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-500">
              {t('footer.catalogGroup')}
            </p>
            <ul className="space-y-2.5 text-small">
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
                  className="inline-block font-semibold text-white transition-colors hover:text-emerald-500"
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

          <div className="space-y-4 lg:col-span-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-500">
              {t('footer.infoGroup')}
            </p>
            <ul className="space-y-2.5 text-small">
              <li>
                <Link
                  to="/track-order"
                  className="inline-block font-semibold text-white transition-colors hover:text-emerald-500"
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

          <div className="space-y-4 lg:col-span-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-500">
              {t('footer.contactGroup')}
            </p>
            <ul className="space-y-2.5 text-small text-ink-subtle">
              <li>
                <Link
                  to="/contact"
                  className="inline-flex items-center gap-1.5 font-semibold text-white transition-colors hover:text-emerald-500"
                >
                  <span>{t('nav.contact')}</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </li>
              <li>{address}</li>
              <li>
                <a
                  href={telHref}
                  className="inline-block font-semibold text-white tabular-nums transition-colors hover:text-emerald-500"
                >
                  {phone}
                </a>
              </li>
              <li>
                <a href={`mailto:${email}`} className={linkClass}>
                  {email}
                </a>
              </li>
              <li>{hours}</li>
              <li>
                <Link to="/contact" className={linkClass}>
                  {t('trust.callbackTitle')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-obsidian-800 pt-7 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-caption text-ink-subtle">
            {t('footer.copyright', { year })}
          </p>
          <div
            className="flex flex-wrap items-center gap-2 text-caption"
            aria-label={t('footer.paymentsLabel')}
          >
            {paymentLabels.map((method) => (
              <span
                key={method}
                className="rounded-full border border-obsidian-700 bg-obsidian-800 px-3 py-1 font-medium text-white"
              >
                {method}
              </span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
