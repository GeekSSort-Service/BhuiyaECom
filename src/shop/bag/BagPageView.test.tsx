// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { BagPageView } from "./BagPageView"
import { BagProviders } from "./BagProviders"

const view = (lines = [bagLine(1, { title: "Rice 5kg", unitMinor: 2500, lineMinor: 2500 }), bagLine(2, { title: "Milk", quantity: 2, unitMinor: 450, lineMinor: 900 })]) => {
  const start = bagOf(lines, { currencyCode: "usd" })
  return render(
    <BagProviders initial={start} actions={memoryActions(start)}>
      <BagPageView />
    </BagProviders>,
  )
}

describe("BagPageView", () => {
  it("has the page's one h1 with the count, the lines as a list, the summary and the same one button as the bag panel", async () => {
    view()
    expect(screen.getByRole("heading", { level: 1, name: "Your bag (3)" })).toBeInTheDocument()
    expect(within(screen.getByRole("list", { name: "Your bag" })).getAllByRole("listitem")).toHaveLength(2)
    expect(screen.getAllByText("$34.00", { selector: "dd" })).toHaveLength(2) // the items and, with no delivery yet, the total
    await userEvent.click(screen.getByRole("button", { name: "Choose delivery area" }))
    await userEvent.click(screen.getByRole("radio", { name: /Port Moresby/ }))
    expect(screen.getByRole("link", { name: /^Checkout · / })).toHaveAttribute("href", "/checkout")
  })

  it("takes a promo code, shows the discount the server worked out, and lets the shopper take it off", async () => {
    view()
    await userEvent.type(screen.getByRole("textbox", { name: "Promo code" }), "welcome")
    await userEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(await screen.findByText("Code WELCOME applied")).toBeInTheDocument()
    expect(screen.getByText("−$3.40")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Remove code WELCOME" }))
    expect(await screen.findByRole("textbox", { name: "Promo code" })).toBeInTheDocument()
  })

  it("shows the server's words under the field when a code is refused", async () => {
    view()
    await userEvent.type(screen.getByRole("textbox", { name: "Promo code" }), "nope")
    await userEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(await screen.findByText("The promotion code NOPE is invalid")).toBeInTheDocument()
  })

  it("is a friendly empty page with a way back to the shop, and no checkout", () => {
    view([])
    expect(screen.getByRole("heading", { level: 1, name: "Your bag" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Start shopping" })).toHaveAttribute("href", "/deals")
    expect(screen.queryByRole("link", { name: /Checkout/ })).not.toBeInTheDocument()
  })
})
