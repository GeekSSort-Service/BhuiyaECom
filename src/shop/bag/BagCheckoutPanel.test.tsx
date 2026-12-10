// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it } from "vitest"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import type { DeliveryArea } from "./area"
import { BagCheckoutPanel } from "./BagCheckoutPanel"
import { BagProviders } from "./BagProviders"
import { useBagUi } from "./BagUi"
import type { Bag } from "./types"

const fees = { insideMinor: 750, outsideMinor: 1500, freeOverMinor: 0 }
const rice = bagOf([bagLine(1, { title: "Rice", lineMinor: 2000 })], { currencyCode: "usd" })
const view = (bag: Bag = rice, { area = null, withFees = fees }: { area?: DeliveryArea | null; withFees?: typeof fees | null } = {}) =>
  render(
    <BagProviders initial={bag} actions={memoryActions(bag)} area={area} fees={withFees}>
      <BagCheckoutPanel />
    </BagProviders>,
  )
const valueOf = (term: string) => screen.getByText(term, { selector: "dt" }).nextElementSibling

afterEach(() => {
  document.cookie = "bx_area=; max-age=0; path=/"
})

describe("BagCheckoutPanel", () => {
  it("before an area is chosen: delivery reads 'Choose your area', the total says it has no delivery, and the button asks for the area", async () => {
    view()
    expect(valueOf("Delivery")).toHaveTextContent("Choose your area")
    expect(valueOf("Total without delivery")).toHaveTextContent("$20.00")
    await userEvent.click(screen.getByRole("button", { name: "Choose delivery area" }))
    expect(screen.getByRole("radio", { name: /Port Moresby/ })).toHaveFocus()
    expect(screen.queryByRole("link", { name: /Checkout/ })).not.toBeInTheDocument()
  })

  it("once Port Moresby is chosen: the fee checkout charges, the total with it, the button goes to checkout, and the choice is remembered", async () => {
    view()
    await userEvent.click(screen.getByRole("radio", { name: /Port Moresby/ }))
    expect(valueOf("Delivery to Port Moresby")).toHaveTextContent("$7.50")
    expect(valueOf("Total")).toHaveTextContent("$27.50")
    expect(screen.getByRole("link", { name: "Checkout · $27.50" })).toHaveAttribute("href", "/checkout")
    expect(document.cookie).toContain("bx_area=pom")
    expect(screen.getByText(/delivery fee checkout will charge/i)).toBeInTheDocument()
  })

  it("starts from the area remembered on this browser", () => {
    view(rice, { area: "png" })
    expect(screen.getByRole("radio", { name: /Rest of PNG/ })).toBeChecked()
    expect(screen.getByRole("link", { name: "Checkout · $35.00" })).toBeInTheDocument()
  })

  it("says how much more makes delivery free, with a progress bar, then that delivery is free", () => {
    const { unmount } = view(rice, { area: "pom", withFees: { ...fees, freeOverMinor: 3000 } })
    expect(screen.getByText("Add $10.00 more for free delivery")).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: "Toward free delivery" })).toHaveAttribute("value", "2000")
    unmount()
    view(bagOf([bagLine(1, { lineMinor: 3000 })], { currencyCode: "usd" }), { area: "pom", withFees: { ...fees, freeOverMinor: 3000 } })
    expect(screen.getByText("Delivery is free")).toBeInTheDocument()
    expect(valueOf("Delivery to Port Moresby")).toHaveTextContent("Free")
  })

  it("has no free-delivery line when the owner set no threshold", () => {
    view(rice, { area: "pom" })
    expect(screen.queryByText(/free delivery/i)).not.toBeInTheDocument()
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("with a sold-out line: the button removes the sold-out lines instead of going on", async () => {
    const bag = bagOf([bagLine(1, { title: "Rice" }), bagLine(2, { title: "Tea", maxQuantity: 0 })], { currencyCode: "usd" })
    view(bag, { area: "pom" })
    expect(screen.queryByRole("link", { name: /Checkout/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Remove sold-out items" }))
    expect(await screen.findByRole("link", { name: /^Checkout · / })).toBeInTheDocument()
  })

  it("when the shop's charges cannot be read, leaves delivery to checkout and still lets the shopper go on", () => {
    view(rice, { area: "pom", withFees: null })
    expect(valueOf("Delivery to Port Moresby")).toHaveTextContent("Calculated at checkout")
    expect(screen.getByRole("link", { name: "Checkout · $20.00" })).toBeInTheDocument()
  })

  it("where the shop has the checkout popup, a click on Checkout opens it over the page; the link still goes to /checkout", async () => {
    function Seen() {
      return <p data-testid="checkout">{String(useBagUi().checkoutOpen)}</p>
    }
    render(
      <BagProviders initial={rice} actions={memoryActions(rice)} area="pom" fees={fees} checkout>
        <BagCheckoutPanel />
        <Seen />
      </BagProviders>,
    )
    const link = screen.getByRole("link", { name: "Checkout · $27.50" })
    expect(link).toHaveAttribute("href", "/checkout")
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
    act(() => void link.dispatchEvent(click))
    expect(click.defaultPrevented).toBe(true)
    expect(screen.getByTestId("checkout")).toHaveTextContent("true")
  })

  it("a ctrl or cmd click on Checkout still opens the page in a new tab", () => {
    render(
      <BagProviders initial={rice} actions={memoryActions(rice)} area="pom" fees={fees} checkout>
        <BagCheckoutPanel />
      </BagProviders>,
    )
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true })
    act(() => void screen.getByRole("link", { name: /^Checkout/ }).dispatchEvent(click))
    expect(click.defaultPrevented).toBe(false)
  })
})
