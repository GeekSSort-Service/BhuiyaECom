import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { card } from "@/shop/testing/fixtures"
import { shellProducts } from "@/shop/testing/shell-fixtures"
import { RECENT_KEY, readRecent, toRecent } from "./recent"
import { RecentlyViewed, RecordView } from "./RecentlyViewed"

// The connected rail reads this browser's storage (bx_recent): every story seeds or clears it first and cleans up after.
const seed = (n: number | null) => () => {
  if (n === null) localStorage.removeItem(RECENT_KEY)
  else localStorage.setItem(RECENT_KEY, JSON.stringify(shellProducts(n, 2).map(toRecent)))
  return () => localStorage.removeItem(RECENT_KEY)
}

const meta = preview.meta({
  title: "Shell/RecentlyViewed",
  component: RecentlyViewed,
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "desktop", isRotated: false } },
  beforeEach: seed(7),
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

/** Newest first, as product cards. */
export const WithHistory = meta.story({
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("list", { name: "Recently viewed" })).toBeVisible()
    await expect(canvas.getAllByRole("article")).toHaveLength(7)
  },
})

/** Nothing seen yet: it renders nothing. */
export const NothingSeen = meta.story({
  beforeEach: seed(null),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("section")).toBeNull()
  },
})

/** The product on the page the shopper is reading is left out. */
export const ExcludingTheCurrentProduct = meta.story({
  args: { exclude: "milk-sample-3" },
  play: async ({ canvas }) => {
    await canvas.findByRole("list", { name: "Recently viewed" })
    await expect(canvas.getAllByRole("article")).toHaveLength(6)
    await expect(canvas.queryByRole("link", { name: "Milk sample" })).toBeNull()
  },
})

/** Clear empties the stored list and the rail goes away. */
export const ClearedByTheShopper = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Clear recently viewed" }))
    await expect(readRecent(localStorage)).toEqual([])
    await expect(canvasElement.querySelector("section")).toBeNull()
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })

/** A product page mounts RecordView: it adds its product, and a rail on the same page updates. */
export const RecordsAProductView = meta.story({
  beforeEach: seed(null),
  render: (args) => (
    <>
      <RecentlyViewed {...args} />
      <RecordView product={toRecent(card(7, { title: "Seen 7" }))} />
    </>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: "Seen 7" })).toBeVisible()
    await expect(readRecent(localStorage).map((i) => i.handle)).toEqual(["product-7"])
  },
})
