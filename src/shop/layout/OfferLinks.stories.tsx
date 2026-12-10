import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { offerLinks } from "./offers"
import { OfferLinks } from "./OfferLinks"

const collections = [
  { title: "Christmas Table", handle: "christmas-table" },
  { title: "School Lunchbox", handle: "school-lunchbox" },
  { title: "Bulk & Save", handle: "bulk-save" },
]
const everything = offerLinks({ popular: true, packs: true, collections })
const at = (pathname: string) => ({ nextjs: { appDirectory: true, navigation: { pathname } } })

const meta = preview.meta({
  title: "Layout/OfferLinks",
  component: OfferLinks,
  tags: ["ai-generated"],
  args: { links: everything },
  parameters: { layout: "fullscreen", ...at("/") },
  decorators: [
    (Story) => (
      <div className="category-bar">
        <Story />
      </div>
    ),
  ],
})

/** Home: every offer page and the owner's collections, nothing marked. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "Offers" })).toBeVisible()
    await expect(canvas.getByRole("link", { name: "Deals" })).toHaveAttribute("href", "/deals")
    await expect(canvas.getByRole("link", { name: "Christmas Table" })).toHaveAttribute("href", "/collections/christmas-table")
    await expect(canvas.queryByRole("link", { current: "page" })).toBeNull()
  },
})
/** On New arrivals: that pill is filled and its icon becomes a tick. */
export const CurrentPage = meta.story({
  parameters: at("/new"),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "New arrivals" })).toHaveAttribute("aria-current", "page")
  },
})
/** On one of the owner's collections. */
export const CurrentCollection = meta.story({
  parameters: at("/collections/bulk-save"),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Bulk & Save" })).toHaveAttribute("aria-current", "page")
  },
})
/** Before the server ranks sales, with no pack and no collection: only the fixed links. */
export const FixedLinksOnly = meta.story({
  args: { links: offerLinks({ popular: false, packs: false, collections: [] }) },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("link").map((a) => a.textContent)).toEqual(["Deals", "New arrivals"])
  },
})
/** A phone: the row is wider than the screen and scrolls sideways. */
export const Phone = meta.story({
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>(".offer-chips")!
    await expect(row.scrollWidth).toBeGreaterThan(row.clientWidth)
  },
})
/** Nothing to show. */
export const Empty = meta.story({
  args: { links: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("navigation")).not.toBeInTheDocument()
  },
})
