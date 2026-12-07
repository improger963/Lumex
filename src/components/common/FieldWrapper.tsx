import React from 'react';
import { cn } from '../../lib/utils';
import { Label } from '../ui/label';

export type FieldWrapperProps = {
  label?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
  htmlFor?: string;
};

export const FieldWrapper: React.FC<FieldWrapperProps> = ({
  label,
  error,
  hint,
  required,
  className,
  children,
  htmlFor,
}) => {
  return (
    <div className={cn('space-y-2', className)}>
      {label && (
        <Label htmlFor={htmlFor} className="text-small font-medium text-ink">
          {label}
          {required && <span className="ml-1 text-status-danger">*</span>}
        </Label>
      )}
      {children}
      {hint && !error && (
        <p id={htmlFor ? `${htmlFor}-hint` : undefined} className="text-caption text-ink-muted">{hint}</p>
      )}
      {error && (
        <p id={htmlFor ? `${htmlFor}-error` : undefined} className="text-small text-status-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
