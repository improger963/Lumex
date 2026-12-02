import React from 'react';
import { cn } from '../../lib/utils';

export type SectionProps = React.HTMLAttributes<HTMLElement> & {
  children: React.ReactNode;
  containerClassName?: string;
};

export const Section: React.FC<SectionProps> = ({
  children,
  className,
  containerClassName,
  ...props
}) => {
  return (
    <section
      className={cn('py-14 md:py-24', className)}
      {...props}
    >
      <div className={cn('mx-auto max-w-[1360px] px-4 sm:px-6', containerClassName)}>
        {children}
      </div>
    </section>
  );
};
