import React from 'react';
import { cn } from '../../lib/utils';

export type EditorialHeaderProps = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  align?: 'left' | 'center';
  accent?: boolean;
  size?: 'normal' | 'lg';
  className?: string;
};

export const EditorialHeader: React.FC<EditorialHeaderProps> = ({
  eyebrow,
  title,
  subtitle,
  align = 'left',
  size = 'normal',
  className,
}) => {
  const isCenter = align === 'center';

  return (
    <div
      className={cn(
        'space-y-2.5',
        isCenter ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl text-left',
        className,
      )}
    >
      {eyebrow && (
        <div
          className={cn(
            'flex items-center',
            isCenter ? 'justify-center' : 'justify-start',
          )}
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 font-sans text-caption font-semibold text-emerald-800">
            <span className="size-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
            {eyebrow}
          </span>
        </div>
      )}

      <h2
        className={cn(
          'font-heading font-bold tracking-[-0.02em] text-ink',
          size === 'lg' ? 'text-h1' : 'text-h2',
        )}
      >
        {title}
      </h2>

      {subtitle && (
        <p className="text-lead leading-relaxed text-ink-muted">
          {subtitle}
        </p>
      )}
    </div>
  );
};
