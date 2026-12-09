// One yes/no choice with its label and an optional hint (SMS updates, "leave at the door", a filter). A real checkbox with its
// system look removed and our own drawn in its place, so the keyboard, forms and screen readers work as always. The 24 px box
// sits in a row at least 44 px tall and the label is stretched over the whole row, so a tap anywhere on it counts.
// Ticked = a tangerine fill, a brand-deep edge (7.37 on white) and an espresso tick (6.35 on tangerine): a shape, not only a
// colour. In forced-colours mode the system's own checkbox comes back. Errors: words and an icon under the row (Field's box).
import { useId, type ComponentProps, type ReactNode } from "react"
import { cn } from "./cn"
import { describedBy, FieldError, FieldHint, labelText } from "./Field"
import { Icon } from "./Icon"

type Props = Omit<ComponentProps<"input">, "type" | "aria-invalid" | "children"> & {
  label: ReactNode
  /** One short line under the label ("One message when your order leaves the shop."). */
  hint?: ReactNode
  /** What is wrong ("Tick this box to go on"); makes the box invalid. */
  error?: ReactNode
  /** Invalid without a message of its own (a group error is shown elsewhere). */
  invalid?: boolean
}

const box =
  "peer size-6 cursor-pointer appearance-none rounded-[0.375rem] border-2 border-line-strong bg-card transition-[background-color,border-color] duration-120 ease-out " +
  "enabled:group-hover:border-brand-deep checked:border-brand-deep checked:bg-brand enabled:checked:group-hover:bg-brand-strong " +
  "aria-invalid:border-sale aria-invalid:checked:border-brand-deep " +
  "disabled:cursor-not-allowed disabled:border-line-strong/45 disabled:bg-surface disabled:checked:border-line-strong disabled:checked:bg-line " +
  "forced-colors:appearance-auto"

export function Checkbox({ label, hint, error, invalid, id, className, disabled, ...rest }: Props) {
  const own = useId()
  const boxId = id ?? own
  const hintId = `${boxId}-hint`
  const errorId = `${boxId}-error`
  const bad = invalid || Boolean(error)
  return (
    <div className={cn("grid", className)}>
      <div className="group relative flex items-start gap-3 py-2.5">
        <span className="relative grid size-6 shrink-0 place-items-center">
          <input
            {...rest}
            id={boxId}
            type="checkbox"
            disabled={disabled}
            aria-invalid={bad || undefined}
            aria-describedby={describedBy(hint ? hintId : undefined, error ? errorId : undefined)}
            className={box}
          />
          <Icon
            name="check"
            size={16}
            className="pointer-events-none absolute text-ink opacity-0 transition-[opacity,scale] duration-120 ease-out-soft peer-checked:opacity-100 peer-disabled:text-muted motion-safe:scale-50 motion-safe:peer-checked:scale-100 forced-colors:hidden"
          />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <label htmlFor={boxId} className={cn(labelText, "pt-px after:absolute after:inset-0", disabled ? "cursor-not-allowed text-muted" : "cursor-pointer")}>
            {label}
          </label>
          {hint ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
        </span>
      </div>
      <FieldError id={errorId} error={error} className="ps-9" />
    </div>
  )
}
