import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ListHeader } from "./ListHeader"

const meta = preview.meta({
  title: "Catalogue/ListHeader",
  component: ListHeader,
  tags: ["ai-generated"],
  args: { title: "Deals", description: "Products with a lower price right now." },
})

/** The page's one h1 with a short description under it. */
export const WithDescription = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1, name: "Deals" })).toHaveAttribute("id", "content")
    await expect(canvas.getByText("Products with a lower price right now.")).toBeInTheDocument()
  },
})
/** A collection or brand with no description: only the h1. */
export const TitleOnly = meta.story({
  args: { title: "Sample Brand", description: null },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector(".list-intro")).toBeNull()
  },
})
/** A long title wraps balanced; a long description stops at a readable width. */
export const LongText = meta.story({
  args: {
    title: "Everything you need for a family dinner, from the market to your door",
    description: "A sample description that runs over several lines, to show how the text wraps under a long title and where the line length stops growing on a wide screen.",
  },
})
export const Phone = meta.story({ args: LongText.input.args, globals: { viewport: { value: "mobile2", isRotated: false } } })
