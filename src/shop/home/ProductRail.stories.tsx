import preview from "../../../.storybook/preview"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { cards, sampleImage } from "@/shop/testing/fixtures"
import { expect, waitFor } from "storybook/test"
import { ProductRail } from "./ProductRail"

const fresh = cards(8).map((c, i) => ({ ...c, imageUrl: sampleImage(`Item ${i + 1}`, "#FFBE3D") }))
const deals = cards(7, { wasMinor: 1400, priceMinor: 1000 })

// A rail holds product cards, and a card's add button is the bag's: always inside the shop's bag providers.
const meta = preview.meta({
  title: "Home/ProductRail",
  component: ProductRail,
  parameters: { layout: "fullscreen" },
  args: { id: "fresh", title: "Fresh this week", products: fresh, seeAllHref: "/search?q=fresh" },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <Story />
      </BagProviders>
    ),
  ],
})

export const Plain = meta.story()
export const WithoutSeeAll = meta.story({ args: { seeAllHref: null } })
/** A tinted panel, category links above the row and a tall promo picture beside it (wide screens only). */
export const Deal = meta.story({
  args: {
    id: "deal",
    variant: "deal",
    title: "This week's deals",
    products: deals,
    chips: [{ label: "All", href: "#deal-all", current: true }, { label: "Rice", href: "#deal-rice" }, { label: "Oil", href: "#deal-oil" }],
    promo: { image: sampleImage("Deals", "#FFBE3D", 480), alt: "Save on staples", href: "/search?q=staples" },
  },
})
export const DealWithoutLinkedPromo = meta.story({
  args: { ...Deal.input.args, promo: { image: sampleImage("Deals", "#FFBE3D", 480), alt: "Save on staples" } },
})
export const FewProducts = meta.story({ args: { products: fresh.slice(0, 2) } })
/** A box wide enough for the buttons (40rem) but narrower than the row: the row overflows, so the back/more buttons appear; back is off at the start, and "more" moves the row. */
export const Scrolls = meta.story({
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    const prev = await canvas.findByRole("button", { name: "Show previous products" })
    const next = canvas.getByRole("button", { name: "Show more products" })
    await expect(prev).toHaveAttribute("aria-disabled", "true")
    await expect(next).not.toHaveAttribute("aria-disabled")
    await userEvent.click(next)
    await waitFor(() => expect(canvas.getByRole("button", { name: "Show previous products" })).not.toHaveAttribute("aria-disabled"))
  },
})
export const OnPhone = meta.story({
  globals: { viewport: { value: "phone", isRotated: false } },
  parameters: { viewport: { options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" } } } },
})
/** No products: renders nothing at all. */
export const Empty = meta.story({ args: { products: [] } })
