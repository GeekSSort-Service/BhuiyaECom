// Pick one of a few (delivery option, payment, a variant): a <fieldset> named by its <legend>, each option a RadioCard. Each
// card is a real radio (so the arrow keys move and pick, as the browser does) whose label is stretched over the whole card.
// Picked = a filled ring in the radio, a doubled brand-deep edge and an apricot tint: shape and colour. Disabled = dashed
// edge on cream, muted words. The group's hint and error are tied to the fieldset (read when the shopper enters it, GOV.UK
// pattern); the error box is Field's (always present, polite). Two columns when the group is 36rem wide or more.
import { useId, type ChangeEvent, type ReactNode } from "react"
import { cn } from "./cn"
import { describedBy, FieldError, FieldHint, labelText } from "./Field"

export type RadioOption = { value: string; label: ReactNode; hint?: ReactNode; disabled?: boolean }

const card =
  "relative flex items-start gap-3 rounded-lg border border-line-strong bg-card p-4 text-ink shadow-card transition-[background-color,border-color,box-shadow] duration-120 ease-out " +
  "has-enabled:hover:border-brand-deep has-checked:border-brand-deep has-checked:bg-brand-tint has-checked:ring-1 has-checked:ring-inset has-checked:ring-brand-deep " +
  "has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-deep " +
  "has-aria-invalid:border-sale has-disabled:border-dashed has-disabled:bg-surface has-disabled:text-muted has-disabled:shadow-none " +
  "forced-colors:has-checked:border-[Highlight] forced-colors:has-focus-visible:outline-[Highlight]"

const dot =
  "mt-px size-5 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-line-strong bg-card transition-[background-color,border-color,box-shadow] duration-120 " +
  "checked:border-brand-deep checked:bg-brand-deep checked:inset-ring-3 checked:inset-ring-card focus-visible:outline-none " +
  "aria-invalid:border-sale disabled:cursor-not-allowed disabled:border-line forced-colors:appearance-auto"

type CardProps = RadioOption & {
  name: string
  checked?: boolean
  defaultChecked?: boolean
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void
  invalid?: boolean
  required?: boolean
  className?: string
}

/** One option as a card. Usually made by RadioGroup; use it alone only inside your own fieldset. */
export function RadioCard({ name, value, label, hint, disabled, checked, defaultChecked, onChange, invalid, required, className }: CardProps) {
  const id = useId()
  return (
    <div className={cn(card, className)}>
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        disabled={disabled}
        checked={checked}
        defaultChecked={defaultChecked}
        onChange={onChange}
        required={required}
        aria-invalid={invalid || undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={dot}
      />
      <span className="grid min-w-0 gap-0.5">
        <label htmlFor={id} className={cn("font-bold leading-snug after:absolute after:inset-0 after:rounded-lg", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
          {label}
        </label>
        {hint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
      </span>
    </div>
  )
}

type Props = {
  legend: ReactNode
  /** The form name all the radios share. */
  name: string
  options: RadioOption[]
  hint?: ReactNode
  /** What is wrong ("Choose how you want your order"); makes the group invalid. */
  error?: ReactNode
  required?: boolean
  /** Uncontrolled start (a server form). */
  defaultValue?: string
  /** Held by the caller, with onChange. */
  value?: string
  onChange?: (value: string) => void
  className?: string
}

export function RadioGroup({ legend, name, options, hint, error, required, defaultValue, value, onChange, className }: Props) {
  const id = useId()
  const controlled = value !== undefined
  return (
    <fieldset
      aria-describedby={describedBy(hint ? `${id}-hint` : undefined, error ? `${id}-error` : undefined)}
      className={cn("@container min-w-0", className)}
    >
      <legend className={cn(labelText, "mb-1.5")}>{legend}</legend>
      {hint ? <FieldHint id={`${id}-hint`} className="mb-1.5">{hint}</FieldHint> : null}
      <FieldError id={`${id}-error`} error={error} className="mb-2" />
      <div className="grid gap-2.5 @xl:grid-cols-2">
        {options.map((option) => (
          <RadioCard
            key={option.value}
            {...option}
            name={name}
            required={required}
            invalid={Boolean(error)}
            checked={controlled ? value === option.value : undefined}
            defaultChecked={controlled ? undefined : defaultValue === option.value}
            onChange={onChange ? () => onChange(option.value) : undefined}
          />
        ))}
      </div>
    </fieldset>
  )
}
