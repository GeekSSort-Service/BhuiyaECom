"use client"
// How many of one item: minus, the number, plus. The caller holds the number and talks to the bag (and debounces: a quick
// run of taps should send one request with the last number); this only asks for a new number through onChange.
// The number is a real text field (inputMode numeric: the phone's number pad; a type="number" field would take "1e3" and
// change on a mouse wheel). Typed digits count when the field is left or Enter is pressed; anything else is ignored.
// At a limit the button stays focusable but does nothing (aria-disabled), so the keyboard focus never jumps away.
import { useId, useState, type KeyboardEvent } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "./cn"
import { IconButton } from "./IconButton"

type Props = {
  value: number
  /** The least it may be. 0 = the item can be removed here: at 1 the minus becomes a remove button with its own name. */
  min?: number
  /** The most the shopper may have (stock left, or the per-line cap). At it, "Only N left" shows and is announced. */
  max: number
  onChange: (next: number) => void
  /** The item's name, for the controls' names ("One more Rice"). */
  label: string
  /** The bag is saving: says aria-busy and the number turns brand-deep, dotted underline (no fading: it must stay AA); the buttons keep working (the last number wins). */
  pending?: boolean
  disabled?: boolean
  className?: string
}

export function QuantityStepper({ value, min = 1, max, onChange, label, pending, disabled, className }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const hintId = useId()
  const atMin = value <= min
  const atMax = value >= max
  const removeMode = min === 0 && value <= 1
  const change = (wanted: number) => {
    const next = Math.min(max, Math.max(min, wanted))
    if (next !== value) onChange(next)
  }
  const commit = () => {
    if (draft === null) return
    setDraft(null)
    if (draft !== "") change(Number(draft))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault() // the number is not a form to send
      commit()
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault()
      setDraft(null)
      change(value + (event.key === "ArrowUp" ? 1 : -1))
    }
  }
  const step = (by: number, blocked: boolean) => () => {
    if (!blocked) change(value + by)
  }
  return (
    <div className={cn("inline-flex flex-col items-center gap-1", className)}>
      <div
        role="group"
        aria-label={t("qty.label", { name: label })}
        aria-busy={pending || undefined}
        className={cn(
          "group inline-flex items-center gap-0.5 rounded-pill border p-0.5 tabular-nums forced-colors:border-[CanvasText]",
          disabled ? "border-line bg-surface" : "border-brand-tint-strong bg-brand-tint",
        )}
      >
        <IconButton
          icon={removeMode ? "trash" : "minus"}
          label={removeMode ? t("qty.remove", { name: label }) : t("qty.less", { name: label })}
          aria-disabled={(!removeMode && atMin) || (removeMode && value <= 0) || undefined}
          disabled={disabled}
          onClick={removeMode ? step(-value, value <= 0) : step(-1, atMin)}
          className="text-brand-deep not-disabled:not-aria-disabled:hover:bg-brand-tint-strong"
        />
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          enterKeyHint="done"
          aria-label={t("qty.label", { name: label })}
          aria-describedby={hintId}
          disabled={disabled}
          value={draft ?? String(value)}
          onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, 4))}
          onBlur={commit}
          onKeyDown={onKeyDown}
          className="h-9 w-12 rounded-md bg-transparent text-center text-base font-extrabold text-ink group-aria-busy:text-brand-deep group-aria-busy:underline group-aria-busy:decoration-dotted group-aria-busy:decoration-2 group-aria-busy:underline-offset-4 disabled:text-muted"
        />
        <IconButton
          icon="plus"
          label={t("qty.more", { name: label })}
          aria-disabled={atMax || undefined}
          disabled={disabled}
          onClick={step(1, atMax)}
          className="text-brand-deep not-disabled:not-aria-disabled:hover:bg-brand-tint-strong"
        />
      </div>
      {/* always on the page (empty) so the words are announced when they appear; visually hidden while empty */}
      <p id={hintId} aria-live="polite" className="qty-hint text-xs font-bold text-accent-ink empty:sr-only">
        {atMax && !disabled ? t("stock.low", { n: max }) : null}
      </p>
    </div>
  )
}
