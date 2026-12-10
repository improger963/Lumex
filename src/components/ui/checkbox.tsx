import * as React from "react"
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { cn } from "../../lib/utils"
import { CheckIcon } from "lucide-react"

function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue
      if (typeof ref === "function") {
        ref(node)
      } else {
        ;(ref as React.MutableRefObject<T | null>).current = node
      }
    }
  }
}

function Checkbox({ className, id, ref, ...props }: CheckboxPrimitive.Root.Props) {
  const innerRef = React.useRef<HTMLSpanElement | null>(null)

  React.useLayoutEffect(() => {
    const el = innerRef.current
    if (!el) return
    if (props["aria-label"] || props["aria-labelledby"] || el.getAttribute("aria-labelledby")) {
      return
    }
    const escapedId = id && typeof CSS !== "undefined" ? CSS.escape(id) : id
    const associatedLabel =
      (escapedId ? document.querySelector<HTMLLabelElement>(`label[for="${escapedId}"]`) : null) ??
      el.closest("label")
    const text = associatedLabel?.textContent?.trim()
    if (text) {
      el.setAttribute("aria-label", text)
    }
  }, [id, props["aria-label"], props["aria-labelledby"]])

  return (
    <CheckboxPrimitive.Root
      ref={mergeRefs(innerRef, ref)}
      id={id}
      data-slot="checkbox"
      className={cn(
        "peer group/checkbox relative -m-3 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-control outline-none disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:m-0 sm:size-5",
        className
      )}
      {...props}
    >
      <span
        className="flex size-5 items-center justify-center rounded-checkbox border border-border-strong bg-surface transition-[background-color,border-color,transform] duration-(--motion-instant) group-hover/checkbox:border-ink-muted group-active/checkbox:scale-95 group-focus-visible/checkbox:border-emerald-600 group-focus-visible/checkbox:ring-2 group-focus-visible/checkbox:ring-emerald-600/25 group-aria-invalid/checkbox:border-status-danger group-aria-invalid/checkbox:ring-2 group-aria-invalid/checkbox:ring-status-danger/25 group-data-checked/checkbox:border-brand-800 group-data-checked/checkbox:bg-brand-800 group-data-checked/checkbox:text-white motion-reduce:transform-none motion-reduce:transition-none"
      >
        <CheckboxPrimitive.Indicator
          data-slot="checkbox-indicator"
          className="grid scale-95 place-content-center text-current transition-transform duration-(--motion-instant) group-data-checked/checkbox:scale-100 motion-reduce:transform-none motion-reduce:transition-none [&>svg]:size-3.5"
        >
          <CheckIcon />
        </CheckboxPrimitive.Indicator>
      </span>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
