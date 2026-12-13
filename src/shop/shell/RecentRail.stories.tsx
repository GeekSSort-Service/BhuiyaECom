import { useState } from "react"
import preview from "../../../.storybook/preview"
import { expect, fn } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { shellProducts } from "@/shop/testing/shell-fixtures"
import { toRecent } from "./recent"
import { RecentRail } from "./RecentlyViewed"

// The rail itself, from a given list (no storage). The connected one is RecentlyViewed.
const items = shellProducts(7, 2).map(toRecent)

const meta = preview.meta({
  title: "Shell/RecentRail",
  component: RecentRail,
  args: { id: "story-recent", items },
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "desktop", isRotated: false } },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <div className="mx-auto max-w-(--page-max) px-(--gutter) py-6">
          <Story />
        </div>
      </BagProviders>
    ),
  ],
})

/** Without a Clear button when nothing is passed to clear with. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Recently viewed" })).toBeVisible()
    await expect(canvas.queryByRole("button", { name: "Clear recently viewed" })).toBeNull()
  },
})

export const WithClear = meta.story({
  args: { onClear: fn() },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Clear recently viewed" }))
    await expect(args.onClear).toHaveBeenCalledOnce()
  },
})

/** Clear empties the list and the rail renders nothing, as in the gallery's demo. */
export const ClearedByTheShopper = meta.story({
  render: function Render(args) {
    const [list, setList] = useState(args.items)
    return <RecentRail {...args} items={list} onClear={() => setList([])} />
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expect(canvas.getAllByRole("article")).toHaveLength(7)
    await userEvent.click(canvas.getByRole("button", { name: "Clear recently viewed" }))
    await expect(canvasElement.querySelector("section")).toBeNull()
  },
})

/** With nothing seen it renders nothing, so the page never has a hole. */
export const Empty = meta.story({
  args: { items: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("section")).toBeNull()
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
