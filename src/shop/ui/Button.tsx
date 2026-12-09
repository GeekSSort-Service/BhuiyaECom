// The shop's button. With `href` it is a link that looks like a button (it goes somewhere); without, a real <button> (it does
// something), type "button" unless "submit" is asked for. Pending = busy: it keeps its focus and name, says aria-busy, shows a
// spinner over the words and ignores presses (a disabled button would drop the keyboard focus mid-task).
// Focus ring: the base :focus-visible ring (brand-deep, 3 px, tokens.css); on a tangerine surface pass
// `className="focus-visible:outline-ink"` (brand-deep on brand is 2.7:1, ink on brand 6.35:1).
import type { ComponentPropsWithoutRef, ReactNode } from "react"
import { cn } from "./cn"
import { Icon, type IconName } from "./Icon"
import { Spinner } from "./Spinner"

const base =
  "relative inline-flex items-center justify-center rounded-pill border border-transparent text-center font-bold leading-tight " +
  "no-underline select-none touch-manipulation cursor-pointer transition-[background-color,border-color,color,box-shadow,scale] " +
  "duration-120 ease-out motion-safe:active:scale-97 aria-busy:cursor-progress motion-safe:aria-busy:active:scale-100 " +
  "disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-muted disabled:shadow-none motion-safe:disabled:active:scale-100"

/** Each variant's colours; hover only where nothing stops the press. */
export const buttonVariants = {
  primary: "bg-brand text-ink shadow-button not-disabled:not-aria-busy:hover:bg-brand-strong",
  secondary:
    "border-line-strong bg-card text-ink not-disabled:not-aria-busy:hover:border-brand-deep not-disabled:not-aria-busy:hover:bg-brand-tint not-disabled:not-aria-busy:hover:text-brand-deep",
  quiet: "bg-transparent text-brand-deep not-disabled:not-aria-busy:hover:bg-brand-tint disabled:border-transparent disabled:bg-transparent",
} as const

/** Sizes: `sm` looks 36 px tall, but a transparent strip above and below keeps the touch target at 44 px. */
export const buttonSizes = {
  md: "min-h-11 gap-2 px-5 text-[0.9375rem]",
  sm: "min-h-9 gap-1.5 px-3.5 text-sm after:absolute after:inset-x-0 after:-inset-y-1",
} as const

const iconSize = { md: 20, sm: 16 } as const

type Look = {
  variant?: keyof typeof buttonVariants
  size?: keyof typeof buttonSizes
  /** Fills the width of its container (the card's Add to bag). */
  full?: boolean
  /** A decorative icon before the words. */
  icon?: IconName
  /** A decorative icon after the words (a forward chevron on "See all"). */
  iconEnd?: IconName
  className?: string
  children: ReactNode
}
type AsButton = Look &
  Omit<ComponentPropsWithoutRef<"button">, "type" | "className" | "children"> & { href?: undefined; type?: "button" | "submit"; pending?: boolean }
type AsLink = Look & Omit<ComponentPropsWithoutRef<"a">, "className" | "children"> & { href: string }
export type ButtonProps = AsButton | AsLink

export function Button(props: ButtonProps) {
  if (props.href !== undefined) {
    const { variant = "primary", size = "md", full, icon, iconEnd, className, children, ...link } = props
    return (
      <a {...link} className={cn(base, buttonVariants[variant], buttonSizes[size], full && "w-full", className)} data-variant={variant} data-size={size} data-full={full || undefined}>
        {icon ? <Icon name={icon} size={iconSize[size]} /> : null}
        <span>{children}</span>
        {iconEnd ? <Icon name={iconEnd} size={iconSize[size]} /> : null}
      </a>
    )
  }
  const { variant = "primary", size = "md", full, icon, iconEnd, className, children, pending, type = "button", onClick, ...rest } = props
  const hidden = pending ? "opacity-0" : undefined
  return (
    <button
      {...rest}
      // while pending it is a plain button with no handler: Enter or a second tap cannot send the form or the action twice
      type={pending ? "button" : type}
      onClick={pending ? undefined : onClick}
      aria-busy={pending || undefined}
      aria-disabled={pending || rest["aria-disabled"] || undefined}
      className={cn(base, buttonVariants[variant], buttonSizes[size], full && "w-full", className)}
      data-variant={variant}
      data-size={size}
      data-full={full || undefined}
    >
      {icon ? <Icon name={icon} size={iconSize[size]} className={hidden} /> : null}
      <span className={hidden}>{children}</span>
      {iconEnd ? <Icon name={iconEnd} size={iconSize[size]} className={hidden} /> : null}
      {pending ? (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner size={size === "sm" ? "sm" : "md"} />
        </span>
      ) : null}
    </button>
  )
}
