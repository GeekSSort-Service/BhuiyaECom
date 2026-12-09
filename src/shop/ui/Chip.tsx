// A pill to pick or filter: Chip is a toggle button (aria-pressed), ChipLink a link (aria-current="page" for the one the
// shopper is on). The 44 px element is the hit area; the 36 px pill is drawn inside it by ::before, so a row of chips stays
// light. The chosen one changes shape (a drawn tick, bold words) as well as colour (tangerine fill, ink words 6.35).
// The focus ring hugs the drawn pill.
import type { ComponentPropsWithoutRef, ReactNode } from "react"
import { cn } from "./cn"
import { Icon } from "./Icon"

const base =
  "chip relative isolate inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 px-3.5 text-sm font-semibold " +
  "whitespace-nowrap text-ink no-underline touch-manipulation " +
  "before:absolute before:inset-x-0 before:inset-y-1 before:-z-10 before:rounded-pill before:border before:border-line " +
  "before:bg-card before:shadow-card before:transition-colors before:duration-120 " +
  "hover:text-brand-deep hover:before:border-brand-tint-strong hover:before:bg-brand-tint " +
  "focus-visible:outline-none focus-visible:before:outline-3 focus-visible:before:outline-offset-2 focus-visible:before:outline-brand-deep " +
  "forced-colors:before:border-[CanvasText] forced-colors:focus-visible:before:outline-[Highlight]"

/** The chosen look, for aria-pressed (Chip) and aria-current (ChipLink). */
const chosen = "ps-2.5 font-bold hover:text-ink before:border-brand-strong before:bg-brand hover:before:border-brand-strong hover:before:bg-brand-strong forced-colors:before:border-2 forced-colors:before:border-[Highlight]"

type ChipProps = Omit<ComponentPropsWithoutRef<"button">, "type" | "aria-pressed"> & {
  /** On or off; leave it out for a chip that is a plain action. */
  pressed?: boolean
  children: ReactNode
}

export function Chip({ pressed, children, className, ...rest }: ChipProps) {
  return (
    <button {...rest} type="button" aria-pressed={pressed} className={cn(base, pressed && chosen, className)}>
      {pressed ? <Icon name="check" size={16} /> : null}
      {children}
    </button>
  )
}

type ChipLinkProps = Omit<ComponentPropsWithoutRef<"a">, "aria-current"> & {
  href: string
  /** The page the shopper is on. */
  current?: boolean
  children: ReactNode
}

export function ChipLink({ current, children, className, ...rest }: ChipLinkProps) {
  return (
    <a {...rest} aria-current={current ? "page" : undefined} className={cn(base, current && chosen, className)}>
      {current ? <Icon name="check" size={16} /> : null}
      {children}
    </a>
  )
}
