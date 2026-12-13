// A pick-one list: the native <select>, so a phone shows its own picker and the keyboard works as everywhere. Only the closed
// box is styled (TextInput's look) with our drawn chevron; the open list stays the system's. `className` is for the outer
// box (width, margin); the <select> fills it.
import type { ComponentProps } from "react"
import { cn } from "./cn"
import { Icon } from "./Icon"
import { fieldLook } from "./TextInput"

type Props = Omit<ComponentProps<"select">, "aria-invalid"> & {
  /** The choice is wrong or missing (a Field sets it when it has an error). */
  invalid?: boolean
}

export function Select({ invalid, className, children, ...rest }: Props) {
  return (
    <span className={cn("relative block", className)}>
      <select
        {...rest}
        aria-invalid={invalid || undefined}
        className={cn(fieldLook, "peer cursor-pointer appearance-none pe-11 enabled:hover:border-muted")}
      >
        {children}
      </select>
      <Icon
        name="chevron-down"
        size={20}
        className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-brand-deep peer-disabled:text-muted"
      />
    </span>
  )
}
