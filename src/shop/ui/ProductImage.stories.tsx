import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { sampleImage } from "@/shop/testing/fixtures"
import { ProductImage } from "./ProductImage"

const meta = preview.meta({
  title: "UI/ProductImage",
  component: ProductImage,
  args: { src: sampleImage("Milk", "#9CC8F0"), alt: "Milk sample" },
  decorators: [
    (Story) => (
      <div className="w-40">
        <Story />
      </div>
    ),
  ],
})

/** A picture: fixed size, lazy unless priority. */
export const WithPicture = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Milk sample" })).toHaveAttribute("loading", "lazy")
  },
})
export const Priority = meta.story({
  args: { src: sampleImage("Tea", "#2E7D32"), alt: "Tea sample", priority: true },
  play: async ({ canvas }) => {
    const picture = canvas.getByRole("img", { name: "Tea sample" })
    await expect(picture).not.toHaveAttribute("loading")
    await expect(picture).toHaveAttribute("fetchpriority", "high")
  },
})
/** The tinted frame with the drawn bag; hidden from screen readers. */
export const NoPicture = meta.story({
  args: { src: null, alt: "A product with no picture" },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("img")).toBeNull()
  },
})
