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
      className="flex flex-col items-center justify-center rounded-lg border border-lumex-error/30 bg-white px-6 py-12 text-center shadow-soft"
      role="alert"
    >
      <div className="mb-3 flex size-10 items-center justify-center rounded-md bg-lumex-error/10 text-lumex-error">
        <AlertTriangle className="size-5" />
      </div>
      <h3 className="font-heading text-base font-semibold text-lumex-graphite">
        {title ?? t('common.errorTitle')}
      </h3>
      <p className="mt-1 max-w-sm text-small text-lumex-stone">
        {description ?? t('common.errorDescription')}
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}
