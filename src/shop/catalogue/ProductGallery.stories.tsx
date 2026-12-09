import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { sampleImage } from "@/shop/testing/fixtures"
import { ProductGallery } from "./ProductGallery"

const pictures = [
  { id: "g1", url: sampleImage("Front", "#E8D2A6", 800) },
  { id: "g2", url: sampleImage("Back", "#FFBE3D", 800) },
  { id: "g3", url: sampleImage("Label", "#9CC8F0", 800) },
  { id: "g4", url: sampleImage("Inside", "#2E7D32", 800) },
]

const meta = preview.meta({
  title: "Catalogue/ProductGallery",
  component: ProductGallery,
  args: { title: "Rice sample", images: pictures },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
})

/** Several pictures: a focusable row (arrows, Home, End), one thumbnail button per picture. */
export const Several = meta.story({
  play: async ({ canvas, userEvent }) => {
    const thumbs = canvas.getAllByRole("button", { name: /^Show picture/ })
    await expect(thumbs).toHaveLength(4)
    await expect(thumbs[0]).toHaveAttribute("aria-current", "true")
    await userEvent.click(canvas.getByRole("button", { name: "Show picture 3 of 4" }))
    await expect(canvas.getByRole("button", { name: "Show picture 3 of 4" })).toHaveAttribute("aria-current", "true")
    await expect(canvas.getByRole("status")).toHaveTextContent("Picture 3 of 4")
  },
})
export const Keyboard = meta.story({
  play: async ({ canvas, userEvent }) => {
    const row = canvas.getByRole("group", { name: "Pictures of Rice sample" })
    row.focus()
    await userEvent.keyboard("{End}")
    await expect(canvas.getByRole("button", { name: "Show picture 4 of 4" })).toHaveAttribute("aria-current", "true")
    await userEvent.keyboard("{ArrowLeft}")
    await expect(canvas.getByRole("button", { name: "Show picture 3 of 4" })).toHaveAttribute("aria-current", "true")
  },
})
export const OnePicture = meta.story({ args: { title: "Tea sample", images: pictures.slice(0, 1) } })
export const NoPicture = meta.story({ args: { title: "Salt sample", images: [] } })
export const SoldOut = meta.story({ args: { title: "Bread sample", soldOut: true } })
