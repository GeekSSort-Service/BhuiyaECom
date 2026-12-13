import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { sampleImage } from "@/shop/testing/fixtures"
import { Badge } from "./Badge"
import { DiscountFlag } from "./DiscountFlag"
import { ProductImage } from "./ProductImage"

const meta = preview.meta({
  title: "UI/DiscountFlag",
  component: DiscountFlag,
  args: { text: "K5 OFF" },
})

export const Amount = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("K5 OFF")).toBeVisible()
  },
})
export const Percent = meta.story({ args: { text: "20% OFF" } })
/** The flag hangs from the picture's top edge; a badge sits at the other corner. */
export const OnPicture = meta.story({
  render: (args) => (
    <div className="relative w-44">
      <ProductImage src={sampleImage("Banana", "#FFD23F")} alt="Banana sample" />
      <DiscountFlag {...args} className="absolute top-0 start-3" />
      <Badge tone="new" className="absolute top-2 end-2" />
    </div>
  ),
})
export const OnPictureWithMostPicked = meta.story({
  name: "On picture with most picked",
  args: { text: "20% OFF" },
  render: (args) => (
    <div className="relative w-44">
      <ProductImage src={sampleImage("Rice", "#E8D2A6")} alt="Rice sample" />
      <DiscountFlag {...args} className="absolute top-0 start-3" />
      <Badge tone="most-picked" className="absolute top-2 end-2" />
    </div>
  ),
})
