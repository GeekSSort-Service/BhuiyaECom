// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import type { Bundle } from "./bundle"
import { BoughtTogether } from "./BoughtTogether"

const bundle = (over: Partial<Bundle> = {}): Bundle => ({
  id: "bnd_1", title: "Weekend pack", badge: "Save 13%",
  parts: [
    { productId: "prod_1", variantId: "variant_1", quantity: 1, title: "Rice 5kg", variantTitle: "5 kg", handle: "rice-5kg", imageUrl: null, unitMinor: 3290, bundleUnitMinor: 2862, inStock: true },
    { productId: "prod_2", variantId: "variant_2", quantity: 2, title: "Cooking oil 2L", variantTitle: "", handle: "oil", imageUrl: null, unitMinor: 2150, bundleUnitMinor: 1870, inStock: true },
  ],
  originalMinor: 7590, totalMinor: 6602, savingMinor: 988, savingPercent: 13, available: true,
  ...over,
})
const inShop = (ui: React.ReactNode) => <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>{ui}</BagProviders>

describe("BoughtTogether", () => {
  it("is not drawn when no bundle holds this product", () => {
    const { container } = render(<BoughtTogether bundles={[]} currencyCode="usd" currentProductId="prod_1" />)
    expect(container).toBeEmptyDOMElement()
  })

  it("lists the parts, each a link to its product, with its option, its count when more than one, and its bundle price", () => {
    render(<BoughtTogether bundles={[bundle()]} currencyCode="usd" currentProductId="prod_1" />)
    expect(screen.getByRole("heading", { level: 2, name: "Frequently bought together" })).toBeInTheDocument()
    const parts = within(screen.getByRole("list", { name: "In this bundle" })).getAllByRole("listitem")
    expect(parts).toHaveLength(2)
    expect(within(parts[0]).getByRole("link", { name: "Rice 5kg" })).toHaveAttribute("href", "/product/rice-5kg")
    expect(within(parts[0]).getByText("5 kg")).toBeInTheDocument()
    expect(within(parts[0]).getByText("$28.62 each")).toBeInTheDocument()
    expect(within(parts[1]).getByText("× 2")).toBeInTheDocument()
  })

  it("marks the part that is the product being looked at", () => {
    render(<BoughtTogether bundles={[bundle()]} currencyCode="usd" currentProductId="prod_1" />)
    const parts = screen.getAllByRole("listitem")
    expect(within(parts[0]).getByText("This item")).toBeInTheDocument()
    expect(within(parts[1]).queryByText("This item")).not.toBeInTheDocument()
  })

  it("says the bundle price, the price without the bundle (struck out, and said as 'Was'), and the saving in words", () => {
    render(<BoughtTogether bundles={[bundle()]} currencyCode="usd" currentProductId="prod_1" />)
    expect(screen.getByText("$66.02")).toBeInTheDocument()
    expect(screen.getByText(/Was \$75\.90/)).toBeInTheDocument()
    expect(screen.getByText("You save $9.88 (13%)")).toBeInTheDocument()
  })

  it("adds the whole bundle to the bag with one button, then says it is in the bag", async () => {
    const user = userEvent.setup()
    render(inShop(<BoughtTogether bundles={[bundle()]} currencyCode="usd" currentProductId="prod_1" />))
    await user.click(screen.getByRole("button", { name: "Add bundle to bag" }))
    expect(await screen.findByRole("button", { name: "In your bag" })).toBeDisabled()
  })

  it("says the bundle is out of stock, and why, when a part has run out; the button cannot be pressed", () => {
    render(<BoughtTogether bundles={[bundle({ available: false })]} currencyCode="usd" currentProductId="prod_1" />)
    expect(screen.getByRole("button", { name: "Out of stock" })).toBeDisabled()
    expect(screen.getByText("One of these is out of stock right now.")).toBeInTheDocument()
  })

  it("titles each bundle when there are several", () => {
    render(<BoughtTogether bundles={[bundle(), bundle({ id: "bnd_2", title: "Breakfast pack" })]} currencyCode="usd" currentProductId="prod_1" />)
    expect(screen.getByRole("heading", { level: 3, name: "Weekend pack" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 3, name: "Breakfast pack" })).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Add bundle to bag" })).toHaveLength(2)
  })
})
