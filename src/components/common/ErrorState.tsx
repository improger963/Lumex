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
      className="flex flex-col items-center justify-center rounded-md border border-status-danger/30 bg-alabaster-50 px-6 py-12 text-center shadow-1"
      role="alert"
    >
      <div className="mb-3 flex size-10 items-center justify-center rounded-xs bg-status-danger/10 text-status-danger">
        <AlertTriangle className="size-5" />
      </div>
      <h2 className="font-serif text-h4 font-medium text-ink">
        {title ?? t('common.errorTitle')}
      </h2>
      <p className="mt-1.5 max-w-sm text-small text-ink-muted">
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
