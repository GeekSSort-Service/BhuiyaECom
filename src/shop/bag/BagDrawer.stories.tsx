import { useState } from "react"
import { expect, userEvent, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import { Button } from "@/shop/ui/Button"
import { BagDrawer } from "./BagDrawer"
import { BagProviders } from "./BagProviders"
import { useBagUi } from "./BagUi"
import type { DeliveryArea } from "./area"
import type { Bag } from "./types"

const pic = (label: string, color: string) => sampleImage(label, color, 160)
const lines = [
  bagLine(1, { title: "Basmati rice sample", variantTitle: "5 kg", imageUrl: pic("Rice", "#E8D2A6"), unitMinor: 2450, wasUnitMinor: 2900, quantity: 2, lineMinor: 4900, maxQuantity: 40 }),
  bagLine(2, { title: "Sweet bananas sample", variantTitle: "1 bunch", imageUrl: pic("Banana", "#FFD23F"), unitMinor: 650, quantity: 3, lineMinor: 1950, maxQuantity: 4 }),
  bagLine(3, { title: "Fresh milk sample with a long name that wraps onto two lines", variantTitle: "1 litre", unitMinor: 480, quantity: 1, lineMinor: 480 }),
]

/** A button that opens this story's drawer (the header bag does it in the shop), and the drawer. */
function OpenDrawer() {
  const { openDrawer } = useBagUi()
  return (
    <>
      <Button variant="secondary" icon="bag" onClick={openDrawer}>
        Open bag
      </Button>
      <BagDrawer />
    </>
  )
}

/** The real providers over a bag held in memory (no API); the actions are made once so the bag keeps its changes. */
// sample charges: K7.50 in Port Moresby, K15.00 elsewhere, free from K100
const fees = { insideMinor: 750, outsideMinor: 1500, freeOverMinor: 10_000 }

function Shop({ bag, down, area = null }: { bag: Bag; down?: boolean; area?: DeliveryArea | null }) {
  const [actions] = useState(() => memoryActions(bag, { fail: down ? { ok: false, error: "unavailable", message: "" } : undefined }))
  return (
    <BagProviders initial={bag} actions={actions} area={area} fees={fees}>
      <OpenDrawer />
    </BagProviders>
  )
}

const meta = preview.meta({
  title: "Bag/BagDrawer",
  component: BagDrawer,
  tags: ["ai-generated"],
  // a story says `parameters: { shop: { bag, down, area } }`
  render: (_args, { parameters }) => <Shop bag={parameters.shop.bag} down={parameters.shop.down} area={parameters.shop.area} />,
  parameters: { shop: { bag: bagOf(lines) } },
})

/** No area yet: the one button asks for it; picking one turns it into "Checkout · total". */
export const WithLines = meta.story({
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bag" }))
    const drawer = await canvas.findByRole("dialog", { name: "Your bag (6)" })
    await expect(drawer.querySelectorAll("li")).toHaveLength(3)
    await userEvent.click(canvas.getByRole("button", { name: "Choose delivery area" }))
    await userEvent.click(canvas.getByRole("radio", { name: /Port Moresby/ }))
    await expect(canvas.getByRole("link", { name: /^Checkout · / })).toHaveAttribute("href", "/checkout")
  },
})

/** The area remembered on this browser: delivery and the total with it, straight away. */
export const AreaRemembered = meta.story({
  parameters: { shop: { bag: bagOf(lines), area: "png" } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bag" }))
    await canvas.findByRole("dialog", { name: "Your bag (6)" })
    // the drawer fades in: wait for it
    await waitFor(() => expect(canvas.getByText("Delivery to Rest of PNG")).toBeVisible(), { timeout: 3000 })
  },
})

/** Taking a line out from inside the drawer: the line goes and the title counts again. */
export const RemoveALine = meta.story({
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bag" }))
    await canvas.findByRole("dialog", { name: "Your bag (6)" })
    await userEvent.click(canvas.getAllByRole("button", { name: "Remove Fresh milk sample with a long name that wraps onto two lines from your bag" })[0])
    await waitFor(() => expect(canvas.getByRole("dialog", { name: "Your bag (5)" })).toBeInTheDocument(), { timeout: 3000 })
    await expect(canvas.queryByRole("link", { name: /^Fresh milk sample/ })).not.toBeInTheDocument()
  },
})

export const Empty = meta.story({
  parameters: { shop: { bag: bagOf([]) } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bag" }))
    await canvas.findByRole("dialog", { name: "Your bag (0)" })
    await expect(canvas.getByText("Your bag is empty")).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "Start shopping" })).toHaveAttribute("href", "/deals")
    await expect(canvas.queryByRole("link", { name: /Checkout/ })).not.toBeInTheDocument()
  },
})

/** The shop is down: every change is refused on its line, and the line stays. */
export const ShopDown = meta.story({
  parameters: { shop: { bag: bagOf(lines), down: true } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bag" }))
    await canvas.findByRole("dialog", { name: "Your bag (6)" })
    await userEvent.click(canvas.getAllByRole("button", { name: "Remove Fresh milk sample with a long name that wraps onto two lines from your bag" })[0])
    const milk = (await canvas.findAllByRole("listitem")).find((li) => li.textContent?.includes("Fresh milk"))
    await waitFor(() => expect(milk).toHaveTextContent("The shop is having trouble right now"), { timeout: 3000 })
  },
})

/** On a phone the drawer fills the width. */
export const Phone = meta.story({
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open bag" }))
    await canvas.findByRole("dialog", { name: "Your bag (6)" })
  },
})
