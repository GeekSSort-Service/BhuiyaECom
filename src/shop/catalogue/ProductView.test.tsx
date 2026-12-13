// @vitest-environment jsdom
import { render as renderPlain, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import type { ProductDetail } from "./detail"
import { cards } from "@/shop/testing/fixtures"
import { readPageDetails } from "./pageDetails"
import { toReviewPage, type StoreReviewPage } from "@/shop/reviews/review"
import { ProductView } from "./ProductView"

// every product page this browser opens is remembered (the recently viewed rail): each test starts with an empty memory
beforeEach(() => localStorage.clear())

const detail = (over: Partial<ProductDetail> = {}): ProductDetail => ({
  id: "prod_1", handle: "rice", sku: null, about: readPageDetails(undefined), title: "Basmati rice", subtitle: "1 kg", description: "Long grain rice.",
  images: [{ id: "i1", url: "https://x/a.jpg" }, { id: "i2", url: "https://x/b.jpg" }],
  categories: [{ id: "c", name: "Rice", handle: "rice" }], currencyCode: "usd", soldOut: false, hasChoice: false,
  variants: [{ id: "v1", title: "one", priceMinor: 1250, wasMinor: 1500, soldOut: false, maxQuantity: 100 }],
  ...over,
})

// the buy box is the bag's: the page is always rendered inside the shop's bag
const render = (ui: React.ReactElement) => renderPlain(ui, { wrapper: ({ children }) => <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>{children}</BagProviders> })

const rich = () =>
  detail({
    sku: "RC-5",
    about: readPageDetails({
      kc_highlights: "Cooks in 12 minutes\nLong grain | Each grain stays separate.",
      kc_who: "Families who cook every day",
      kc_how_to_use: "Rinse twice.\nBoil for 12 minutes.",
      kc_ingredients: "Rice\nVitamin B1: keeps the rice nourishing",
      kc_warnings: "May contain traces of nuts",
      kc_net_qty: "5 kg", kc_origin: "Papua New Guinea", kc_importer: "Bhuiya Group", kc_batch: "B-26-12",
      kc_faq: [{ q: "Is it washed?", a: "Yes, twice." }],
    }),
  })

const reviewed = toReviewPage({
  reviews: [{ id: "rev_1", name: "Ana K", rating: 5, title: "Lovely", body: "Cooks well.", images: [], helpful: 0, verified: true, reply: null, created_at: "2026-12-01T03:00:00Z" }],
  count: 12,
  summary: { average: 4.3, count: 12, histogram: { "1": 0, "2": 1, "3": 2, "4": 3, "5": 6 }, photos: 0 },
  photos: [],
} satisfies StoreReviewPage)

describe("ProductView, recently viewed", () => {
  it("remembers the products the shopper opened, and shows the earlier ones (never the one being read) on the next", async () => {
    localStorage.clear()
    const first = render(<ProductView product={detail({ id: "prod_1", handle: "rice", title: "Basmati rice" })} />)
    expect(screen.queryByRole("heading", { level: 2, name: "Recently viewed" })).not.toBeInTheDocument() // only itself so far
    first.unmount()
    render(<ProductView product={detail({ id: "prod_2", handle: "oil", title: "Cooking oil" })} />)
    const rail = await screen.findByRole("heading", { level: 2, name: "Recently viewed" })
    const section = rail.closest("section")!
    for (const link of within(section).getAllByRole("link", { name: /Basmati rice/ })) expect(link).toHaveAttribute("href", "/product/rice") // a card links by its picture and its name
    expect(within(section).queryByRole("link", { name: /Cooking oil/ })).not.toBeInTheDocument()
    localStorage.clear()
  })
})

describe("ProductView, on a phone", () => {
  it("has the sticky Add to bag bar ready: it draws itself only after the buy box has scrolled past (never in a test without scrolling)", () => {
    render(<ProductView product={detail({ title: "Basmati rice" })} />)
    expect(screen.queryByRole("region", { name: "Buy Basmati rice" })).not.toBeInTheDocument()
  })
})

describe("ProductView, bundles", () => {
  const bundles = [{ id: "bnd_1", title: "Weekend pack", badge: null, parts: [{ productId: "prod_1", variantId: "v1", quantity: 1, title: "Basmati rice", variantTitle: "", handle: "rice", imageUrl: null, unitMinor: 1000, bundleUnitMinor: 900, inStock: true }], originalMinor: 1000, totalMinor: 900, savingMinor: 100, savingPercent: 10, available: true }]

  it("shows 'Frequently bought together' between the buy box and the details when bundles hold this product", () => {
    render(<ProductView product={detail()} bundles={bundles} />)
    expect(screen.getByRole("heading", { level: 2, name: "Frequently bought together" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add bundle to bag" })).toBeInTheDocument()
  })

  it("leaves it out when there are none", () => {
    render(<ProductView product={detail()} bundles={[]} />)
    expect(screen.queryByRole("heading", { name: "Frequently bought together" })).not.toBeInTheDocument()
  })
})

describe("ProductView, the reviews", () => {
  it("puts the stars and count under the name as a link to the reviews, and the reviews section further down", () => {
    render(<ProductView product={detail()} reviews={reviewed} />)
    expect(screen.getByRole("link", { name: /4.3 out of 5 from 12 reviews/ })).toHaveAttribute("href", "#product-reviews")
    expect(screen.getByRole("heading", { level: 2, name: "Customer reviews" })).toBeInTheDocument()
  })

  it("adds the reviews to the jump list", () => {
    render(<ProductView product={detail()} reviews={reviewed} />)
    const nav = screen.getByRole("navigation", { name: "On this page" })
    expect(within(nav).getByRole("link", { name: "Customer reviews" })).toHaveAttribute("href", "#product-reviews")
  })

  it("shows the reviews section with its invitation even before the first review, but no stars under the name", () => {
    render(<ProductView product={detail()} reviews={toReviewPage(null)} />)
    expect(screen.getByText(/be the first to say what you think/i)).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /out of 5/ })).not.toBeInTheDocument()
  })

  it("leaves reviews out entirely when the page has none to give (they could not be read)", () => {
    render(<ProductView product={detail()} />)
    expect(screen.queryByRole("heading", { name: "Customer reviews" })).not.toBeInTheDocument()
  })
})

describe("ProductView, the ribbon", () => {
  it("hangs the biggest saving on the picture, and nothing when nothing is reduced", () => {
    const { rerender } = render(<ProductView product={detail()} />)
    expect(screen.getByText("$2.50 off")).toHaveAttribute("aria-hidden", "true")
    rerender(<ProductView product={detail({ variants: [{ id: "v1", title: "one", priceMinor: 1250, wasMinor: null, soldOut: false, maxQuantity: 9 }] })} />)
    expect(screen.queryByText(/ off$/)).not.toBeInTheDocument()
  })
})

describe("ProductView, the owner's page details", () => {
  it("lists the highlights, who it is for and how to use it under 'About this product'", () => {
    render(<ProductView product={rich()} />)
    const about = screen.getByRole("heading", { level: 2, name: "About this product" }).closest("section") as HTMLElement
    expect(within(about).getByText("Cooks in 12 minutes")).toBeInTheDocument()
    expect(within(about).getByText("Long grain")).toBeInTheDocument()
    expect(within(about).getByText("Each grain stays separate.")).toBeInTheDocument()
    expect(within(about).getByRole("heading", { level: 3, name: "Who it is for" })).toBeInTheDocument()
    expect(within(about).getAllByRole("listitem").map((li) => li.textContent)).toContain("Boil for 12 minutes.")
  })

  it("shows the ingredients, the facts and the warning under 'Product details'", () => {
    render(<ProductView product={rich()} />)
    const facts = screen.getByRole("heading", { level: 2, name: "Product details" }).closest("section") as HTMLElement
    expect(within(facts).getByText("Vitamin B1")).toBeInTheDocument()
    expect(within(facts).getByText("keeps the rice nourishing")).toBeInTheDocument()
    for (const [name, value] of [["Pack size", "5 kg"], ["Made in", "Papua New Guinea"], ["Importer", "Bhuiya Group"], ["Batch", "B-26-12"], ["Product code", "RC-5"]]) {
      expect(within(facts).getByText(name)).toBeInTheDocument()
      expect(within(facts).getByText(value)).toBeInTheDocument()
    }
    expect(within(facts).getByRole("note")).toHaveTextContent("May contain traces of nuts")
  })

  it("answers questions behind native disclosures: the question is the button, the answer opens under it", async () => {
    render(<ProductView product={rich()} />)
    const section = screen.getByRole("heading", { level: 2, name: "Questions and answers" }).closest("section") as HTMLElement
    const question = within(section).getByText("Is it washed?")
    expect(question.closest("details")).not.toHaveAttribute("open")
    expect(within(section).getByText("Yes, twice.")).not.toBeVisible()
  })

  it("offers a jump list to the parts that exist, and none when there is only one part", () => {
    const { rerender } = render(<ProductView product={rich()} />)
    const nav = screen.getByRole("navigation", { name: "On this page" })
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["About this product", "Product details", "Questions and answers"])
    expect(within(nav).getByRole("link", { name: "Questions and answers" })).toHaveAttribute("href", "#product-questions")
    // the words only, no category and no facts: one part, so nothing to jump between
    rerender(<ProductView product={detail({ categories: [] })} />)
    expect(screen.queryByRole("navigation", { name: "On this page" })).not.toBeInTheDocument()
  })
})

