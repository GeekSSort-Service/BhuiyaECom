// The mobile number: one field (never split boxes, the forms guide), the phone keypad (type and inputmode tel), and autofill of
// the national number (tel-national), since the country code is shown before the field as a chip. The chip is drawn only:
// the hint says the same words, so a screen reader hears them once. What the shopper types is kept as typed (spaces, dashes,
// the country code again); the rules (a prop, RULES 3.9) check the digits. Server-safe: the form decides when to check.
import type { CSSProperties, ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Field } from "@/shop/ui/Field"
import { TextInput } from "@/shop/ui/TextInput"
import type { PhoneRules } from "./types"

type Props = {
  name: string
  rules: PhoneRules
  label?: ReactNode
  /** Replaces the default hint ("Your number after +675, for example 7000 0000. We call or text it ..."). */
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  defaultValue?: string
  /** The control's id, for an error summary link. */
  id?: string
  /** "tel-national" by default; a form with a delivery section passes "shipping tel-national". */
  autoComplete?: string
  className?: string
}

export function PhoneField({ name, rules, label, hint, error, required, defaultValue, id, autoComplete = "tel-national", className }: Props) {
  const room = { "--prefix-room": `calc(${rules.prefix.length}ch + 2rem)` } as CSSProperties
  return (
    <Field
      id={id}
      label={label ?? t("checkout.phone")}
      hint={hint ?? t("checkout.phone.hint", { prefix: rules.prefix, example: rules.example })}
      error={error}
      className={className}
    >
      {(field) => (
        <span className="relative block" style={room}>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1.5 start-1.5 flex items-center rounded-sm bg-surface px-2.5 text-base font-semibold text-muted tabular-nums forced-colors:border"
          >
            {rules.prefix}
          </span>
          <TextInput
            {...field}
            required={required}
            type="tel"
            name={name}
            inputMode="tel"
            autoComplete={autoComplete}
            enterKeyHint="next"
            maxLength={rules.maxLength}
            defaultValue={defaultValue}
            className={cn("ps-(--prefix-room) tabular-nums")}
          />
        </span>
      )}
    </Field>
  )
}
