import React from 'react';
import { cn } from '../../lib/utils';

export type EditorialHeaderProps = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  align?: 'left' | 'center';
  accent?: boolean;
  size?: 'normal' | 'lg' | 'compact';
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
        'space-y-3',
        isCenter ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl text-left',
        className,
      )}
    >
      {eyebrow && (
        <p className="font-sans text-overline uppercase text-emerald-800">
          {eyebrow}
        </p>
      )}

      <h2
        className={cn(
          'font-heading font-bold tracking-[-0.02em] text-ink',
          size === 'lg' ? 'text-h1' : size === 'compact' ? 'text-section' : 'text-h2',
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
