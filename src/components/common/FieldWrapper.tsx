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
        <Label htmlFor={htmlFor} className="text-small font-medium text-lumex-graphite">
          {label}
          {required && <span className="ml-1 text-lumex-error">*</span>}
        </Label>
      )}
      {children}
      {hint && !error && (
        <p className="text-caption text-lumex-stone">{hint}</p>
      )}
      {error && (
        <p className="text-small text-lumex-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
