import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { newsletterSchema, type NewsletterFormValues } from '../../lib/validation';
import { formatPhone, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { GrainOverlay } from '../common/GrainOverlay';
import { Spark } from '../common/Spark';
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
  const email = settings?.contactEmail || t('footer.email');
  const hours = settings ? getLocalized(settings.workingHours, lang) : t('footer.hours');
  const paymentLabels = [t('footer.paymentCashShort'), t('footer.paymentTransferShort')];

  const linkClass =
    'relative inline-block text-ink-subtle hover:text-alabaster-50 transition-colors after:absolute after:bottom-0 after:left-0 after:h-px after:w-0 after:bg-emerald-500 after:transition-all after:duration-200 hover:after:w-full';

  return (
    <footer className="no-print relative overflow-hidden border-t border-obsidian-800 bg-obsidian-950 text-alabaster-50">
      <GrainOverlay opacity={0.04} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent-brass/65 to-transparent"
      />
      <div className="relative z-20 mx-auto max-w-[1360px] px-4 py-16 sm:px-6 lg:py-20">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4 lg:pr-6">
            <div className="flex items-center gap-2.5">
              <Logo size="md" variant="light" />
              <Spark size={12} />
            </div>
            <p className="font-serif text-xl italic leading-snug text-alabaster-100">
              «{tagline}»
            </p>
            <p className="text-small leading-relaxed text-ink-subtle">
              {t('brand.about')}
            </p>

            {/* Newsletter signup */}
            <div className="space-y-2 border-t border-obsidian-800 pt-4">
              <p className="text-overline uppercase text-accent-brass">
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
                  className="h-10 border-obsidian-700 bg-obsidian-900 text-small text-alabaster-50 placeholder:text-ink-subtle focus-visible:ring-emerald-500"
                />
                <Button
                  type="submit"
                  size="sm"
                  loading={isSubmitting}
                  className="h-10 shrink-0 bg-emerald-600 text-alabaster-50 hover:bg-emerald-500"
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
            <p className="text-overline uppercase text-accent-brass">
              {t('footer.catalogGroup')}
            </p>
            <ul className="space-y-2.5 text-small">
              <li>
                <Link to="/catalog" className={linkClass}>
                  {t('nav.catalog')}
                </Link>
              </li>
              <li>
                <Link to="/brands" className={linkClass}>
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
              <li>
                <Link to="/track-order" className={linkClass}>
                  {t('nav.trackOrder')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-4 lg:col-span-2">
            <p className="text-overline uppercase text-accent-brass">
              {t('footer.infoGroup')}
            </p>
            <ul className="space-y-2.5 text-small">
              <li>
                <Link to="/faq" className={linkClass}>
                  {t('trust.faqTitle')}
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
            <p className="text-overline uppercase text-accent-brass">
              {t('footer.contactGroup')}
            </p>
            <ul className="space-y-2.5 text-small text-ink-subtle">
              <li>{address}</li>
              <li className="font-mono font-medium text-alabaster-50 tabular-nums">
                {phone}
              </li>
              <li>{email}</li>
              <li>{hours}</li>
              <li>
                <Link to="/contact" className={linkClass}>
                  {t('trust.callbackTitle')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-obsidian-800 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-caption text-ink-subtle">
            {t('footer.copyright', { year })}
          </p>
          <div
            className="flex flex-wrap items-center gap-3 font-mono text-caption text-ink-subtle"
            aria-label={t('footer.paymentsLabel')}
          >
            {paymentLabels.map((method, idx) => (
              <span key={method} className="inline-flex items-center gap-3">
                {idx > 0 && (
                  <span aria-hidden="true" className="text-obsidian-700">
                    ·
                  </span>
                )}
                <span className="text-alabaster-200">{method}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
