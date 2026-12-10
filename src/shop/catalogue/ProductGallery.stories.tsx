import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { sampleImage } from "@/shop/testing/fixtures"
import { ProductGallery } from "./ProductGallery"

const pictures = [
  { id: "g1", url: sampleImage("Front", "#E8D2A6", 800) },
  { id: "g2", url: sampleImage("Back", "#FFD97A", 800) },
  { id: "g3", url: sampleImage("Label", "#9CC8F0", 800) },
  { id: "g4", url: sampleImage("Inside", "#2E7D4F", 800) },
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

/** The saving hangs on the picture as a ribbon; the enlarge button sits in the corner. */
export const WithRibbon = meta.story({
  args: { flag: <span className="absolute start-4 top-0 bg-sale px-2 pt-1.5 pb-3 text-xs font-extrabold text-white uppercase">K1 off</span> },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("K1 off")).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Enlarge picture" })).toBeVisible()
  },
})
/** Enlarge opens the picture large in a modal dialog named after the product; Close returns to the page. */
export const Enlarged = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Enlarge picture" }))
    const dialog = await canvas.findByRole("dialog", { name: "Rice sample, enlarged" })
    await expect(dialog).toBeVisible()
    await userEvent.click(canvas.getByRole("button", { name: "Close" }))
    await expect(canvas.queryByRole("dialog")).not.toBeInTheDocument()
  },
})
