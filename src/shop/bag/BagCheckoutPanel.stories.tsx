import { useState } from "react"
import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import type { DeliveryFees } from "@/shop/info/delivery"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import type { DeliveryArea } from "./area"
import { BagCheckoutPanel } from "./BagCheckoutPanel"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

// Sample charges (the shop's own come from its settings): K7.50 in Port Moresby, K15.00 elsewhere, free from K100.
const fees: DeliveryFees = { insideMinor: 750, outsideMinor: 1500, freeOverMinor: 10_000 }
const lines = [
  bagLine(1, { title: "Rice sample", unitMinor: 2450, wasUnitMinor: 2900, quantity: 2, lineMinor: 4900 }),
  bagLine(2, { title: "Milk sample", unitMinor: 480, quantity: 1, lineMinor: 480 }),
]

type Shop = { bag: Bag; area: DeliveryArea | null; fees: DeliveryFees | null }

function Panel({ bag, area, fees }: Shop) {
  const [actions] = useState(() => memoryActions(bag))
  return (
    <BagProviders initial={bag} actions={actions} area={area} fees={fees}>
      <div className="w-full max-w-sm rounded-lg border border-line bg-card p-4">
        <BagCheckoutPanel />
      </div>
    </BagProviders>
  )
}

const meta = preview.meta({
  title: "Bag/BagCheckoutPanel",
  component: BagCheckoutPanel,
  tags: ["ai-generated"],
  // a story says `parameters: { shop: { bag, area, fees } }`
  render: (_args, { parameters }) => <Panel {...(parameters.shop as Shop)} />,
  parameters: { shop: { bag: bagOf(lines), area: null, fees } },
})

/** No area yet: delivery says "Choose your area", the total says it has no delivery, and the button asks for the area. */
export const NoAreaYet = meta.story({
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("Total without delivery")).toBeVisible()
    await userEvent.click(canvas.getByRole("button", { name: "Choose delivery area" }))
    await expect(canvas.getByRole("radio", { name: /Port Moresby/ })).toHaveFocus()
  },
})

/** Port Moresby chosen: the fee checkout charges, and "Checkout · total". */
export const PortMoresby = meta.story({
  parameters: { shop: { bag: bagOf(lines), area: "pom", fees } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /^Checkout · K61\.30/ })).toHaveAttribute("href", "/checkout")
  },
})

export const RestOfPng = meta.story({ parameters: { shop: { bag: bagOf(lines), area: "png", fees } } })

/** Above the threshold: delivery is free in both areas. */
export const FreeDelivery = meta.story({
  parameters: { shop: { bag: bagOf([bagLine(1, { title: "Rice sample", unitMinor: 5500, quantity: 2, lineMinor: 11_000 })]), area: "pom", fees } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Delivery is free")).toBeVisible()
  },
})

/** The owner set no threshold: no free-delivery line at all. */
export const NoThreshold = meta.story({ parameters: { shop: { bag: bagOf(lines), area: "pom", fees: { ...fees, freeOverMinor: 0 } } } })

/** A line has none left: the one button removes the sold-out lines first. */
export const SoldOutLine = meta.story({
  parameters: { shop: { bag: bagOf([...lines, bagLine(3, { title: "Tea sample", maxQuantity: 0 })]), area: "pom", fees } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove sold-out items" }))
    await waitFor(() => expect(canvas.getByRole("link", { name: /^Checkout · / })).toBeVisible())
  },
})

/** The shop's charges could not be read: delivery is left to checkout, the shopper can still go on. */
export const ChargesUnknown = meta.story({ parameters: { shop: { bag: bagOf(lines), area: "pom", fees: null } } })
