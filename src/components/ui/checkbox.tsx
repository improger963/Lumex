import * as React from "react"
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { cn } from "cn"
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
        "peer relative flex size-4.5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border border-border-strong bg-surface transition-colors outline-none hover:border-ink-muted after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/25 disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-invalid:border-status-danger aria-invalid:ring-2 aria-invalid:ring-status-danger/25 data-checked:border-emerald-700 data-checked:bg-emerald-700 data-checked:text-white",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        <CheckIcon />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
