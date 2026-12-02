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
        isCenter ? 'mx-auto text-center max-w-3xl' : 'text-left max-w-2xl',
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
            <p className="text-eyebrow uppercase text-lumex-mint-deep">
              {eyebrow}
            </p>
          )}
        </div>
      )}

      <h2
        className={cn(
          'font-serif font-semibold text-lumex-graphite tracking-[-0.02em]',
          size === 'lg'
            ? 'text-4xl sm:text-5xl md:text-display'
            : 'text-3xl sm:text-4xl md:text-h1',
        )}
      >
        {title}
      </h2>

      {subtitle && (
        <p className="text-lead text-lumex-stone leading-relaxed">
          {subtitle}
        </p>
      )}
    </div>
  );
};
