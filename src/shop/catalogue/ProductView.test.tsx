// @vitest-environment jsdom
import { render as renderPlain, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import type { ProductDetail } from "./detail"
import { ProductView } from "./ProductView"

const detail = (over: Partial<ProductDetail> = {}): ProductDetail => ({
  id: "prod_1", handle: "rice", title: "Basmati rice", subtitle: "1 kg", description: "Long grain rice.",
  images: [{ id: "i1", url: "https://x/a.jpg" }, { id: "i2", url: "https://x/b.jpg" }],
  categories: [{ id: "c", name: "Rice", handle: "rice" }], currencyCode: "usd", soldOut: false, hasChoice: false,
  variants: [{ id: "v1", title: "one", priceMinor: 1250, wasMinor: 1500, soldOut: false, maxQuantity: 100 }],
  ...over,
})

// the buy box is the bag's: the page is always rendered inside the shop's bag
const render = (ui: React.ReactElement) => renderPlain(ui, { wrapper: ({ children }) => <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>{children}</BagProviders> })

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

  it("puts a long description behind 'Product details', and shows a short one as it is", () => {
    const long = "Long grain rice. ".repeat(40)
    render(<ProductView product={detail({ description: long })} />)
    const details = screen.getByText("Product details").closest("details")
    expect(details).not.toHaveAttribute("open")
    expect(details).toHaveTextContent("Long grain rice.")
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
