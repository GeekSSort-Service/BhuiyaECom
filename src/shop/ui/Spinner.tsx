// A turning ring for "working on it" when the time is unknown (the `spinner` guide). Under reduced motion it does not turn: it
// fades in and out instead (docs/storefront-design.md: nothing moves, fades stay). Colour = the text colour around it.
import { cn } from "./cn"

const sizes = { sm: "size-4 border-2", md: "size-5 border-[2.5px]", lg: "size-8 border-3" } as const

type Props = {
  size?: keyof typeof sizes
  /** Only for a spinner that stands alone: it is then a named progress bar of unknown length. Without it the spinner is
   *  decoration, and whatever holds it (a busy button, a busy list) says what is happening. */
  label?: string
  className?: string
}

// a faint full track with one solid quarter; forced colours would paint both alike, so there they use two system colours
const look =
  "spinner inline-block shrink-0 appearance-none rounded-full border-current/20 border-t-current bg-transparent align-middle " +
  "motion-safe:animate-spin motion-reduce:animate-pulse [&::-moz-progress-bar]:bg-transparent [&::-webkit-progress-bar]:bg-transparent " +
  "forced-colors:border-[GrayText] forced-colors:border-t-[CanvasText] forced-colors:forced-color-adjust-none"

export function Spinner({ size = "md", label, className }: Props) {
  const classes = cn(look, sizes[size], className)
  if (label) return <progress className={classes} aria-label={label} />
  return <span className={classes} aria-hidden="true" />
}
