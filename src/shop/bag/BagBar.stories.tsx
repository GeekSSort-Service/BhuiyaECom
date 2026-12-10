import { useState } from "react"
import { expect, userEvent } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { BagBar } from "./BagBar"
import { BagDrawer } from "./BagDrawer"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

const full = bagOf([bagLine(1, { title: "Basmati rice sample", quantity: 2, lineMinor: 4900 }), bagLine(2, { title: "Sweet bananas sample", quantity: 3, lineMinor: 1950 })])

/** The phone bar over the bottom edge of a box standing for the page (the transform makes the box hold the fixed bar), with its drawer. */
function Page({ bag }: { bag: Bag }) {
  const [actions] = useState(() => memoryActions(bag))
  return (
    <BagProviders initial={bag} actions={actions}>
      <div className="relative h-40 overflow-hidden rounded-lg border border-dashed border-line-strong bg-surface [transform:translateZ(0)]">
        <p className="p-3 text-sm text-muted">The page bottom</p>
        <BagBar />
      </div>
      <BagDrawer />
    </BagProviders>
  )
}

// Under 48rem only, once the bag holds something: every story is a phone.
const meta = preview.meta({
  title: "Bag/BagBar",
  component: BagBar,
  globals: { viewport: { value: "mobile2", isRotated: false } },
  render: (_args, { parameters }) => <Page bag={parameters.shop.bag} />,
  parameters: { shop: { bag: full } },
})

/** "View bag", the count and the total; a plain click opens the drawer. */
export const WithItems = meta.story({
  play: async ({ canvas }) => {
    const bar = canvas.getByRole("link", { name: /^View bag 5 items / })
    await expect(bar).toHaveAttribute("href", "/cart")
    await userEvent.click(bar)
    await expect(await canvas.findByRole("dialog", { name: "Your bag (5)" })).toBeInTheDocument()
  },
})

/** One item: the visible words are part of the accessible name (label in name), with and without the plural. */
export const OneItem = meta.story({
  parameters: { shop: { bag: bagOf([bagLine(1, { title: "Basmati rice sample", quantity: 1, lineMinor: 2450 })]) } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /^View bag 1 item / })).toBeInTheDocument()
  },
})

/** An empty bag shows nothing (the bar appears with the first item). */
export const EmptyBag = meta.story({
  parameters: { shop: { bag: bagOf([]) } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link", { name: /^View bag/ })).not.toBeInTheDocument()
  },
})
