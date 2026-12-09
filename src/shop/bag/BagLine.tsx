"use client"
// A bag line wired to the bag (drawer and bag page): the stepper's taps are sent after a pause (useLineQuantity), the remove
// button at once. A refusal shows on the line that asked.
import { useId } from "react"
import { useBag } from "./BagProvider"
import { useBagUi } from "./BagUi"
import { BagLineView } from "./BagLineView"
import type { BagLine as Line } from "./types"
import { useLineQuantity } from "./useLineQuantity"

export function BagLine({ line, currencyCode, className }: { line: Line; currencyCode: string; className?: string }) {
  const { remove, error } = useBag()
  const ui = useBagUi()
  const id = `line:${useId()}` // the drawer knows a line's refusal is shown on the line
  const quantity = useLineQuantity(line, line.title, () => ui.claim(id))
  return (
    <BagLineView
      line={line}
      currencyCode={currencyCode}
      quantity={quantity.value}
      pending={quantity.saving}
      error={ui.owns(id) ? error : undefined}
      onQuantity={quantity.change}
      onRemove={() => {
        ui.claim(id)
        void remove(line.lineId, line.title)
      }}
      className={className}
    />
  )
}
