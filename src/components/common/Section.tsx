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
      className={cn('py-24 md:py-32', className)}
      {...props}
    >
      <div className={cn('mx-auto max-w-[1280px] px-4 sm:px-6', containerClassName)}>
        {children}
      </div>
    </section>
  );
};
