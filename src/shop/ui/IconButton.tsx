// A round button that shows only an icon (close a sheet, remove a line, a stepper's sign). The `label` is required: it is
// the button's name for screen readers and voice control. Always 44x44 px. `pressed` makes it a toggle (aria-pressed).
import type { ComponentPropsWithoutRef } from "react"
import { cn } from "./cn"
import { Icon, type IconName } from "./Icon"

const base =
  "relative inline-grid size-11 shrink-0 place-items-center rounded-full border border-transparent cursor-pointer touch-manipulation " +
  "transition-[background-color,border-color,color,scale] duration-120 ease-out motion-safe:active:scale-92 " +
  "disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60 motion-safe:disabled:active:scale-100 " +
  // aria-disabled: at a limit but still focusable (a stepper at its minimum), so the focus does not jump away
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-45 motion-safe:aria-disabled:active:scale-100 " +
  "aria-pressed:border-brand-deep aria-pressed:bg-brand-tint-strong aria-pressed:text-brand-deep"

export const iconButtonVariants = {
  quiet: "bg-transparent text-ink not-disabled:not-aria-disabled:hover:bg-brand-tint not-disabled:not-aria-disabled:hover:text-brand-deep",
  secondary: "border-line-strong bg-card text-ink not-disabled:not-aria-disabled:hover:border-brand-deep not-disabled:not-aria-disabled:hover:text-brand-deep",
  primary: "bg-brand text-ink shadow-button not-disabled:not-aria-disabled:hover:bg-brand-strong",
} as const

type Props = Omit<ComponentPropsWithoutRef<"button">, "type" | "children" | "aria-label" | "aria-pressed"> & {
  /** What the button does, in words ("Close", "Remove Rice from your bag"). */
  label: string
  icon: IconName
  variant?: keyof typeof iconButtonVariants
  /** Only for a toggle: true = on. Leave it out for an ordinary button. */
  pressed?: boolean
  type?: "button" | "submit"
}

export function IconButton({ label, icon, variant = "quiet", pressed, type = "button", className, ...rest }: Props) {
  return (
    <button {...rest} type={type} aria-label={label} aria-pressed={pressed} className={cn(base, iconButtonVariants[variant], className)}>
      <Icon name={icon} size={20} />
    </button>
  )
}
