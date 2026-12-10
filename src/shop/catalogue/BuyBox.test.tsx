// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { detail } from "@/shop/testing/fixtures"
import { BuyBox } from "./BuyBox"
import type { ProductDetail } from "./detail"

const choice = detail({
  title: "Rice", hasChoice: true, currencyCode: "usd",
  variants: [
    { id: "variant_a", title: "1 kg", priceMinor: 1000, wasMinor: 1200, soldOut: false, maxQuantity: 50 },
    { id: "variant_b", title: "5 kg", priceMinor: 4500, wasMinor: null, soldOut: false, maxQuantity: 3 },
    { id: "variant_c", title: "10 kg", priceMinor: 8000, wasMinor: null, soldOut: true, maxQuantity: 0 },
  ],
})
const view = (product: ProductDetail) =>
  render(
    <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
      <BuyBox product={product} />
    </BagProviders>,
  )

describe("BuyBox savings", () => {
  it("says what the shopper saves on a reduced option, and drops it for an option with no reduction", async () => {
    view(choice)
    expect(screen.getByText("You save $2.00 (17%)")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("radio", { name: /5 kg/ }))
    expect(screen.queryByText(/You save/)).not.toBeInTheDocument()
  })
})

describe("BuyBox, its place on the page", () => {
  it("wears the id the phone's sticky bar watches and links to", () => {
    const { container } = render(<BuyBox product={detail()} />)
    expect(container.firstElementChild).toHaveAttribute("id", "product-buy")
  })
})

describe("BuyBox", () => {
  it("starts on the first option that can be bought, with its price and stock", () => {
    view(choice)
    expect(screen.getByRole("radio", { name: /1 kg/ })).toBeChecked()
    expect(screen.getByText("$10.00", { selector: ".price-now" })).toBeInTheDocument()
    expect(screen.getByText(/Was \$12\.00/)).toBeInTheDocument()
    expect(screen.getByText("In stock")).toBeInTheDocument()
  })

  it("changes the price, the stock words and what is added when another option is chosen", async () => {
    view(choice)
    await userEvent.click(screen.getByRole("radio", { name: /5 kg/ }))
    expect(screen.getByText("$45.00", { selector: ".price-now" })).toBeInTheDocument()
    expect(screen.getByText("Only 3 left")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Add to bag: Rice" }))
    expect(await screen.findByRole("textbox", { name: "Quantity of Rice" })).toHaveValue("1")
  })

  it("has no picker for a single option, and adds it directly", () => {
    view(detail({ title: "Tea" }))
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add to bag: Tea" })).toBeEnabled()
  })

  it("says 'Sold out' and cannot add when nothing can be bought", () => {
    view(detail({ title: "Tea", soldOut: true, variants: [{ id: "variant_1", title: "one", priceMinor: 100, wasMinor: null, soldOut: true, maxQuantity: 0 }] }))
    expect(screen.getByRole("button", { name: /sold out/i })).toBeDisabled()
  })
})
