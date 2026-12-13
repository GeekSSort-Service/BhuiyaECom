import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import type { Bundle } from "./bundle"
import { BundleCard } from "./BundleCard"

const bundle = (over: Partial<Bundle> = {}): Bundle => ({
  id: "bnd_1", title: "Weekend rice and oil pack", badge: "Save 15%",
  parts: [
    { productId: "prod_1", variantId: "variant_1", quantity: 1, title: "Rice 5kg", variantTitle: "5 kg", handle: "rice-5kg", imageUrl: sampleImage("Rice", "#E8D2A6", 160), unitMinor: 3290, bundleUnitMinor: 2789, inStock: true },
    { productId: "prod_2", variantId: "variant_2", quantity: 2, title: "Cooking oil 2L", variantTitle: "", handle: "oil", imageUrl: null, unitMinor: 2490, bundleUnitMinor: 2111, inStock: true },
  ],
  originalMinor: 8270, totalMinor: 7011, savingMinor: 1259, savingPercent: 15, available: true,
  ...over,
})

// the value packs page shows each pack on its own card, under the page's h1
const meta = preview.meta({
  title: "Bundles/BundleCard",
  component: BundleCard,
  tags: ["ai-generated"],
  parameters: { layout: "padded" },
  args: { bundle: bundle(), currencyCode: "pgk", headingLevel: 2 },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <div className="bundle-list packs-list">
          <Story />
        </div>
      </BagProviders>
    ),
  ],
})

/** A pack on the value packs page: its own h2, no "This item" mark. */
export const OnPacksPage = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Weekend rice and oil pack" })).toBeVisible()
    await expect(canvas.queryByText("This item")).toBeNull()
    await expect(canvas.getByRole("button", { name: "Add bundle to bag" })).toBeEnabled()
  },
})
/** One press puts the whole pack in the bag. */
export const AddedToBag = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add bundle to bag" }))
    await expect(await canvas.findByRole("button", { name: "In your bag" })).toBeDisabled()
  },
})
/** A part has run out. */
export const OutOfStock = meta.story({
  args: { bundle: bundle({ available: false, badge: null }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Out of stock" })).toBeDisabled()
  },
})
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
