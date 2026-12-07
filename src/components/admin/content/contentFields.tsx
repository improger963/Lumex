import type { ReactNode } from 'react';
import type { InputHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import type { LocalizedString } from '../../../services/types';

/**
 * Controlled field primitives for the CMS editors. They mirror the visual
 * language of the product/admin forms (FieldWrapper, Input, Textarea, tokens)
 * but are value/onChange based because the content editors manage a typed
 * draft object rather than a react-hook-form instance.
 */

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-4 rounded-card border border-border-subtle bg-surface p-4 sm:p-5">
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink">
                {title}
              </h2>
            )}
            {description && (
              <p className="mt-1 text-caption text-ink-muted">{description}</p>
            )}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Two side-by-side hy/ru inputs; blank values fall back at render time. */
export function LocalizedField({
  idPrefix,
  label,
  value,
  onChange,
  multiline = false,
  rows = 3,
  required = false,
  placeholder,
}: {
  idPrefix: string;
  label: string;
  value: LocalizedString;
  onChange: (next: LocalizedString) => void;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  placeholder?: string;
}) {
  const render = (lang: 'hy' | 'ru') => {
    const id = `${idPrefix}-${lang}`;
    const langLabel = `${label} · ${lang.toUpperCase()}`;
    return (
      <div key={lang} className="min-w-0 space-y-2">
        <Label htmlFor={id} className="text-small font-medium text-ink">
          {langLabel}
          {required && <span className="ml-1 text-status-danger">*</span>}
        </Label>
        {multiline ? (
          <Textarea
            id={id}
            lang={lang}
            aria-required={required}
            rows={rows}
            placeholder={placeholder}
            value={value[lang]}
            onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
          />
        ) : (
          <Input
            id={id}
            lang={lang}
            aria-required={required}
            placeholder={placeholder}
            value={value[lang]}
            onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
          />
        )}
      </div>
    );
  };
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
      {render('hy')}
      {render('ru')}
    </div>
  );
}

export function TextField({
  id,
  label,
  value,
  onChange,
  hint,
  required,
  type = 'text',
  placeholder,
  mono,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  hint?: string;
  required?: boolean;
  type?: InputHTMLAttributes<HTMLInputElement>['type'];
  placeholder?: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id} className="text-small font-medium text-ink">
        {label}
        {required && <span className="ml-1 text-status-danger">*</span>}
      </Label>
      <Input
        id={id}
        aria-required={required}
        aria-describedby={hint ? `${id}-hint` : undefined}
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(mono && 'font-mono')}
      />
      {hint && <p id={`${id}-hint`} className="text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

export function NumberField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  hint,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  hint?: string;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id} className="text-small font-medium text-ink">
        {label}
      </Label>
      <Input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        type="number"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value))}
        className="tabular-nums"
      />
      {hint && <p id={`${id}-hint`} className="text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

export function ToggleField({
  id,
  label,
  checked,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  hint?: string;
}) {
  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className="flex min-h-11 cursor-pointer items-center gap-3 text-small font-medium text-ink"
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="size-4 shrink-0 accent-emerald-600"
        />
        <span>{label}</span>
      </label>
      {hint && <p className="pl-7 text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

/** Card wrapper for one row of a repeatable list with move/remove controls. */
export function ItemShell({
  index,
  count,
  title,
  onMove,
  onRemove,
  children,
}: {
  index: number;
  count: number;
  title: string;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="rounded-control border border-border-subtle bg-surface-muted/40 p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 break-words text-small font-semibold text-ink">{title}</p>
        <div className="flex max-w-full flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="[@media(pointer:coarse)]:size-11"
            disabled={index === 0}
            onClick={() => onMove(index, index - 1)}
            aria-label={t('admin.cms.moveUp')}
            title={t('admin.cms.moveUp')}
          >
            <ArrowUp className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="[@media(pointer:coarse)]:size-11"
            disabled={index === count - 1}
            onClick={() => onMove(index, index + 1)}
            aria-label={t('admin.cms.moveDown')}
            title={t('admin.cms.moveDown')}
          >
            <ArrowDown className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-ink-muted hover:bg-status-danger/10 hover:text-status-danger [@media(pointer:coarse)]:size-11"
            onClick={() => onRemove(index)}
            aria-label={t('admin.cms.removeItem')}
            title={t('admin.cms.removeItem')}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

export function AddRowButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onClick}>
      <Plus className="size-4" />
      <span>{label}</span>
    </Button>
  );
}
