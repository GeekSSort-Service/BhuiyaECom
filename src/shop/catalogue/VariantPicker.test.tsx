// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import type { DetailVariant } from "./detail"
import { VariantPicker } from "./VariantPicker"

const variants: DetailVariant[] = [
  { id: "a", title: "1 kg", priceMinor: 1000, wasMinor: null, soldOut: false, maxQuantity: 5 },
  { id: "b", title: "5 kg", priceMinor: 4500, wasMinor: null, soldOut: false, maxQuantity: 5 },
  { id: "c", title: "10 kg", priceMinor: 8000, wasMinor: null, soldOut: true, maxQuantity: 0 },
]

describe("VariantPicker", () => {
  it("is a named group of radio buttons, one per option, with its price, the chosen one checked", () => {
    render(<VariantPicker variants={variants} value="a" onChange={() => {}} currencyCode="usd" />)
    expect(screen.getByRole("group", { name: "Choose an option" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: /1 kg.*\$10\.00/ })).toBeChecked()
    expect(screen.getAllByRole("radio")).toHaveLength(3)
  })

  it("says a sold-out option is sold out, and it cannot be chosen", () => {
    render(<VariantPicker variants={variants} value="a" onChange={() => {}} currencyCode="usd" />)
    const gone = screen.getByRole("radio", { name: /10 kg.*sold out/i })
    expect(gone).toBeDisabled()
  })

  it("reports the chosen option", async () => {
    const onChange = vi.fn()
    render(<VariantPicker variants={variants} value="a" onChange={onChange} currencyCode="usd" />)
    await userEvent.click(screen.getByRole("radio", { name: /5 kg/ }))
    expect(onChange).toHaveBeenCalledWith("b")
  })

  it("shows nothing when there is only one option (nothing to choose)", () => {
    const { container } = render(<VariantPicker variants={variants.slice(0, 1)} value="a" onChange={() => {}} currencyCode="usd" />)
    expect(container).toBeEmptyDOMElement()
  })
})
