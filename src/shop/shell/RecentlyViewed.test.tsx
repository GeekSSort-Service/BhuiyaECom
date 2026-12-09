// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it } from "vitest"
import { card } from "@/shop/testing/fixtures"
import { readRecent, recordRecent, toRecent } from "./recent"
import { RecentlyViewed, RecordView } from "./RecentlyViewed"

afterEach(() => localStorage.clear())

const seen = (...ns: number[]) => ns.forEach((n) => recordRecent(toRecent(card(n, { title: `Seen ${n}` })), localStorage))

describe("RecentlyViewed", () => {
  it("shows nothing while the shopper has seen nothing", () => {
    const { container } = render(<RecentlyViewed />)
    expect(container).toBeEmptyDOMElement()
  })

  it("lists what was seen, newest first, as product cards linking to the product", () => {
    seen(1, 2)
    render(<RecentlyViewed />)
    const list = screen.getByRole("list", { name: "Recently viewed" })
    // each card's title link (a card may hold other links, such as "Choose options")
    const links = within(list).getAllByRole("article").map((card) => card.querySelector("h3 a") as HTMLAnchorElement)
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Seen 2", "/product/product-2"],
      ["Seen 1", "/product/product-1"],
    ])
  })

  it("leaves out the product on the page the shopper is reading", () => {
    seen(1, 2)
    render(<RecentlyViewed exclude="product-2" />)
    expect(within(screen.getByRole("list", { name: "Recently viewed" })).getAllByRole("article")).toHaveLength(1)
  })

  it("can be cleared by the shopper, and then disappears", async () => {
    seen(1)
    const { container } = render(<RecentlyViewed />)
    await userEvent.click(screen.getByRole("button", { name: "Clear recently viewed" }))
    expect(readRecent(localStorage)).toEqual([])
    expect(container).toBeEmptyDOMElement()
  })

  it("records a product page when its island mounts, and a list on the same page updates", () => {
    render(
      <>
        <RecentlyViewed />
        <RecordView product={card(7, { title: "Seen 7" })} />
      </>,
    )
    expect(readRecent(localStorage).map((i) => i.handle)).toEqual(["product-7"])
    expect(screen.getByRole("link", { name: "Seen 7" })).toBeInTheDocument()
  })
})
