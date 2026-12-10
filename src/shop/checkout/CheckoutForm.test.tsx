// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { addressChoices, checkoutSummary, deliveryOptions } from "@/shop/testing/checkout"
import { CheckoutForm } from "./CheckoutForm"
import { pngPhoneRules } from "./phone"
import type { CheckoutValues, PlaceResult } from "./types"

const setup = (onSubmit = vi.fn(async (_values: CheckoutValues, _seen?: number): Promise<PlaceResult> => ({ ok: true, orderId: "order_1" })), options = deliveryOptions) => {
  render(<CheckoutForm summary={checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400 })} options={options} choices={addressChoices()} rules={pngPhoneRules} onSubmit={onSubmit} />)
  return onSubmit
}
const box = (name: string | RegExp) => screen.getByRole("textbox", { name })
const place = () => screen.getByRole("button", { name: /Place order/ })

async function fillGood() {
  await userEvent.type(box("Full name"), "Mere Kila")
  await userEvent.type(box("Mobile number"), "7000 0000")
  await userEvent.type(box("House, lot or street, or village"), "Lot 5, Section 12")
  await userEvent.type(box("Town or district"), "Port Moresby")
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "Central")
  await userEvent.click(screen.getByText("Standard delivery"))
}

describe("CheckoutForm", () => {
  it("has the sections in order, as headings: contact, address, delivery, payment, review", () => {
    setup()
    const names = ["Contact", "Delivery address", "Delivery", "Payment", "Review and place order"]
    const headings = names.map((name) => screen.getByRole("heading", { level: 2, name }))
    for (let i = 1; i < headings.length; i++) {
      expect(headings[i - 1]!.compareDocumentPosition(headings[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, names[i]).toBeTruthy()
    }
  })

  it("says nothing is wrong before the shopper has typed, even after passing through a field", async () => {
    setup()
    await userEvent.click(box("Full name"))
    await userEvent.tab()
    expect(box("Full name")).not.toHaveAttribute("aria-invalid")
  })

  it("checks a field when the shopper leaves it after typing, and clears the error as soon as it is fixed", async () => {
    setup()
    await userEvent.type(box("Mobile number"), "7000")
    await userEvent.tab()
    expect(box("Mobile number")).toHaveAttribute("aria-invalid", "true")
    expect(box("Mobile number")).toHaveAccessibleDescription(expect.stringContaining("Enter a mobile number like 7000 0000"))
    await userEvent.type(box("Mobile number"), " 0000")
    expect(box("Mobile number")).not.toHaveAttribute("aria-invalid")
  })

  it("on a failed submit: does not send, shows an error summary that takes the focus and links to each field", async () => {
    const onSubmit = setup()
    await userEvent.click(place())
    expect(onSubmit).not.toHaveBeenCalled()
    const summary = screen.getByRole("alert")
    expect(summary).toHaveTextContent("Check 6 details before you place your order")
    expect(summary.parentElement).toHaveFocus()
    const links = within(summary).getAllByRole("link")
    expect(links.map((l) => l.textContent)).toEqual([
      "Enter your full name", "Enter your mobile number", "Enter your house, street or village", "Enter your town or district",
      "Choose your province", "Choose a delivery option",
    ])
    await userEvent.click(links[1]!)
    expect(box("Mobile number")).toHaveFocus()
    await userEvent.click(links[5]!)
    expect(screen.getByRole("radio", { name: /Standard delivery/ })).toHaveFocus()
  })

  it("places a good order once: the values as typed, the button busy, a second press ignored", async () => {
    let finish: (r: PlaceResult) => void = () => {}
    const onSubmit = setup(vi.fn((_values: CheckoutValues, _seen?: number) => new Promise<PlaceResult>((resolve) => (finish = resolve))))
    await fillGood()
    await userEvent.click(place())
    await userEvent.click(place())
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ fullName: "Mere Kila", phone: "7000 0000", province: "Central", deliveryOptionId: "standard", paymentMethodId: "cod", countryCode: "pg" })
    // the total on the button goes along, so the server can say if its prices moved since
    expect(onSubmit.mock.calls[0]![1]).toBe(3400)
    expect(place()).toHaveAttribute("aria-busy", "true")
    finish({ ok: true, orderId: "order_1" })
  })

  it("shows the server's refusal, keeps everything typed, and lets the shopper try again", async () => {
    const onSubmit = setup(vi.fn(async (_values: CheckoutValues): Promise<PlaceResult> => ({ ok: false, message: "Sorry, an item in your bag is out of stock." })))
    await fillGood()
    await userEvent.click(place())
    expect(await screen.findByText("Sorry, an item in your bag is out of stock.")).toBeInTheDocument()
    expect(screen.getByRole("alert")).toHaveTextContent("We could not place your order")
    expect(box("Full name")).toHaveValue("Mere Kila")
    expect(place()).not.toHaveAttribute("aria-busy")
    await userEvent.click(place())
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it("puts the server's field errors next to their fields and in the summary", async () => {
    setup(vi.fn(async (_values: CheckoutValues): Promise<PlaceResult> => ({ ok: false, fieldErrors: { phone: "This number cannot take orders" } })))
    await fillGood()
    await userEvent.click(place())
    expect(await screen.findByRole("link", { name: "This number cannot take orders" })).toBeInTheDocument()
    expect(box("Mobile number")).toHaveAttribute("aria-invalid", "true")
  })

  it("adds the picked delivery price to the total the shopper is about to agree to", async () => {
    setup()
    expect(place()).toHaveTextContent("$34.00")
    await userEvent.click(screen.getByText("Same-day delivery"))
    expect(place()).toHaveTextContent("$49.00")
  })

  it("with a promo code: a section of its own, numbered 4, before payment; Enter there applies the code and never sends the order", async () => {
    const onApply = vi.fn(async (_code: string) => ({ ok: true as const }))
    const onSubmit = vi.fn(async (_values: CheckoutValues): Promise<PlaceResult> => ({ ok: true, orderId: "order_1" }))
    render(
      <CheckoutForm
        summary={checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400 })}
        options={deliveryOptions}
        choices={addressChoices()}
        rules={pngPhoneRules}
        onSubmit={onSubmit}
        promo={{ code: null, onApply, onRemove: async () => {} }}
      />,
    )
    const names = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).filter((name) => name !== "Order summary")
    expect(names).toEqual(["1Contact", "2Delivery address", "3Delivery", "4Promo code", "5Payment", "6Review and place order"])
    await userEvent.type(box("Promo code"), "welcome{Enter}")
    expect(onApply).toHaveBeenCalledWith("WELCOME")
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("links the terms and the privacy policy beside the button only when they are published", () => {
    const { rerender } = render(
      <CheckoutForm summary={checkoutSummary("usd")} options={deliveryOptions} choices={addressChoices()} rules={pngPhoneRules} onSubmit={vi.fn()} legal={[]} />,
    )
    expect(screen.queryByRole("link", { name: /terms|privacy/i })).not.toBeInTheDocument()
    rerender(
      <CheckoutForm summary={checkoutSummary("usd")} options={deliveryOptions} choices={addressChoices()} rules={pngPhoneRules} onSubmit={vi.fn()} legal={["terms", "privacy"]} />,
    )
    expect(screen.getByRole("link", { name: "Terms and conditions" })).toHaveAttribute("href", "/pages/terms")
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/pages/privacy")
  })

  it("sends the only delivery option without asking", async () => {
    const onSubmit = setup(undefined, [deliveryOptions[0]!])
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    await userEvent.type(box("Full name"), "Mere Kila")
    await userEvent.type(box("Mobile number"), "7000 0000")
    await userEvent.type(box("House, lot or street, or village"), "Lot 5")
    await userEvent.type(box("Town or district"), "Lae")
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "Morobe")
    await userEvent.click(place())
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ deliveryOptionId: "standard" })
  })
  it("picks the delivery option that goes with the province as soon as the shopper picks the province", async () => {
    const onSubmit = vi.fn(async (_values: CheckoutValues): Promise<PlaceResult> => ({ ok: true, orderId: "order_1" }))
    render(
      <CheckoutForm
        summary={checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400 })}
        options={deliveryOptions}
        choices={addressChoices()}
        rules={pngPhoneRules}
        onSubmit={onSubmit}
        deliveryFor={(province) => (province === "National Capital District" ? "express" : "standard")}
      />,
    )
    const province = screen.getByRole("combobox", { name: "Province" })
    await userEvent.selectOptions(province, "National Capital District")
    expect(screen.getByRole("radio", { name: /Same-day delivery/ })).toBeChecked()
    expect(place()).toHaveTextContent("$49.00")
    await userEvent.selectOptions(province, "Morobe")
    expect(screen.getByRole("radio", { name: /Standard delivery/ })).toBeChecked()
    expect(place()).toHaveTextContent("$34.00")
  })

  describe("in the checkout popup (layout dialog): short for a returning shopper", () => {
    const popup = (over: Partial<Parameters<typeof CheckoutForm>[0]> = {}) => {
      const onSubmit = vi.fn(async (_values: CheckoutValues, _seen: number, _remember?: boolean): Promise<PlaceResult> => ({ ok: true, orderId: "order_1" }))
      render(
        <CheckoutForm
          layout="dialog"
          summary={checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400, savedMinor: 500 })}
          options={deliveryOptions}
          choices={addressChoices()}
          rules={pngPhoneRules}
          onSubmit={onSubmit}
          promo={{ code: null, onApply: async () => ({ ok: true as const }), onRemove: async () => {} }}
          {...over}
        />,
      )
      return onSubmit
    }

    it("folds away the items, the promo code and the rider's note; the numbered sections skip the promo code", () => {
      popup()
      expect(screen.getByText(/Order summary, 3 items/)).toBeVisible()
      expect(screen.queryByRole("heading", { level: 2, name: "Order summary" })).not.toBeInTheDocument()
      expect(box("Promo code")).not.toBeVisible()
      expect(screen.getByText("Have a promo code?")).toBeVisible()
      expect(box(/Landmark or note for the rider/)).not.toBeVisible()
      const names = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
      expect(names).toEqual(["1Contact", "2Delivery address", "3Delivery", "4Payment", "5Review and place order"])
    })

    it("opens the note and the promo code when they already hold something", () => {
      popup({ defaults: { note: "Blue gate" }, promo: { code: "WELCOME", onApply: async () => ({ ok: true as const }), onRemove: async () => {} } })
      expect(box(/Landmark or note for the rider/)).toBeVisible()
      expect(screen.getByText(/WELCOME/)).toBeVisible()
    })

    it("shows what the shopper saves beside the one button", () => {
      popup()
      expect(place()).toHaveTextContent("$34.00")
      expect(place().closest("[data-checkout-bar]")).toHaveTextContent("You save $5.00")
    })
  })

  it("asks to remember the details on this device only when asked to, unticked, and says whether it was ticked", async () => {
    const onSubmit = vi.fn(async (_values: CheckoutValues, _seen: number, _remember?: boolean): Promise<PlaceResult> => ({ ok: true, orderId: "order_1" }))
    const { unmount } = render(
      <CheckoutForm summary={checkoutSummary("usd")} options={deliveryOptions} choices={addressChoices()} rules={pngPhoneRules} onSubmit={onSubmit} />,
    )
    expect(screen.queryByRole("checkbox", { name: /Remember my details/ })).not.toBeInTheDocument()
    unmount()
    render(
      <CheckoutForm summary={checkoutSummary("usd")} options={deliveryOptions} choices={addressChoices()} rules={pngPhoneRules} onSubmit={onSubmit} remember={false} />,
    )
    const remember = screen.getByRole("checkbox", { name: "Remember my details on this device" })
    expect(remember).not.toBeChecked()
    await fillGood()
    await userEvent.click(remember)
    await userEvent.click(place())
    expect(onSubmit.mock.calls[0]![2]).toBe(true)
  })
})
