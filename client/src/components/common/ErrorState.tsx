import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';

type ErrorStateProps = {
  title?: string;
  description?: string;
  onRetry?: () => void;
};

export function ErrorState({ title, description, onRetry }: ErrorStateProps) {
  const { t } = useTranslation();

  return (
    <div
      className="flex flex-col items-center justify-center rounded-card border border-status-danger/25 bg-surface px-6 py-12 text-center shadow-1 animate-in fade-in-0 duration-(--motion-hover) motion-reduce:animate-none"
      role="alert"
    >
      <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-status-danger/10 text-status-danger">
        <AlertTriangle className="size-5" />
      </div>
      <h2 className="font-heading text-h4 font-bold text-ink">
        {title ?? t('common.errorTitle')}
      </h2>
      <p className="mt-2 max-w-sm text-small text-ink-muted">
        {description ?? t('common.errorDescription')}
      </p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}
