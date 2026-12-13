"use client"
// How "Add to bag" looks in each state, from props only (AddToBagButton gives it the bag; the gallery shows every state).
// The visible words start the accessible name and the product follows for screen readers ("Add to bag: Rice"), so a grid of
// cards does not read as twenty identical buttons and voice control still works with the words on screen.
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { QuantityStepper } from "@/shop/ui/QuantityStepper"
import { BagError } from "./BagError"

export type AddToBagState = "add" | "adding" | "in-bag" | "sold-out" | "choose"

type Props = {
  state: AddToBagState
  /** The product's name. */
  title: string
  /** In the bag: how many, and the most allowed. */
  quantity?: number
  max?: number
  /** A quantity change is waiting or on its way. */
  saving?: boolean
  /** The last refusal for this control, in words. */
  error?: string
  /** "choose": the product page, where the option is picked. */
  href?: string
  onAdd?: () => void
  onQuantity?: (next: number) => void
  /** md: a card; lg: the product page's buy box. */
  size?: "md" | "lg"
  className?: string
}

// md: a card can be 150 px wide on a phone, so the words keep one line (less side padding, no wrap)
const big = { md: "px-3 whitespace-nowrap", lg: "min-h-13 text-base" } as const

export function AddToBag({ state, title, quantity = 0, max = 100, saving, error, href, onAdd, onQuantity, size = "md", className }: Props) {
  // the name is "Add to bag: Rice" (visible words first). An aria-label, not a hidden span: Chrome puts a space before a
  // positioned (sr-only) span, so the name would read "Add to bag : Rice".
  const named = (words: string) => ({ "aria-label": `${words}: ${title}`, children: words })
  let control
  if (state === "choose") {
    control = (
      <Button href={href ?? "#"} variant="secondary" full iconEnd="chevron-right" className={big[size]} {...named(t("bag.choose"))} />
    )
  } else if (state === "sold-out") {
    control = (
      <Button disabled full className={big[size]} {...named(t("stock.out"))} />
    )
  } else if (state === "in-bag") {
    control = (
      <QuantityStepper
        value={quantity}
        min={0}
        max={max}
        label={title}
        pending={saving}
        onChange={(next) => onQuantity?.(next)}
        className={cn("w-full [&>[role=group]]:w-full [&>[role=group]]:justify-between", size === "lg" && "[&>[role=group]]:p-1")}
      />
    )
  } else {
    control = (
      <Button full icon="plus" pending={state === "adding"} onClick={onAdd} className={big[size]} {...named(t("bag.add"))} />
    )
  }
  return (
    <div className={cn("grid w-full gap-1.5", className)} data-state={state}>
      {control}
      <BagError text={error} />
    </div>
  )
}
