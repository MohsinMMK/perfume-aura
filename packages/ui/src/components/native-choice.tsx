import * as React from "react"

import { cn } from "@perfume-aura/ui/lib/utils"

/** The browser's own checkbox and radio in our colours, with no client code. */
const choiceClassName =
  "size-5 shrink-0 appearance-none border border-input bg-transparent outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"

type NativeChoiceProps = Omit<React.ComponentProps<"input">, "type">

function NativeCheckbox({ className, ...props }: NativeChoiceProps) {
  return (
    <span className="relative inline-grid shrink-0 place-items-center">
      <input
        type="checkbox"
        data-slot="native-checkbox"
        className={cn(
          choiceClassName,
          "peer rounded-sm checked:border-primary checked:bg-primary",
          className
        )}
        {...props}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        className="pointer-events-none absolute size-3 fill-none stroke-primary-foreground stroke-2 opacity-0 peer-checked:opacity-100"
      >
        <path d="m2 6 3 3 5-6" />
      </svg>
    </span>
  )
}

function NativeRadio({ className, ...props }: NativeChoiceProps) {
  return (
    <input
      type="radio"
      data-slot="native-radio"
      className={cn(
        choiceClassName,
        "rounded-full checked:border-6 checked:border-primary",
        className
      )}
      {...props}
    />
  )
}

export { NativeCheckbox, NativeRadio }
