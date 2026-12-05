"use client"

import * as React from "react"
import { cn } from "cn"

const CONTROL_SELECTOR =
  'input:not([type="hidden"]),select,textarea,[role="combobox"],[data-slot="select-trigger"],[data-slot="switch"],[data-slot="checkbox"]'

/**
 * Form label. Callers that can pass `htmlFor` keep the native association; for
 * the many admin fields that render `<Label>` next to an unassociated control,
 * we attach the control's accessible name once, without touching its state.
 */
function Label({ className, htmlFor, id, ...props }: React.ComponentProps<"label">) {
  const generatedId = React.useId()
  const labelId = id ?? `lumex-label-${generatedId.replace(/:/g, "")}`
  const labelRef = React.useRef<HTMLLabelElement | null>(null)

  React.useLayoutEffect(() => {
    if (htmlFor) return
    const el = labelRef.current
    if (!el) return
    const sibling = el.nextElementSibling
    if (!(sibling instanceof HTMLElement)) return
    const control = sibling.matches(CONTROL_SELECTOR)
      ? sibling
      : sibling.querySelector<HTMLElement>(CONTROL_SELECTOR)
    if (!control) return
    if (control.getAttribute("aria-label") || control.getAttribute("aria-labelledby")) {
      return
    }
    control.setAttribute("aria-labelledby", labelId)
  }, [htmlFor, labelId])

  return (
    <label
      ref={labelRef}
      id={labelId}
      htmlFor={htmlFor}
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-small leading-none font-medium select-none group-data-[disabled=true]:cursor-not-allowed group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Label }
