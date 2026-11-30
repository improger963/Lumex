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

  const linkClass = 'relative inline-block text-lumex-stone hover:text-lumex-graphite transition-colors after:absolute after:bottom-0 after:left-0 after:h-px after:w-0 after:bg-lumex-amber after:transition-all after:duration-200 hover:after:w-full';

  return (
    <footer className="no-print relative overflow-hidden border-t border-lumex-mist bg-lumex-sand text-lumex-graphite">
      <GrainOverlay opacity={0.025} />
      <div className="relative z-20 mx-auto max-w-[1280px] px-4 py-16 sm:px-6">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Logo size="md" />
              <Spark size={14} />
            </div>
            <p className="text-caption font-medium text-lumex-stone">
              «{tagline}»
            </p>
            <p className="text-small leading-relaxed text-lumex-stone">
              {t('brand.about')}
            </p>
          </div>

          <div className="space-y-4">
            <p className="text-eyebrow uppercase tracking-widest text-lumex-graphite">
              {t('footer.catalogGroup')}
            </p>
            <ul className="space-y-2.5 text-small text-lumex-stone">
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

          <div className="space-y-4">
            <p className="text-eyebrow uppercase tracking-widest text-lumex-graphite">
              {t('footer.infoGroup')}
            </p>
            <ul className="space-y-2.5 text-small text-lumex-stone">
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

          <div className="space-y-4">
            <p className="text-eyebrow uppercase tracking-widest text-lumex-graphite">
              {t('footer.contactGroup')}
            </p>
            <ul className="space-y-2.5 text-small text-lumex-stone">
              <li>{address}</li>
              <li className="font-mono tabular-nums font-medium text-lumex-graphite">
                {phone}
              </li>
              <li>{email}</li>
              <li>{hours}</li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-lumex-mist/80 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-caption text-lumex-stone">
            {t('footer.copyright', { year })}
          </p>
          <div
            className="flex flex-wrap items-center gap-2"
            aria-label={t('footer.paymentsLabel')}
          >
            {paymentLabels.map((method) => (
              <span
                key={method}
                className="rounded-md border border-lumex-mist bg-white/80 px-3 py-1 font-mono text-caption text-lumex-graphite shadow-soft"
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