describe("ProductView, the rest of the page", () => {
  it("links the product's category above its name", () => {
    render(<ProductView product={detail()} />)
    const chip = screen.getAllByRole("link", { name: "Rice" }).find((a) => a.classList.contains("product-category"))
    expect(chip).toHaveAttribute("href", "/category/rice")
  })

  it("promises delivery, fresh products and cash on delivery beside the buy box", () => {
    render(<ProductView product={detail()} />)
    const list = screen.getByRole("list", { name: "Why shop with us" })
    expect(within(list).getAllByRole("listitem")).toHaveLength(3)
    expect(within(list).getByText("Pay when it arrives")).toBeInTheDocument()
  })

  it("puts the words under 'About this product' and the facts in a details list", () => {
    render(<ProductView product={detail({ hasChoice: true, variants: [
      { id: "v1", title: "1 kg", priceMinor: 1000, wasMinor: null, soldOut: false, maxQuantity: 9 },
      { id: "v2", title: "5 kg", priceMinor: 4000, wasMinor: null, soldOut: false, maxQuantity: 9 },
    ] })} />)
    expect(screen.getByRole("heading", { level: 2, name: "About this product" })).toBeInTheDocument()
    const facts = screen.getByRole("heading", { level: 2, name: "Product details" }).closest("section") as HTMLElement
    expect(within(facts).getByText("Category")).toBeInTheDocument()
    expect(within(facts).getByText("1 kg, 5 kg")).toBeInTheDocument()
  })

  it("shows more from the same category when there are some", () => {
    const { rerender } = render(<ProductView product={detail()} related={cards(3)} />)
    expect(screen.getByRole("heading", { level: 2, name: "More from Rice" })).toBeInTheDocument()
    expect(screen.getByText("Product 2")).toBeInTheDocument()
    rerender(<ProductView product={detail()} />)
    expect(screen.queryByRole("heading", { name: /More from/ })).not.toBeInTheDocument()
  })
})

