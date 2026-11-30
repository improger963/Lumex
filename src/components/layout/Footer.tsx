import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Logo } from './Logo';

const PAYMENT_PLACEHOLDERS = ['Arca', 'Idram', 'Visa', 'Mastercard'] as const;

export function Footer() {
  const { t } = useTranslation();
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-lumex-mist bg-lumex-sand text-lumex-graphite">
      <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-3">
            <Logo size="md" />
            <p className="text-caption font-medium text-lumex-stone">
              «{t('brand.tagline')}»
            </p>
            <p className="text-small leading-relaxed text-lumex-stone">
              {t('brand.about')}
            </p>
          </div>

          <div className="space-y-3">
            <p className="font-heading text-small font-semibold text-lumex-graphite">
              {t('footer.catalogGroup')}
            </p>
            <ul className="space-y-2 text-small text-lumex-stone">
              <li>
                <Link to="/catalog" className="hover:text-lumex-graphite transition-colors">
                  {t('nav.catalog')}
                </Link>
              </li>
              <li>
                <Link to="/brands" className="hover:text-lumex-graphite transition-colors">
                  {t('nav.brands')}
                </Link>
              </li>
              <li>
                <Link to="/track-order" className="hover:text-lumex-graphite transition-colors">
                  {t('nav.trackOrder')}
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-lumex-graphite transition-colors">
                  {t('nav.contact')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <p className="font-heading text-small font-semibold text-lumex-graphite">
              {t('footer.infoGroup')}
            </p>
            <ul className="space-y-2 text-small text-lumex-stone">
              <li>
                <Link to="/legal/delivery" className="hover:text-lumex-graphite transition-colors">
                  {t('pages.deliveryTitle')}
                </Link>
              </li>
              <li>
                <Link to="/legal/returns" className="hover:text-lumex-graphite transition-colors">
                  {t('pages.returnsTitle')}
                </Link>
              </li>
              <li>
                <Link to="/legal/privacy" className="hover:text-lumex-graphite transition-colors">
                  {t('pages.privacyTitle')}
                </Link>
              </li>
              <li>
                <Link to="/legal/terms" className="hover:text-lumex-graphite transition-colors">
                  {t('pages.termsTitle')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <p className="font-heading text-small font-semibold text-lumex-graphite">
              {t('footer.contactGroup')}
            </p>
            <ul className="space-y-2 text-small text-lumex-stone">
              <li>{t('footer.address')}</li>
              <li className="font-mono tabular-nums text-lumex-graphite">
                {t('footer.phone')}
              </li>
              <li>{t('footer.email')}</li>
              <li>{t('footer.hours')}</li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-4 border-t border-lumex-mist pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-caption text-lumex-stone">
            {t('footer.copyright', { year })}
          </p>
          <div
            className="flex flex-wrap items-center gap-2"
            aria-label={t('footer.paymentsLabel')}
          >
            {PAYMENT_PLACEHOLDERS.map((method) => (
              <span
                key={method}
                className="rounded-sm border border-lumex-mist bg-white px-2.5 py-1 font-mono text-caption text-lumex-stone"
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
