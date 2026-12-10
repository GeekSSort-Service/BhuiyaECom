// Stars. RatingStars shows a rating (a card, the product page): the sentence "4.5 out of 5 from 12 reviews" is what a screen
// reader hears; the drawn stars and the short "4.5 (12)" are hidden from it, so it is said once. Halves: a filled star cut in
// two. RatingInput asks for one (a review form): five real radio buttons named "1 star" ... "5 stars" in a fieldset, so the
// arrow keys and forms work as always; the radios are visually hidden and each 44 px star is its label. Picked = that star and
// the ones before it filled honey (the star shape fills, not only a colour change); the focus ring goes round the star.
import { useId, type ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "./cn"
import { describedBy, FieldError, FieldHint, labelText } from "./Field"
import { iconPaths } from "./Icon"

const star = iconPaths.star[0]
const halfClip = "[clip-path:inset(0_50%_0_0)] rtl:[clip-path:inset(0_0_0_50%)]"

/** One star: an empty beige star, with the honey one over it (whole or the first half). Decorative. */
function Star({ fill, size }: { fill: "full" | "half" | "empty"; size: number }) {
  const svg = (className: string) => (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" strokeWidth="1.25" strokeLinejoin="round">
      <path d={star} />
    </svg>
  )
  return (
    <span data-fill={fill} className="relative inline-grid shrink-0">
      {svg("fill-line stroke-line forced-colors:stroke-[CanvasText]")}
      {fill === "empty" ? null : svg(cn("absolute inset-0 fill-accent stroke-brand-strong forced-colors:fill-[CanvasText]", fill === "half" && halfClip))}
    </span>
  )
}

const starSizes = { sm: 14, md: 18 } as const

type StarsProps = {
  /** 0 to 5; rounded to the nearest half. */
  value: number
  /** How many reviews; 0 says "No reviews yet". Leave out when unknown. */
  count?: number
  size?: keyof typeof starSizes
  /** Say the real value to one decimal (4.3) instead of the half star that is drawn (4.5): for a summary that prints the average. */
  precise?: boolean
  /** Only the drawn stars (the words are still said to a screen reader): where the number is printed large beside them. */
  starsOnly?: boolean
  className?: string
}

export function RatingStars({ value, count, size = "md", precise, starsOnly, className }: StarsProps) {
  const shown = Math.min(5, Math.max(0, Math.round(value * 2) / 2))
  const said = precise ? Math.min(5, Math.max(0, Math.round(value * 10) / 10)) : shown
  const words = count === undefined ? t("rating.value", { value: said }) : count === 1 ? t("rating.one", { value: said }) : t("rating.many", { value: said, n: count })
  const none = count === 0
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm leading-none", className)}>
      <span aria-hidden="true" className="inline-flex gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} size={starSizes[size]} fill={shown >= n ? "full" : shown >= n - 0.5 ? "half" : "empty"} />
        ))}
      </span>
      {none ? (
        <span className="text-muted">{t("rating.none")}</span>
      ) : (
        <>
          <span className="sr-only">{words}</span>
          {starsOnly ? null : <span aria-hidden="true" className="font-bold tabular-nums text-ink">{said}</span>}
          {count && !starsOnly ? <span aria-hidden="true" className="tabular-nums text-muted">({count})</span> : null}
        </>
      )}
    </span>
  )
}

type InputProps = {
  legend: ReactNode
  name: string
  hint?: ReactNode
  /** What is wrong ("Choose a rating"). */
  error?: ReactNode
  required?: boolean
  defaultValue?: number
  /** Held by the caller, with onChange. */
  value?: number
  onChange?: (value: number) => void
  className?: string
}

const option =
  "group/star relative grid size-11 cursor-pointer place-items-center rounded-full text-line transition-colors duration-120 " +
  "has-checked:text-accent [&:has(~*_:checked)]:text-accent hover:text-accent " +
  "has-focus-visible:outline-3 has-focus-visible:outline-offset-0 has-focus-visible:outline-brand-deep forced-colors:has-checked:text-[Highlight]"

export function RatingInput({ legend, name, hint, error, required, defaultValue, value, onChange, className }: InputProps) {
  const id = useId()
  const controlled = value !== undefined
  return (
    <fieldset aria-describedby={describedBy(hint ? `${id}-hint` : undefined, error ? `${id}-error` : undefined)} className={cn("min-w-0", className)}>
      <legend className={cn(labelText, "mb-1")}>{legend}</legend>
      {hint ? <FieldHint id={`${id}-hint`}>{hint}</FieldHint> : null}
      <FieldError id={`${id}-error`} error={error} className="mt-1" />
      <div className="-ms-1.5 flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={option}>
            <input
              type="radio"
              name={name}
              value={n}
              required={required}
              aria-invalid={error ? true : undefined}
              checked={controlled ? value === n : undefined}
              defaultChecked={controlled ? undefined : defaultValue === n}
              onChange={onChange ? () => onChange(n) : undefined}
              className="sr-only"
            />
            <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true" focusable="false" className="fill-current stroke-accent-ink transition-[scale] duration-120 motion-safe:group-hover/star:scale-110" strokeWidth="1.25" strokeLinejoin="round">
              <path d={star} />
            </svg>
            <span className="sr-only">{n === 1 ? t("rating.star") : t("rating.stars", { n })}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
