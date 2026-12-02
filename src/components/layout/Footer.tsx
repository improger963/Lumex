import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { formatPhone, getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { GrainOverlay } from '../common/GrainOverlay';
import { Spark } from '../common/Spark';
import { Logo } from './Logo';

export function Footer() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();
  const year = new Date().getFullYear();

  const tagline = settings ? getLocalized(settings.tagline, lang) : t('brand.tagline');
  const address = settings ? getLocalized(settings.address, lang) : t('footer.address');
  const phone = formatPhone(settings?.contactPhone || t('footer.phone'));
  const email = settings?.contactEmail || t('footer.email');
  const hours = settings ? getLocalized(settings.workingHours, lang) : t('footer.hours');
  const paymentLabels = [t('footer.paymentCashShort'), t('footer.paymentTransferShort')];

  const linkClass =
    'relative inline-block text-lumex-silver hover:text-white transition-colors after:absolute after:bottom-0 after:left-0 after:h-px after:w-0 after:bg-lumex-mint after:transition-all after:duration-200 hover:after:w-full';

  return (
    <footer className="no-print relative overflow-hidden border-t border-white/10 bg-lumex-dark-grad text-white">
      <GrainOverlay opacity={0.04} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-lumex-brass/50 to-transparent"
      />
      <div className="relative z-20 mx-auto max-w-[1280px] px-4 py-16 sm:px-6 lg:py-20">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4 lg:pr-8">
            <div className="flex items-center gap-2.5">
              <Logo size="md" variant="light" />
              <Spark size={12} />
            </div>
            <p className="font-serif text-xl italic text-white/90 leading-snug">
              «{tagline}»
            </p>
            <p className="text-small leading-relaxed text-lumex-silver">
              {t('brand.about')}
            </p>
          </div>

          <div className="space-y-4 lg:col-span-2 lg:col-start-6">
            <p className="text-eyebrow uppercase text-lumex-mint">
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
                <Link to="/track-order" className={linkClass}>
                  {t('nav.trackOrder')}
                </Link>
              </li>
              <li>
                <Link to="/contact" className={linkClass}>
                  {t('nav.contact')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-4 lg:col-span-2">
            <p className="text-eyebrow uppercase text-lumex-mint">
              {t('footer.infoGroup')}
            </p>
            <ul className="space-y-2.5 text-small">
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
            <p className="text-eyebrow uppercase text-lumex-mint">
              {t('footer.contactGroup')}
            </p>
            <ul className="space-y-2.5 text-small text-lumex-silver">
              <li>{address}</li>
              <li className="font-mono tabular-nums font-medium text-white">
                {phone}
              </li>
              <li>{email}</li>
              <li>{hours}</li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-white/10 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-caption text-lumex-silver">
            {t('footer.copyright', { year })}
          </p>
          <div
            className="flex flex-wrap items-center gap-3 font-mono text-caption text-lumex-silver"
            aria-label={t('footer.paymentsLabel')}
          >
            {paymentLabels.map((method, idx) => (
              <span key={method} className="inline-flex items-center gap-3">
                {idx > 0 && <span aria-hidden="true" className="text-white/25">·</span>}
                <span className="text-white/85">{method}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
