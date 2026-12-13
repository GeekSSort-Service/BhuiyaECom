// A one-line text field: the native <input> with the shop's look and every native prop passed through (type, inputMode,
// autoComplete, enterKeyHint: they pick the phone keyboard, autofill and the Enter key's label). Use it inside a Field, which
// names it and wires the hint and error. 16 px text so iOS does not zoom in on focus; 44 px tall.
import type { ComponentProps } from "react"
import { cn } from "./cn"

/**
 * The look shared by TextInput, Textarea and Select. Edge `line-strong` (3.48:1 on white, WCAG 1.4.11); focus: the 3 px
 * brand-deep ring of tokens.css plus a brand-deep edge; invalid: a sale-red edge doubled by an inset ring (no layout shift),
 * always with the Field's error words beside it.
 */
export const fieldLook =
  "block w-full min-h-11 rounded-md border border-line-strong bg-card px-3.5 py-2 text-base leading-snug text-ink shadow-card " +
  "transition-[border-color,box-shadow,background-color] duration-120 ease-out placeholder:text-muted " +
  "focus-visible:border-brand-deep " +
  "aria-invalid:border-sale aria-invalid:ring-1 aria-invalid:ring-inset aria-invalid:ring-sale " +
  "disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-muted disabled:shadow-none disabled:ring-0 " +
  "forced-colors:border-[CanvasText]"

/** Text fields only (a <select> always matches :read-only): read-only = shown on cream with a dashed edge, no hover. */
export const textLook = "enabled:read-write:hover:border-muted read-only:border-dashed read-only:bg-surface read-only:shadow-none"

export type TextInputProps = Omit<ComponentProps<"input">, "aria-invalid"> & {
  /** The value is wrong (a Field sets it when it has an error). */
  invalid?: boolean
}

export function TextInput({ invalid, type = "text", className, ...rest }: TextInputProps) {
  return <input {...rest} type={type} aria-invalid={invalid || undefined} className={cn(fieldLook, textLook, className)} />
}
