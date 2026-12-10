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
        'peer group/switch relative -my-2 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:my-0 sm:min-h-6 sm:min-w-10',
        className,
      )}
      {...props}
    >
      <span className="inline-flex h-6 w-10 items-center rounded-full border border-border-strong bg-border-strong p-1 transition-colors duration-(--motion-button) group-hover/switch:border-ink-muted group-focus-visible/switch:ring-2 group-focus-visible/switch:ring-emerald-600 group-focus-visible/switch:ring-offset-2 group-data-checked/switch:border-brand-800 group-data-checked/switch:bg-brand-800">
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="pointer-events-none block size-4 rounded-full bg-surface shadow-1 transition-transform duration-(--motion-button) ease-[cubic-bezier(0.22,1,0.36,1)] group-active/switch:scale-95 group-data-checked/switch:translate-x-4 motion-reduce:transform-none motion-reduce:transition-none"
        />
      </span>
    </SwitchPrimitive.Root>
  );
}

export { Switch };
