// One form field: the label, an optional hint, the error and the control, wired so nobody can forget it. The control comes from
// a render prop that gets {id, aria-describedby, invalid, required}: spread it onto TextInput, Textarea or Select and the label's
// `for`, the description (hint, then error) and aria-invalid are always right. The hint and error sit above the control so a
// phone keyboard or the autofill list cannot cover them (GOV.UK pattern). The error box is always on the page (empty and
// visually hidden when there is no error) and polite, so a new error is read out when it appears; it is an icon and words,
// never colour alone. Required vs optional: mark whichever is rarer in the form. "Required" is drawn but hidden from screen
// readers (the `required` attribute already says it); "(optional)" is part of the label, so it is read.
import { useId, type ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "./cn"
import { Icon } from "./Icon"

/** What a Field hands its control. Spread it: `{(field) => <TextInput {...field} name="phone" />}`. */
export type FieldControl = { id: string; "aria-describedby"?: string; invalid: boolean; required?: boolean }

/** The label's look, shared with Checkbox, RadioGroup and RatingInput. */
export const labelText = "text-[0.9375rem] font-semibold leading-snug text-ink"

/** The muted line of help under a label. */
export function FieldHint({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <p id={id} className={cn("text-sm leading-snug text-muted", className)}>
      {children}
    </p>
  )
}

/** The error box: always present (polite live region), visually hidden while empty. */
export function FieldError({ id, error, className }: { id: string; error?: ReactNode; className?: string }) {
  return (
    <p id={id} aria-live="polite" className={cn("flex items-start gap-1.5 text-sm font-semibold leading-snug text-sale empty:sr-only", className)}>
      {error ? (
        <>
          <Icon name="alert" size={18} className="mt-px" />
          <span>
            <span className="sr-only">{t("field.error")}</span> {error}
          </span>
        </>
      ) : null}
    </p>
  )
}

/** The ids a control should be described by: the hint, then the error (only while there is one). */
export function describedBy(hintId: string | undefined, errorId: string | undefined): string | undefined {
  return [hintId, errorId].filter(Boolean).join(" ") || undefined
}

type Props = {
  label: ReactNode
  /** One short line of help, shown under the label ("We call this number before we deliver."). */
  hint?: ReactNode
  /** What is wrong and how to fix it ("Enter a phone number"). Its presence makes the control invalid. */
  error?: ReactNode
  /** Must be filled: the control gets `required` and the label a "Required" tag. */
  required?: boolean
  /** May be left empty: the label says "(optional)". */
  optional?: boolean
  /** The control's id (for a link to the field from an error summary); generated when left out. */
  id?: string
  children: (control: FieldControl) => ReactNode
  className?: string
}

export function Field({ label, hint, error, required, optional, id, children, className }: Props) {
  const own = useId()
  const controlId = id ?? own
  const hintId = `${controlId}-hint`
  const errorId = `${controlId}-error`
  const invalid = Boolean(error)
  const control: FieldControl = { id: controlId, "aria-describedby": describedBy(hint ? hintId : undefined, invalid ? errorId : undefined), invalid }
  if (required) control.required = true
  return (
    <div className={cn("grid content-start gap-1.5", className)} data-invalid={invalid || undefined}>
      <label htmlFor={controlId} className={cn(labelText, "flex flex-wrap items-center gap-x-2 gap-y-1")}>
        <span>
          {label}
          {optional ? <> <span className="font-normal text-muted">{t("field.optional")}</span></> : null}
        </span>
        {required ? (
          <span aria-hidden="true" className="rounded-pill bg-brand-tint px-2 py-px text-xs font-bold text-brand-deep">
            {t("field.required")}
          </span>
        ) : null}
      </label>
      {hint ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
      <FieldError id={errorId} error={error} />
      {children(control)}
    </div>
  )
}
