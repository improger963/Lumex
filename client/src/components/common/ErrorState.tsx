import { AlertTriangle, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';
import { apiErrorReference, isTransportFailure } from '../../services/http/client';

type ErrorStateProps = {
  title?: string;
  description?: string;
  onRetry?: () => void;
  /**
   * The error the state was rendered for. When it is present the state names the
   * fault instead of leaving the operator to guess: `INTERNAL_ERROR · 35fc86f4`
   * is the code and the `x-request-id` that identifies the server log line
   * (BUG-016 — a 500 must not be presented as a missing connection).
   */
  error?: unknown;
};

export function ErrorState({ title, description, onRetry, error }: ErrorStateProps) {
  const { t } = useTranslation();
  const reference = apiErrorReference(error);
  const offline = isTransportFailure(error)
    && typeof navigator !== 'undefined'
    && navigator.onLine === false;
  const Icon = offline ? WifiOff : AlertTriangle;

  return (
    <div
      className="flex flex-col items-center justify-center rounded-card border border-status-danger/25 bg-surface px-6 py-12 text-center shadow-1 animate-in fade-in-0 duration-(--motion-hover) motion-reduce:animate-none"
      role="alert"
    >
      <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-status-danger/10 text-status-danger">
        <Icon className="size-5" />
      </div>
      <h2 className="font-heading text-h4 font-bold text-ink">
        {title ?? t('common.errorTitle')}
      </h2>
      <p className="mt-2 max-w-sm text-small text-ink-muted">
        {description ?? t('common.errorDescription')}
      </p>
      {reference && (
        <p className="mt-2 font-mono text-caption text-ink-muted" data-testid="error-reference">
          {reference}
        </p>
      )}
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}
