"use client"

import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cn } from "../../lib/utils"

function RadioGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn("grid w-full gap-2", className)}
      {...props}
    />
  )
}

function RadioGroupItem({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      className={cn(
        "group/radio-group-item peer relative -m-3 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:m-0 sm:size-5",
        className
      )}
      {...props}
    >
      <span className="flex size-5 items-center justify-center rounded-full border border-border-strong bg-surface transition-[background-color,border-color,transform] duration-(--motion-instant) group-hover/radio-group-item:border-ink-muted group-active/radio-group-item:scale-95 group-focus-visible/radio-group-item:border-lime-700 group-focus-visible/radio-group-item:ring-2 group-focus-visible/radio-group-item:ring-lime-700/25 group-aria-invalid/radio-group-item:border-status-danger group-aria-invalid/radio-group-item:ring-2 group-aria-invalid/radio-group-item:ring-status-danger/25 group-data-checked/radio-group-item:border-lime-400 group-data-checked/radio-group-item:bg-lime-400 group-data-checked/radio-group-item:text-graphite-900 motion-reduce:transform-none motion-reduce:transition-none">
        <RadioPrimitive.Indicator
          data-slot="radio-group-indicator"
          className="flex size-5 items-center justify-center"
        >
          <span className="size-2 scale-75 rounded-full bg-graphite-900 transition-transform duration-(--motion-instant) group-data-checked/radio-group-item:scale-100 motion-reduce:transform-none motion-reduce:transition-none" />
        </RadioPrimitive.Indicator>
      </span>
    </RadioPrimitive.Root>
  )
}

export { RadioGroup, RadioGroupItem }
