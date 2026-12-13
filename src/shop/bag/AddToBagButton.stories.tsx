import { useState, type ReactNode } from "react"
import { expect, userEvent, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { AddToBagButton } from "./AddToBagButton"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

/** The shop's bag providers around a bag held in memory (no API). The actions are made once, so the bag keeps its changes. */
function Shop({ bag, fail, children }: { bag: Bag; fail?: NonNullable<Parameters<typeof memoryActions>[1]>["fail"]; children: ReactNode }) {
  const [actions] = useState(() => memoryActions(bag, { fail }))
  return (
    <BagProviders initial={bag} actions={actions}>
      <div className="w-60">{children}</div>
    </BagProviders>
  )
}

const meta = preview.meta({
  title: "Bag/AddToBagButton",
  component: AddToBagButton,
  args: { variantId: "variant_7", title: "Rice" },
  // a story may say `parameters: { shop: { bag, fail } }` for the bag it starts with, or to make every change fail
  decorators: [
    (Story, { parameters }) => (
      <Shop bag={parameters.shop?.bag ?? bagOf([])} fail={parameters.shop?.fail}>
        <Story />
      </Shop>
    ),
  ],
})

/** Add: the control becomes that line's stepper and the focus moves to "One more". */
export const Ready = meta.story({
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add to bag: Rice" }))
    await expect(await canvas.findByRole("textbox", { name: "Quantity of Rice" })).toHaveValue("1")
    await expect(canvas.getByRole("button", { name: "One more Rice" })).toHaveFocus()
  },
})

/** Already in the bag: taps show at once, the bag hears the last number after a pause. */
export const InBag = meta.story({
  args: { variantId: "variant_1" },
  parameters: { shop: { bag: bagOf([bagLine(1, { title: "Rice", quantity: 2, lineMinor: 2000, maxQuantity: 40 })]) } },
  play: async ({ canvas }) => {
    const more = canvas.getByRole("button", { name: "One more Rice" })
    await userEvent.click(more)
    await userEvent.click(more)
    await expect(canvas.getByRole("textbox", { name: "Quantity of Rice" })).toHaveValue("4")
    // once the bag has answered, the number stays
    await waitFor(() => expect(canvas.getByRole("group", { name: "Quantity of Rice" })).not.toHaveAttribute("aria-busy"), { timeout: 3000 })
    await expect(canvas.getByRole("textbox", { name: "Quantity of Rice" })).toHaveValue("4")
  },
})

/** At one the minus takes the item out and the button is "Add to bag" again. */
export const RemoveAtOne = meta.story({
  args: { variantId: "variant_1" },
  parameters: { shop: { bag: bagOf([bagLine(1, { title: "Rice" })]) } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove Rice from your bag" }))
    await expect(await canvas.findByRole("button", { name: "Add to bag: Rice" }, { timeout: 3000 })).toBeInTheDocument()
  },
})

/** The shop refuses: the words show beside this control only. */
export const Refused = meta.story({
  parameters: { shop: { fail: { ok: false, error: "out_of_stock", message: "" } } },
  decorators: [
    (Story) => (
      <>
        <Story />
        <div className="mt-3">
          <AddToBagButton variantId="variant_2" title="Tea" />
        </div>
      </>
    ),
  ],
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add to bag: Rice" }))
    await waitFor(() => expect(canvas.getByRole("button", { name: "Add to bag: Rice" }).parentElement).toHaveTextContent("out of stock"))
    await expect(canvas.getByRole("button", { name: "Add to bag: Tea" }).parentElement).not.toHaveTextContent("out of stock")
  },
})

export const SoldOut = meta.story({
  args: { soldOut: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /sold out/i })).toBeDisabled()
  },
})

/** No single item to add (several options): a link to the product page. */
export const SeveralOptions = meta.story({
  args: { variantId: null, chooseHref: "/product/rice" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Choose options: Rice" })).toHaveAttribute("href", "/product/rice")
  },
})

/** The product page's buy box: the larger control. */
export const Large = meta.story({ args: { size: "lg" } })
