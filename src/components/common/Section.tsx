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
      className={cn('py-12 md:py-16 lg:py-20', className)}
      {...props}
    >
      <div className={cn('lumex-container', containerClassName)}>
        {children}
      </div>
    </section>
  );
};
