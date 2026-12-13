import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { shellProducts } from "@/shop/testing/shell-fixtures"
import { RailTabs } from "./RailTabs"

// Best sellers / New / Offers: the product cards are the shop's, so the rail sits inside the bag providers.
const tabs = [
  { id: "best", label: "Best sellers", products: shellProducts(8, 0), seeAllHref: "#best" },
  { id: "new", label: "New", products: shellProducts(6, 4), seeAllHref: "#new" },
  { id: "offers", label: "Offers", products: shellProducts(5, 7).map((p) => ({ ...p, wasMinor: p.priceMinor + 300 })) },
]

const meta = preview.meta({
  title: "Shell/RailTabs",
  component: RailTabs,
  args: { id: "story-tabs", title: "Popular now", tabs },
  parameters: { layout: "fullscreen" },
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

export const Default = meta.story({
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Popular now" })).toBeVisible()
    await expect(canvas.getByRole("tab", { name: "Best sellers" })).toHaveAttribute("aria-selected", "true")
    await expect(canvas.getByRole("link", { name: "See all Best sellers" })).toHaveAttribute("href", "#best")
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })

/** A click chooses a tab; See all follows it, and the Offers tab has nowhere to go. */
export const SwitchTab = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "New" }))
    await expect(canvas.getByRole("tab", { name: "New" })).toHaveAttribute("aria-selected", "true")
    await expect(canvas.getByRole("tabpanel")).toHaveAccessibleName("New")
    await expect(canvas.getByRole("link", { name: "See all New" })).toHaveAttribute("href", "#new")
    await userEvent.click(canvas.getByRole("tab", { name: "Offers" }))
    await expect(canvas.queryByRole("link", { name: /^See all/ })).toBeNull()
  },
})

/** One Tab stop; arrows move and wrap, Home and End jump, and the choice follows the focus. */
export const KeyboardTabs = meta.story({
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("tab", { name: "Best sellers" }).focus()
    await userEvent.keyboard("{ArrowRight}")
    await expect(canvas.getByRole("tab", { name: "New" })).toHaveFocus()
    await expect(canvas.getByRole("tab", { name: "New" })).toHaveAttribute("aria-selected", "true")
    await userEvent.keyboard("{End}")
    await expect(canvas.getByRole("tab", { name: "Offers" })).toHaveFocus()
    await userEvent.keyboard("{ArrowRight}")
    await expect(canvas.getByRole("tab", { name: "Best sellers" })).toHaveFocus()
    await userEvent.keyboard("{ArrowLeft}")
    await expect(canvas.getByRole("tab", { name: "Offers" })).toHaveFocus()
    await userEvent.keyboard("{Home}")
    await expect(canvas.getByRole("tab", { name: "Best sellers" })).toHaveAttribute("aria-selected", "true")
  },
})

/** A tab with no products is left out. */
export const EmptyTabLeftOut = meta.story({
  args: { tabs: [...tabs.slice(0, 2), { id: "empty", label: "Empty", products: [] }] },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Best sellers", "New"])
  },
})
