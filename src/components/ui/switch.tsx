import * as React from 'react';
import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { cn } from '@/src/lib/utils';

function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') {
        ref(node);
      } else {
        (ref as React.MutableRefObject<T | null>).current = node;
      }
    }
  };
}

function Switch({ className, id, ref, ...props }: SwitchPrimitive.Root.Props) {
  const innerRef = React.useRef<HTMLSpanElement | null>(null);

  React.useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    if (props['aria-label'] || props['aria-labelledby'] || el.getAttribute('aria-labelledby')) {
      return;
    }
    const escapedId = id && typeof CSS !== 'undefined' ? CSS.escape(id) : id;
    const associatedLabel =
      (escapedId ? document.querySelector<HTMLLabelElement>(`label[for="${escapedId}"]`) : null) ??
      el.closest('label');
    const text = associatedLabel?.textContent?.trim();
    if (text) {
      el.setAttribute('aria-label', text);
    }
  }, [id, props['aria-label'], props['aria-labelledby']]);

  return (
    <SwitchPrimitive.Root
      ref={mergeRefs(innerRef, ref)}
      id={id}
      data-slot="switch"
      className={cn(
        'peer inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-border-subtle p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 data-checked:border-emerald-700 data-checked:bg-emerald-700',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4.5 rounded-full bg-surface shadow-1 transition-transform data-checked:translate-x-4"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
