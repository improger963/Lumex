import React from 'react';
import { cn } from '../../lib/utils';
import { LineAccent } from './LineAccent';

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
  accent = true,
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
      {(accent || eyebrow) && (
        <div
          className={cn(
            'flex items-center gap-3',
            isCenter ? 'justify-center' : 'justify-start',
          )}
        >
          {accent && <LineAccent />}
          {eyebrow && (
            <p className="text-overline uppercase text-emerald-700">
              {eyebrow}
            </p>
          )}
        </div>
      )}

      <h2
        className={cn(
          'font-serif font-medium tracking-[-0.02em] text-ink',
          size === 'lg'
            ? 'text-4xl sm:text-5xl md:text-display'
            : 'text-3xl sm:text-h2',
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
