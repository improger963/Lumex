import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Logo } from '../layout/Logo';

type PageLoaderProps = {
  fullScreen?: boolean;
  title?: string;
  subtitle?: string;
};

export function PageLoader({
  fullScreen = false,
  title,
  subtitle,
}: PageLoaderProps) {
  const { t } = useTranslation();

  return (
    <div
      className={
        fullScreen
          ? 'fixed inset-0 z-50 flex flex-col items-center justify-center bg-lumex-white px-4 text-center'
          : 'flex min-h-[280px] w-full flex-col items-center justify-center px-4 py-12 text-center'
      }
      role="status"
      aria-live="polite"
    >
      {fullScreen ? (
        <div className="mb-5 flex flex-col items-center gap-2">
          <Logo size="lg" />
          <p className="text-caption text-lumex-stone">{t('brand.tagline')}</p>
        </div>
      ) : (
        <div className="mb-4 flex size-12 items-center justify-center rounded-md border border-lumex-mist bg-white shadow-soft">
          <Loader2 className="size-5 animate-spin text-lumex-mint-deep" />
        </div>
      )}

      <p className="font-heading text-base font-semibold text-lumex-graphite">
        {title ?? t('common.loading')}
      </p>
      {subtitle && (
        <p className="mt-1 max-w-md text-small text-lumex-stone">{subtitle}</p>
      )}

      {fullScreen && (
        <div className="mt-6 h-1 w-48 overflow-hidden rounded-pill bg-lumex-sand">
          <div className="lumex-shimmer h-full w-full rounded-pill bg-lumex-mint/60" />
        </div>
      )}
    </div>
  );
}
