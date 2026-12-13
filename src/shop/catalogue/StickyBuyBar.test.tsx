// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { detail } from "@/shop/testing/fixtures"
import { StickyBuyBar } from "./StickyBuyBar"

// jsdom has no IntersectionObserver: this one lets a test say where the buy box is
let report: (entry: { isIntersecting: boolean; top: number }) => void = () => {}
class FakeObserver {
  constructor(private callback: IntersectionObserverCallback) {
    report = ({ isIntersecting, top }) => this.callback([{ isIntersecting, boundingClientRect: { top } } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
  }
  observe() {}
  disconnect() {}
  unobserve() {}
}

const withBuyBox = () => {
  const box = document.createElement("div")
  box.id = "product-buy"
  document.body.appendChild(box)
}

describe("StickyBuyBar", () => {
  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", FakeObserver)
    withBuyBox()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.getElementById("product-buy")?.remove()
  })

  it("is not there while the buy box is in view", () => {
    render(<StickyBuyBar product={detail({ title: "Basmati rice" })} />)
    expect(screen.queryByRole("region", { name: "Buy Basmati rice" })).not.toBeInTheDocument()
    act(() => report({ isIntersecting: true, top: 200 }))
    expect(screen.queryByRole("region", { name: "Buy Basmati rice" })).not.toBeInTheDocument()
  })

  it("is not there before the buy box is reached either: only once the shopper has scrolled past it", () => {
    render(<StickyBuyBar product={detail({ title: "Basmati rice" })} />)
    act(() => report({ isIntersecting: false, top: 900 })) // below the window
    expect(screen.queryByRole("region", { name: "Buy Basmati rice" })).not.toBeInTheDocument()
  })

  it("appears with the name, the price and Add to bag once the buy box has scrolled above the window", () => {
    render(<StickyBuyBar product={detail({ title: "Basmati rice", currencyCode: "usd", variants: [{ id: "variant_1", title: "one", priceMinor: 1250, wasMinor: null, soldOut: false, maxQuantity: 9 }] })} />)
    act(() => report({ isIntersecting: false, top: -300 }))
    const bar = screen.getByRole("region", { name: "Buy Basmati rice" })
    expect(bar).toHaveTextContent("Basmati rice")
    expect(bar).toHaveTextContent("$12.50")
    expect(screen.getByRole("button", { name: "Add to bag: Basmati rice" })).toBeInTheDocument()
  })

  it("goes away again when the shopper scrolls back up to the buy box", () => {
    render(<StickyBuyBar product={detail({ title: "Basmati rice" })} />)
    act(() => report({ isIntersecting: false, top: -300 }))
    expect(screen.getByRole("region", { name: "Buy Basmati rice" })).toBeInTheDocument()
    act(() => report({ isIntersecting: true, top: 100 }))
    expect(screen.queryByRole("region", { name: "Buy Basmati rice" })).not.toBeInTheDocument()
  })

  it("with a choice of options says 'From' the lowest price and sends the shopper up to choose, instead of guessing an option", () => {
    const rice = detail({
      title: "Basmati rice", currencyCode: "usd", hasChoice: true,
      variants: [
        { id: "variant_1", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 9 },
        { id: "variant_2", title: "1 kg", priceMinor: 650, wasMinor: null, soldOut: false, maxQuantity: 9 },
        { id: "variant_3", title: "10 kg", priceMinor: 400, wasMinor: null, soldOut: true, maxQuantity: 0 },
      ],
    })
    render(<StickyBuyBar product={rice} />)
    act(() => report({ isIntersecting: false, top: -300 }))
    expect(screen.getByRole("region", { name: "Buy Basmati rice" })).toHaveTextContent("From $6.50") // the sold-out 10 kg at $4.00 is not a price to offer
    expect(screen.getByRole("link", { name: "Choose options: Basmati rice" })).toHaveAttribute("href", "#product-buy")
  })

  it("says it is sold out and offers nothing to press when nothing can be bought", () => {
    render(<StickyBuyBar product={detail({ title: "Basmati rice", soldOut: true, variants: [{ id: "variant_1", title: "one", priceMinor: 1250, wasMinor: null, soldOut: true, maxQuantity: 0 }] })} />)
    act(() => report({ isIntersecting: false, top: -300 }))
    expect(screen.getByRole("button", { name: "Sold out: Basmati rice" })).toBeDisabled()
  })
})
