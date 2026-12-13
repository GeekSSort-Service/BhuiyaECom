import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import type { Bundle } from "./bundle"
import { BoughtTogether } from "./BoughtTogether"

const bundle = (over: Partial<Bundle> = {}): Bundle => ({
  id: "bnd_1", title: "Weekend rice and oil pack", badge: "Save 15%",
  parts: [
    { productId: "prod_1", variantId: "variant_1", quantity: 1, title: "Rice 5kg", variantTitle: "5 kg", handle: "rice-5kg", imageUrl: sampleImage("Rice", "#E8D2A6", 160), unitMinor: 3290, bundleUnitMinor: 2789, inStock: true },
    { productId: "prod_2", variantId: "variant_2", quantity: 2, title: "Cooking oil 2L", variantTitle: "", handle: "oil", imageUrl: null, unitMinor: 2490, bundleUnitMinor: 2111, inStock: true },
  ],
  originalMinor: 8270, totalMinor: 7011, savingMinor: 1259, savingPercent: 15, available: true,
  ...over,
})

// the button adds to the bag, so the section is shown inside the shop's bag providers
const meta = preview.meta({
  component: BoughtTogether,
  tags: ["ai-generated"],
  parameters: { layout: "padded" },
  args: { bundles: [bundle()], currencyCode: "pgk", currentProductId: "prod_1" },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <Story />
      </BagProviders>
    ),
  ],
})

/** The parts with a plus between, what the bundle costs against buying them apart, one button. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Frequently bought together" })).toBeVisible()
    await expect(canvas.getByText("This item")).toBeVisible()
    await expect(canvas.getByText(/You save K12\.59 \(15%\)/)).toBeVisible()
  },
})
/** One press puts every part in the bag; the button then says so and stays down. */
export const AddedToBag = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add bundle to bag" }))
    await expect(await canvas.findByRole("button", { name: "In your bag" })).toBeDisabled()
  },
})
/** A part has run out: the button says so and cannot be pressed. */
export const OutOfStock = meta.story({
  args: { bundles: [bundle({ available: false })] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Out of stock" })).toBeDisabled()
    await expect(canvas.getByText("One of these is out of stock right now.")).toBeVisible()
  },
})
/** Several bundles hold the product: each is titled. */
export const Several = meta.story({ args: { bundles: [bundle(), bundle({ id: "bnd_2", title: "Breakfast pack", badge: null })] } })
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
