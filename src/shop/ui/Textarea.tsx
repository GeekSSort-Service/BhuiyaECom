// A multi-line text field (delivery note, review). Same look and states as TextInput. Where the browser can (field-sizing),
// it grows with the words up to about 12 lines, then scrolls; elsewhere it starts at `rows` and the shopper can drag it taller.
import type { ComponentProps } from "react"
import { cn } from "./cn"
import { fieldLook, textLook } from "./TextInput"

type Props = Omit<ComponentProps<"textarea">, "aria-invalid"> & {
  /** The value is wrong (a Field sets it when it has an error). */
  invalid?: boolean
}

export function Textarea({ invalid, rows = 3, className, ...rest }: Props) {
  return (
    <textarea
      {...rest}
      rows={rows}
      aria-invalid={invalid || undefined}
      className={cn(fieldLook, textLook, "min-h-24 max-h-72 resize-y py-2.5 field-sizing-content", className)}
    />
  )
}
