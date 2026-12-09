import { useState } from "react"
import { expect, userEvent } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { BagButton } from "./BagButton"
import { BagDrawer } from "./BagDrawer"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

const full = bagOf([bagLine(1, { title: "Basmati rice sample", quantity: 2, lineMinor: 4900 }), bagLine(2, { title: "Sweet bananas sample", quantity: 3, lineMinor: 1950 })])

/** The header bag on the tangerine bar, with the drawer it opens; the real providers over a bag held in memory (no API). */
function Header({ bag }: { bag: Bag }) {
  const [actions] = useState(() => memoryActions(bag))
  return (
    <BagProviders initial={bag} actions={actions}>
      <div className="grid w-80 grid-cols-[1fr] rounded-lg bg-brand p-4">
        <BagButton />
      </div>
      <BagDrawer />
    </BagProviders>
  )
}

const meta = preview.meta({
  title: "Bag/BagButton",
  component: BagButton,
  // a story says `parameters: { shop: { bag } }`
  render: (_args, { parameters }) => <Header bag={parameters.shop.bag} />,
  parameters: { shop: { bag: bagOf([]) } },
})

/** Just "Your bag" and "Bag": no number while it is empty. */
export const Empty = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Your bag" })).toHaveAttribute("href", "/cart")
  },
})

/** The count on a disc and the total (shown from 48rem); a plain click opens the drawer. */
export const WithItems = meta.story({
  parameters: { shop: { bag: full } },
  play: async ({ canvas }) => {
    const link = canvas.getByRole("link", { name: /^Your bag, 5 items, / })
    await expect(link).toHaveAttribute("href", "/cart")
    await userEvent.click(link)
    await expect(await canvas.findByRole("dialog", { name: "Your bag (5)" })).toBeInTheDocument()
  },
})

export const OneItem = meta.story({
  parameters: { shop: { bag: bagOf([bagLine(1, { title: "Tea" })]) } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /^Your bag, 1 item, / })).toBeInTheDocument()
  },
})

/** On a phone the total gives way to the word "Bag". */
export const Phone = meta.story({
  parameters: { shop: { bag: full } },
  globals: { viewport: { value: "mobile1", isRotated: false } },
})
