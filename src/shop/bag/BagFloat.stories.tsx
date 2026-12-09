import { useState } from "react"
import { expect, userEvent } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { BagDrawer } from "./BagDrawer"
import { BagFloat } from "./BagFloat"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

const full = bagOf([bagLine(1, { title: "Basmati rice sample", quantity: 2, lineMinor: 4900 }), bagLine(2, { title: "Sweet bananas sample", quantity: 3, lineMinor: 1950 })])

/** The tab at the right edge of a box standing for the page (the transform makes the box hold the fixed tab), with its drawer. */
function Page({ bag }: { bag: Bag }) {
  const [actions] = useState(() => memoryActions(bag))
  return (
    <BagProviders initial={bag} actions={actions}>
      <div className="relative h-60 overflow-hidden rounded-lg border border-dashed border-line-strong bg-surface [transform:translateZ(0)]">
        <p className="p-3 text-sm text-muted">The page</p>
        <BagFloat />
      </div>
      <BagDrawer />
    </BagProviders>
  )
}

// From 64rem only, once the bag holds something: every story is a wide screen.
const meta = preview.meta({
  title: "Bag/BagFloat",
  component: BagFloat,
  globals: { viewport: { value: "responsive", isRotated: false } },
  render: (_args, { parameters }) => <Page bag={parameters.shop.bag} />,
  parameters: { shop: { bag: full }, layout: "padded" },
})

/** "View bag" count on tangerine over the total on night; a plain click opens the drawer. */
export const WithItems = meta.story({
  play: async ({ canvas }) => {
    const tab = canvas.getByRole("link", { name: /^View bag, 5 items, / })
    await expect(tab).toHaveAttribute("href", "/cart")
    await userEvent.click(tab)
    await expect(await canvas.findByRole("dialog", { name: "Your bag (5)" })).toBeInTheDocument()
  },
})

/** One item: the visible words are part of the accessible name (label in name), with and without the plural. */
export const OneItem = meta.story({
  parameters: { shop: { bag: bagOf([bagLine(1, { title: "Basmati rice sample", quantity: 1, lineMinor: 2450 })]) } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /^View bag, 1 item, / })).toBeInTheDocument()
  },
})

/** An empty bag shows nothing. */
export const EmptyBag = meta.story({
  parameters: { shop: { bag: bagOf([]) } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link", { name: /^View bag/ })).not.toBeInTheDocument()
  },
})
