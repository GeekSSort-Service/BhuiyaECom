// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { cashOnDelivery } from "./payment"
import { PaymentMethodNote } from "./PaymentMethodNote"

describe("PaymentMethodNote", () => {
  it("says plainly how to pay when there is one way (cash on delivery), not a radio of one", () => {
    const { container } = render(<PaymentMethodNote methods={[cashOnDelivery()]} />)
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    expect(screen.getByText("Cash on delivery")).toBeInTheDocument()
    expect(screen.getByText("Pay the rider in cash when your order arrives. No card needed.")).toBeInTheDocument()
    expect(container.querySelector('input[type="hidden"][name="paymentMethodId"]')).toHaveValue("cod")
  })

  it("offers a choice when the shop takes more than one way", () => {
    render(<PaymentMethodNote methods={[cashOnDelivery(), { id: "mobile", label: "Mobile money sample" }]} />)
    expect(screen.getByRole("group", { name: "How will you pay?" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Cash on delivery" })).toBeChecked()
    expect(screen.getByRole("radio", { name: "Mobile money sample" })).toHaveAttribute("name", "paymentMethodId")
  })
})
