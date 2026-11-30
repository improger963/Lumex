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
      {accent && (
        <div className={cn('flex', isCenter ? 'justify-center' : 'justify-start')}>
          <LineAccent />
        </div>
      )}

      {eyebrow && (
        <p className="text-eyebrow uppercase text-lumex-mint-deep">
          {eyebrow}
        </p>
      )}

      <h2
        className={cn(
          'font-heading font-bold text-lumex-graphite tracking-tight',
          size === 'lg' ? 'text-h1 md:text-display' : 'text-h2 md:text-h1',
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
