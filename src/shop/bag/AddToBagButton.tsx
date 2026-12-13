"use client"
// "Add to bag" wired to the bag: the one client island on a product card and in the product page's buy box. Once the item is in
// the bag (a line with this variant) it becomes that line's stepper; the minus at 1 takes it out again. When the control under
// the keyboard focus is swapped (button <-> stepper), the focus moves to the new one instead of falling to the page.
import { useEffect, useId, useRef, useState } from "react"
import { AddToBag, type AddToBagState } from "./AddToBag"
import { useBag, useBagIfAny } from "./BagProvider"
import { useBagUi, useBagUiIfAny } from "./BagUi"
import { useLineQuantity } from "./useLineQuantity"

type Props = {
  /** The variant to add; null when the shopper must choose an option first (then `chooseHref` is where). */
  variantId: string | null
  title: string
  /** The most the shopper may have before it is in the bag (the line's own limit wins after). */
  max?: number
  soldOut?: boolean
  chooseHref?: string
  size?: "md" | "lg"
  className?: string
}

/** Outside the shop's bag (a test or a gallery section showing a card on its own) it only shows; in the shop it always has one. */
export function AddToBagButton(props: Props) {
  const bag = useBagIfAny()
  const ui = useBagUiIfAny()
  if (bag && ui) return <Connected {...props} />
  const { variantId, title, max = 100, soldOut, chooseHref, size, className } = props
  const state: AddToBagState = soldOut || max <= 0 ? "sold-out" : !variantId ? "choose" : "add"
  return <AddToBag state={state} title={title} href={chooseHref} size={size} className={className} />
}

function Connected({ variantId, title, max = 100, soldOut, chooseHref, size, className }: Props) {
  const { bag, add, error } = useBag()
  const ui = useBagUi()
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [adding, setAdding] = useState(false)
  // a line that is part of a bundle is not this button's: it cannot be stepped one by one (the bundle comes out whole)
  const line = variantId ? bag.lines.find((l) => l.variantId === variantId && !l.bundle) : undefined
  const quantity = useLineQuantity(line, title, () => ui.claim(id))

  const state: AddToBagState = soldOut || max <= 0 ? "sold-out" : !variantId ? "choose" : line ? "in-bag" : adding ? "adding" : "add"
  const mine = ui.owns(id)

  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body
    if (!mine || !lost) return
    const buttons = box.current?.querySelectorAll("button")
    // in the bag: "one more" (the last button of the stepper); out of it: "Add to bag"
    buttons?.[state === "in-bag" ? buttons.length - 1 : 0]?.focus()
  }, [state, mine])

  const onAdd = async () => {
    if (!variantId) return
    ui.claim(id)
    setAdding(true)
    try {
      await add(variantId, 1, title)
    } finally {
      setAdding(false)
    }
  }

  return (
    <div ref={box} className={className}>
      <AddToBag
        state={state}
        title={title}
        quantity={quantity.value}
        max={line?.maxQuantity ?? max}
        saving={quantity.saving}
        error={mine ? error : undefined}
        href={chooseHref}
        onAdd={onAdd}
        onQuantity={quantity.change}
        size={size}
      />
    </div>
  )
}
