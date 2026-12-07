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
  placeholderHy?: string;
  placeholderRu?: string;
  disabled?: boolean;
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
  placeholderHy,
  placeholderRu,
  disabled = false,
}: BilingualInputProps) {
  const hyId = `${idPrefix}-hy`;
  const ruId = `${idPrefix}-ru`;

  return (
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
            aria-describedby={errorHy ? `${hyId}-error` : undefined}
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
            aria-describedby={errorHy ? `${hyId}-error` : undefined}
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
          {required && <span className="ml-1 text-lumex-error-text">*</span>}
        </Label>
        {multiline ? (
          <Textarea
            id={ruId}
            lang="ru"
            aria-required={required}
            rows={rows}
            disabled={disabled}
            placeholder={placeholderRu}
            aria-invalid={Boolean(errorRu)}
            aria-describedby={errorRu ? `${ruId}-error` : undefined}
            {...registerRu}
          />
        ) : (
          <Input
            id={ruId}
            lang="ru"
            aria-required={required}
            disabled={disabled}
            placeholder={placeholderRu}
            aria-invalid={Boolean(errorRu)}
            aria-describedby={errorRu ? `${ruId}-error` : undefined}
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
  );
}
