import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Skeleton } from "./Skeleton"

// Skeletons are direct children of whatever list or grid holds them; they are hidden from screen readers.
const meta = preview.meta({
  title: "UI/Skeleton",
  component: Skeleton,
  args: { shape: "card" },
})

export const Card = meta.story({
  decorators: [
    (Story) => (
      <div className="w-48">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[data-shape=card]")).toHaveAttribute("aria-hidden", "true")
  },
})
export const Cards = meta.story({
  args: { shape: "card", count: 3 },
  decorators: [
    (Story) => (
      <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2.5">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll("[data-shape=card]")).toHaveLength(3)
  },
})
/** Lines run full, 11/12 and 2/3 wide in turn, so three read as a paragraph. */
export const Lines = meta.story({
  args: { shape: "line", count: 3 },
  decorators: [
    (Story) => (
      <div className="w-full max-w-md">
        <Story />
      </div>
    ),
  ],
})
export const Block = meta.story({
  args: { shape: "block" },
  decorators: [
    (Story) => (
      <div className="w-full max-w-xl">
        <Story />
      </div>
    ),
  ],
})
