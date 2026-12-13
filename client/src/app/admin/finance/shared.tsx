import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { StatusPill } from '../../../components/admin/StatusPill';
import type { StatusPillTone } from '../../../components/admin/StatusPill';
import { SelectionIndicator } from '../../../components/common/MotionPrimitives';
import { cn, getLocalized } from '../../../lib/utils';
import type {
  FinanceDimensionRow,
  FinanceOrderStatus,
  Locale,
} from '../../../services/types';

export const PROFIT_TONES: Record<FinanceOrderStatus, StatusPillTone> = {
  loss: 'danger',
  low: 'warning',
  healthy: 'success',
};

export function ProfitPill({ status }: { status: FinanceOrderStatus }) {
  const { t } = useTranslation();
  return (
    <StatusPill tone={PROFIT_TONES[status]} dot>
      {t(`finance.status.${status}`)}
    </StatusPill>
  );
}

export function SectionCard({
  title,
  hint,
  actions,
  children,
  className,
  contentClassName,
  id,
}: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  id?: string;
}) {
  return (
    <Card id={id} className={cn('min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]', className)}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-4">
        <div className="min-w-0 space-y-1">
          <CardTitle className="break-words">{title}</CardTitle>
          {hint && <p className="text-caption text-ink-muted">{hint}</p>}
        </div>
        {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </CardHeader>
      <CardContent className={cn('min-w-0 p-4 pt-2 sm:p-6 sm:pt-2', contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const indicatorId = useId();
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex max-w-full flex-wrap gap-1 rounded-control border border-border-subtle bg-surface p-1 shadow-1',
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={selected}
            className={cn(
              'relative min-h-11 max-w-full rounded-control px-3 py-2 text-small font-semibold transition-colors duration-(--motion-button) active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none',
              selected
                ? 'text-graphite-900'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {selected && (
              <SelectionIndicator
                layoutId={`segmented-${indicatorId}`}
                className="absolute inset-0 rounded-control bg-lime-400 shadow-1"
              />
            )}
            <span className="relative z-10">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function FormField({
  id,
  label,
  hint,
  children,
  className,
}: {
  id?: string;
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <Label htmlFor={id} className="text-caption text-ink-muted">
        {label}
      </Label>
      {children}
      {hint && <p id={id ? `${id}-hint` : undefined} className="text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

export function NumberField({
  id,
  label,
  value,
  onChange,
  min = 0,
  max,
  step,
  hint,
  suffix,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  suffix?: string;
  disabled?: boolean;
}) {
  return (
    <FormField id={id} label={label} hint={hint}>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          aria-describedby={hint ? `${id}-hint` : undefined}
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value : 0}
          disabled={disabled}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(Number.isFinite(next) ? next : 0);
          }}
          className="text-right tabular-nums"
        />
        {suffix && (
          <span className="shrink-0 text-caption font-semibold text-ink-muted">{suffix}</span>
        )}
      </div>
    </FormField>
  );
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  const rounded = Math.round(value * 10) / 10;
  return `${rounded}%`;
}

export function DeltaTag({
  value,
  label,
}: {
  value: number | null;
  label?: string;
}) {
  if (value === null || !Number.isFinite(value)) {
    return (
      <span className="inline-flex items-center gap-1 text-caption text-ink-muted">
        <Minus className="size-3" aria-hidden="true" />
        {label}
      </span>
    );
  }
  const rounded = Math.round(value * 10) / 10;
  const positive = rounded > 0;
  const negative = rounded < 0;
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-caption font-semibold tabular-nums',
        positive && 'text-lime-700',
        negative && 'text-lumex-error-text',
        !positive && !negative && 'text-ink-muted',
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {positive ? '+' : ''}
      {rounded}%
      {label && <span className="font-normal text-ink-muted">{label}</span>}
    </span>
  );
}

export function percentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function dimensionLabel(row: FinanceDimensionRow, lang: Locale): string {
  return getLocalized({ hy: row.labelHy || '—', ru: row.labelRu || row.labelHy || '—' }, lang);
}

export function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-small text-ink-muted">{children}</p>;
}
