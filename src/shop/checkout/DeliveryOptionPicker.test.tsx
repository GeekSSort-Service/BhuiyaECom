// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { DeliveryOptionPicker } from "./DeliveryOptionPicker"

const options = [
  { id: "standard", label: "Standard delivery", priceMinor: 0, note: "Tomorrow" },
  { id: "express", label: "Same-day delivery", priceMinor: 1500 },
]

describe("DeliveryOptionPicker", () => {
  it("offers several options as radio cards with their prices, free said in words", () => {
    render(<DeliveryOptionPicker options={options} currencyCode="usd" />)
    expect(screen.getByRole("group", { name: "How should we deliver?" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Standard delivery Free" })).toHaveAttribute("name", "deliveryOptionId")
    expect(screen.getByRole("radio", { name: "Standard delivery Free" })).toHaveAccessibleDescription("Tomorrow")
    expect(screen.getByRole("radio", { name: "Same-day delivery $15.00" })).toHaveAttribute("value", "express")
  })

  it("tells the caller which one was picked", async () => {
    const onChange = vi.fn()
    render(<DeliveryOptionPicker options={options} currencyCode="usd" value="standard" onChange={onChange} />)
    await userEvent.click(screen.getByText("Same-day delivery"))
    expect(onChange).toHaveBeenCalledWith("express")
  })

  it("states a single option instead of offering a choice of one, and still sends it", () => {
    const { container } = render(<DeliveryOptionPicker options={[options[1]!]} currencyCode="usd" />)
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    expect(screen.getByText("Same-day delivery")).toBeInTheDocument()
    expect(screen.getByText("$15.00")).toBeInTheDocument()
    expect(container.querySelector('input[type="hidden"][name="deliveryOptionId"]')).toHaveValue("express")
  })

  it("shows its error with the group", () => {
    render(<DeliveryOptionPicker options={options} currencyCode="usd" error="Choose a delivery option" />)
    expect(screen.getByRole("group")).toHaveAccessibleDescription("Error: Choose a delivery option")
  })
})
