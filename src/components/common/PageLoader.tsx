import { useTranslation } from 'react-i18next';
import { Logo } from '../layout/Logo';
import { SparkSpinner } from './SparkSpinner';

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
          ? 'fixed inset-0 z-(--lumex-z-dropdown) flex flex-col items-center justify-center bg-bg-page px-4 text-center'
          : 'flex min-h-[calc(100dvh-4rem)] w-full flex-col items-center justify-center px-4 py-12 text-center'
      }
      role="status"
      aria-live="polite"
    >
      {fullScreen ? (
        <div className="mb-5 flex flex-col items-center gap-2">
          <Logo size="lg" />
          <p className="text-caption text-ink-muted">{t('brand.tagline')}</p>
        </div>
      ) : (
        <div className="mb-4 flex size-12 items-center justify-center rounded-card border border-border-subtle bg-surface shadow-1">
          <SparkSpinner size={20} />
        </div>
      )}

      <p className="font-heading text-body font-semibold text-ink">
        {title ?? t('common.loading')}
      </p>
      {subtitle && (
        <p className="mt-1 max-w-md text-small text-ink-muted">{subtitle}</p>
      )}

      {fullScreen && (
        <div className="mt-6 h-1.5 w-48 overflow-hidden rounded-full bg-surface-muted">
          <div className="lumex-shimmer h-full w-full rounded-full bg-emerald-600/60 motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}
