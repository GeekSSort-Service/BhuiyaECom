// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { CardData } from "@/shop/catalogue/card"
import { ProductRail } from "./ProductRail"

const card = (n: number): CardData => ({
  id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000 * n, wasMinor: null,
  currencyCode: "usd", fromPrice: false, soldOut: false, variantId: `variant_${n}`,
})
const products = [card(1), card(2), card(3)]

/** jsdom has no layout: pretend the track is this wide inside and out. */
function layout(scrollWidth: number, clientWidth: number) {
  const proto = Element.prototype
  const restore = [Object.getOwnPropertyDescriptor(proto, "scrollWidth"), Object.getOwnPropertyDescriptor(proto, "clientWidth")]
  Object.defineProperty(proto, "scrollWidth", { configurable: true, get: () => scrollWidth })
  Object.defineProperty(proto, "clientWidth", { configurable: true, get: () => clientWidth })
  return () => {
    Object.defineProperty(proto, "scrollWidth", restore[0] as PropertyDescriptor)
    Object.defineProperty(proto, "clientWidth", restore[1] as PropertyDescriptor)
  }
}

describe("ProductRail", () => {
  let undo = () => {}
  afterEach(() => undo())

  it("shows nothing when there are no products", () => {
    const { container } = render(<ProductRail id="new" title="New this week" products={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("is a titled section with the products as a list named by the title, in order", () => {
    render(<ProductRail id="new" title="New this week" products={products} />)
    expect(screen.getByRole("heading", { level: 2, name: "New this week" })).toBeInTheDocument()
    const list = screen.getByRole("list", { name: "New this week" })
    expect(within(list).getAllByRole("article").map((a) => a.querySelector("h3")?.textContent)).toEqual(["Product 1", "Product 2", "Product 3"])
  })

  it("has a 'See all' link that says what it shows, only when given a place to go", () => {
    const { rerender } = render(<ProductRail id="new" title="New this week" products={products} />)
    expect(screen.queryByRole("link", { name: /see all/i })).toBeNull()
    rerender(<ProductRail id="new" title="New this week" products={products} seeAllHref="/search?q=new" />)
    expect(screen.getByRole("link", { name: "See all New this week" })).toHaveAttribute("href", "/search?q=new")
  })

  it("hides the scroll buttons when everything fits", () => {
    undo = layout(400, 400)
    render(<ProductRail id="new" title="New this week" products={products} />)
    expect(screen.queryByRole("button", { name: "Show more products" })).toBeNull()
  })

  it("shows labelled scroll buttons when the row is wider than the screen; back is off at the start", () => {
    undo = layout(1200, 400)
    render(<ProductRail id="new" title="New this week" products={products} />)
    const next = screen.getByRole("button", { name: "Show more products" })
    const prev = screen.getByRole("button", { name: "Show previous products" })
    expect(next).toHaveAttribute("aria-controls", "rail-new-track")
    expect(prev).toHaveAttribute("aria-disabled", "true")
    expect(next).not.toHaveAttribute("aria-disabled")
  })

  it("scrolls the row when 'more' is pressed", () => {
    undo = layout(1200, 400)
    const scrollTo = vi.fn()
    HTMLElement.prototype.scrollTo = scrollTo as unknown as HTMLElement["scrollTo"]
    render(<ProductRail id="new" title="New this week" products={products} />)
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Show more products" }))
    })
    expect(scrollTo).toHaveBeenCalled()
  })

  it("as a deal panel, shows the promo picture with its words and the category links", () => {
    render(
      <ProductRail
        id="deals"
        title="This week's deals"
        products={products}
        variant="deal"
        promo={{ image: "http://img.test/promo.jpg", alt: "Big savings on rice", href: "/category/rice" }}
        chips={[{ label: "Rice", href: "/category/rice" }, { label: "Oil", href: "/category/oil" }]}
      />,
    )
    const section = screen.getByRole("heading", { name: "This week's deals" }).closest("section") as HTMLElement
    expect(section).toHaveAttribute("data-variant", "deal")
    expect(within(section).getByRole("img", { name: "Big savings on rice" }).closest("a")).toHaveAttribute("href", "/category/rice")
    expect(within(section).getByRole("link", { name: "Oil" })).toHaveAttribute("href", "/category/oil")
  })
})
