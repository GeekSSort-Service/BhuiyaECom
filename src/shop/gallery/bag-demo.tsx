"use client"
// A bag for the gallery: the real providers with actions that change a bag in memory (no API, nothing saved). `delayMs` makes
// the busy states visible; `down` makes every change fail as if the shop were unreachable. Sample data only; dev only.
import { useMemo, useState, type ReactNode } from "react"
import { BagDrawer } from "@/shop/bag/BagDrawer"
import { BagLineView } from "@/shop/bag/BagLineView"
import { BagProviders } from "@/shop/bag/BagProviders"
import { useBagUi } from "@/shop/bag/BagUi"
import type { Bag, BagLine } from "@/shop/bag/types"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import { Button } from "@/shop/ui/Button"
import type { PromoAnswer } from "@/shop/bag/PromoCodeField"
import { PromoCodeField } from "@/shop/bag/PromoCodeField"

const NONE = bagOf([])

type Props = { bag?: Bag; delayMs?: number; down?: boolean; children: ReactNode }

export function DemoBag({ bag = NONE, delayMs = 700, down, children }: Props) {
  const actions = useMemo(
    () => memoryActions(bag, { delayMs, fail: down ? { ok: false, error: "unavailable", message: "" } : undefined }),
    [bag, delayMs, down],
  )
  return (
    <BagProviders initial={bag} actions={actions}>
      {children}
    </BagProviders>
  )
}

/** A button that opens this demo's own drawer, and the drawer. */
export function DrawerDemo({ label }: { label: string }) {
  const { openDrawer } = useBagUi()
  return (
    <>
      <Button variant="secondary" icon="bag" onClick={openDrawer}>
        {label}
      </Button>
      <BagDrawer />
    </>
  )
}

/** The promo field with a pretend shop: "SAVE10" works, any other code is refused. */
export function PromoDemo({ start = null }: { start?: string | null }) {
  const [code, setCode] = useState<string | null>(start)
  const onApply = async (wanted: string): Promise<PromoAnswer> => {
    await new Promise((done) => setTimeout(done, 600))
    if (wanted !== "SAVE10") return { ok: false, message: "That code is not valid. Check it and try again." }
    setCode(wanted)
    return { ok: true }
  }
  const onRemove = async () => {
    await new Promise((done) => setTimeout(done, 400))
    setCode(null)
  }
  return <PromoCodeField code={code} onApply={onApply} onRemove={onRemove} />
}

const noop = () => {}

/** A bag line in each state it can be in (no bag: the handlers do nothing). */
export function LineStates({ lines }: { lines: BagLine[] }) {
  return (
      <ul role="list" className="grid max-w-[26rem] divide-y divide-line rounded-lg border border-line bg-card px-4">
        <BagLineView line={lines[0]} currencyCode="pgk" quantity={2} onQuantity={noop} onRemove={noop} />
        <BagLineView line={lines[1]} currencyCode="pgk" quantity={3} onQuantity={noop} onRemove={noop} />
        <BagLineView line={lines[2]} currencyCode="pgk" quantity={1} onQuantity={noop} onRemove={noop} />
        <BagLineView line={bagLine(4, { title: "Tea sample", imageUrl: sampleImage("Tea", "#2E7D32", 160), quantity: 2, lineMinor: 2000 })} currencyCode="pgk" quantity={3} pending onQuantity={noop} onRemove={noop} />
        <BagLineView line={bagLine(5, { title: "Eggs sample", variantTitle: "12 pack", quantity: 6, lineMinor: 6000 })} currencyCode="pgk" quantity={6} error="Sorry, an item in your bag is out of stock." onQuantity={noop} onRemove={noop} />
        <BagLineView line={bagLine(6, { title: "Bread sample", maxQuantity: 0 })} currencyCode="pgk" quantity={1} onQuantity={noop} onRemove={noop} />
      </ul>
  )
}
