import type { UseFormRegisterReturn } from 'react-hook-form';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';

type BilingualInputProps = {
  idPrefix: string;
  labelHy: string;
  labelRu: string;
  registerHy: UseFormRegisterReturn;
  registerRu: UseFormRegisterReturn;
  errorHy?: string;
  errorRu?: string;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  requiredRu?: boolean;
  placeholderHy?: string;
  placeholderRu?: string;
  disabled?: boolean;
  hint?: string;
};

export function BilingualInput({
  idPrefix,
  labelHy,
  labelRu,
  registerHy,
  registerRu,
  errorHy,
  errorRu,
  multiline = false,
  rows = 4,
  required = false,
  requiredRu = required,
  placeholderHy,
  placeholderRu,
  disabled = false,
  hint,
}: BilingualInputProps) {
  const hyId = `${idPrefix}-hy`;
  const ruId = `${idPrefix}-ru`;
  const hintId = `${idPrefix}-hint`;
  const describedBy = (fieldId: string, error?: string) =>
    [error ? `${fieldId}-error` : null, hint ? hintId : null]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div className="min-w-0 space-y-2">
      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={hyId}>
            {labelHy}
            {required && <span className="ml-1 text-lumex-error-text">*</span>}
          </Label>
          {multiline ? (
            <Textarea
              id={hyId}
              lang="hy"
              aria-required={required}
              rows={rows}
              disabled={disabled}
              placeholder={placeholderHy}
              aria-invalid={Boolean(errorHy)}
              aria-describedby={describedBy(hyId, errorHy)}
              {...registerHy}
            />
          ) : (
            <Input
              id={hyId}
              lang="hy"
              aria-required={required}
              disabled={disabled}
              placeholder={placeholderHy}
              aria-invalid={Boolean(errorHy)}
              aria-describedby={describedBy(hyId, errorHy)}
              {...registerHy}
            />
          )}
          {errorHy && (
            <p id={`${hyId}-error`} className="text-caption text-lumex-error-text">
              {errorHy}
            </p>
          )}
        </div>

        <div className="min-w-0 space-y-2">
          <Label htmlFor={ruId}>
            {labelRu}
            {requiredRu && <span className="ml-1 text-lumex-error-text">*</span>}
          </Label>
          {multiline ? (
            <Textarea
              id={ruId}
              lang="ru"
              aria-required={requiredRu}
              rows={rows}
              disabled={disabled}
              placeholder={placeholderRu}
              aria-invalid={Boolean(errorRu)}
              aria-describedby={describedBy(ruId, errorRu)}
              {...registerRu}
            />
          ) : (
            <Input
              id={ruId}
              lang="ru"
              aria-required={requiredRu}
              disabled={disabled}
              placeholder={placeholderRu}
              aria-invalid={Boolean(errorRu)}
              aria-describedby={describedBy(ruId, errorRu)}
              {...registerRu}
            />
          )}
          {errorRu && (
            <p id={`${ruId}-error`} className="text-caption text-lumex-error-text">
              {errorRu}
            </p>
          )}
        </div>
      </div>
      {hint && (
        <p id={hintId} className="text-caption text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