describe("ProductView", () => {
  it("has the product's name as the page's one h1, the skip-link target, with the subtitle and description", () => {
    render(<ProductView product={detail()} />)
    expect(screen.getByRole("heading", { level: 1, name: "Basmati rice" })).toHaveAttribute("id", "content")
    expect(screen.getByText("1 kg")).toBeInTheDocument()
    expect(screen.getByText("Long grain rice.")).toBeInTheDocument()
  })

  it("shows every picture with the product's name as its text, the first at high priority and the rest lazily", () => {
    render(<ProductView product={detail()} />)
    const pictures = screen.getAllByRole("img")
    expect(pictures).toHaveLength(2)
    expect(pictures[0]).toHaveAttribute("alt", "Basmati rice")
    expect(pictures[0]).toHaveAttribute("fetchpriority", "high")
    expect(pictures[0]).not.toHaveAttribute("loading")
    expect(pictures[1]).toHaveAttribute("loading", "lazy")
  })

  it("names the pictures and lets the keyboard scroll them when there are several (they swipe sideways on a phone)", () => {
    const { rerender } = render(<ProductView product={detail()} />)
    const gallery = screen.getByRole("group", { name: "Pictures of Basmati rice" })
    expect(gallery).toHaveAttribute("tabindex", "0")
    rerender(<ProductView product={detail({ images: [{ id: "i1", url: "https://x/a.jpg" }] })} />)
    expect(screen.queryByRole("group", { name: "Pictures of Basmati rice" })).not.toBeInTheDocument()
  })

  it("says 'In stock' in words when it can be bought, and not when it is sold out", () => {
    const { rerender } = render(<ProductView product={detail()} />)
    expect(screen.getByText("In stock")).toBeInTheDocument()
    rerender(<ProductView product={detail({ soldOut: true })} />)
    expect(screen.queryByText("In stock")).not.toBeInTheDocument()
  })

  it("keeps the layout when there is no picture", () => {
    const { container } = render(<ProductView product={detail({ images: [] })} />)
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(container.querySelector(".media")).toBeInTheDocument()
  })

  it("shows the price with the old price named for a screen reader", () => {
    render(<ProductView product={detail()} />)
    expect(screen.getByText(/12\.50/)).toBeInTheDocument()
    expect(screen.getByText(/Was .*15\.00/)).toBeInTheDocument()
  })

  it("says 'Sold out' in words when nothing can be bought", () => {
    render(<ProductView product={detail({ soldOut: true, variants: [{ id: "v1", title: "one", priceMinor: 1250, wasMinor: null, soldOut: true, maxQuantity: 0 }] })} />)
    expect(screen.getByText("Sold out", { selector: ".stock" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /sold out/i })).toBeDisabled()
  })

  it("offers the variants as a choice with their own prices only when there is one (the buy box)", () => {
    const { rerender } = render(<ProductView product={detail()} />)
    expect(screen.queryByRole("group", { name: "Choose an option" })).not.toBeInTheDocument()
    rerender(<ProductView product={detail({ hasChoice: true, variants: [
      { id: "a", title: "1 kg", priceMinor: 1000, wasMinor: null, soldOut: false, maxQuantity: 5 },
      { id: "b", title: "5 kg", priceMinor: 4500, wasMinor: null, soldOut: true, maxQuantity: 0 },
    ] })} />)
    const options = screen.getByRole("group", { name: "Choose an option" })
    expect(within(options).getAllByRole("radio")).toHaveLength(2)
    expect(within(options).getByRole("radio", { name: /5 kg.*sold out/i })).toBeDisabled()
  })

  it("shows a long description in full under 'About this product' (it sits below the buy box, so nothing is folded away)", () => {
    const long = "Long grain rice. ".repeat(40)
    render(<ProductView product={detail({ description: long })} />)
    const about = screen.getByRole("heading", { level: 2, name: "About this product" }).closest("section") as HTMLElement
    expect(about.textContent?.length).toBeGreaterThan(600)
    expect(about.querySelector("details")).toBeNull()
  })

  it("shows the way back: a trail of the shop and the categories", () => {
    render(<ProductView product={detail()} />)
    const trail = screen.getByRole("navigation", { name: "You are here" })
    expect(within(trail).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/")
    expect(within(trail).getByRole("link", { name: "Rice" })).toHaveAttribute("href", "/category/rice")
  })

  it("ends the trail with the product itself, marked as the current page", () => {
    render(<ProductView product={detail()} />)
    const trail = screen.getByRole("navigation", { name: "You are here" })
    const steps = within(trail).getAllByRole("listitem")
    expect(steps.at(-1)).toHaveTextContent("Basmati rice")
    expect(within(trail).getByRole("link", { name: "Basmati rice" })).toHaveAttribute("aria-current", "page")
  })

  it("leaves out the description and the subtitle when there are none", () => {
    render(<ProductView product={detail({ description: null, subtitle: null })} />)
    expect(screen.queryByText("Long grain rice.")).not.toBeInTheDocument()
  })
})
