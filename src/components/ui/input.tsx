import * as React from 'react';
import { Input as InputPrimitive } from '@base-ui/react/input';
import { cn } from '@/src/lib/utils';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        'h-10 w-full min-w-0 rounded-md border border-lumex-mist bg-white px-3 py-2 text-small text-lumex-graphite transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-small file:font-medium file:text-lumex-graphite placeholder:text-lumex-silver focus-visible:border-lumex-amber focus-visible:ring-3 focus-visible:ring-lumex-amber/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-lumex-sand disabled:opacity-60 aria-invalid:border-lumex-error aria-invalid:ring-3 aria-invalid:ring-lumex-error/20',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
