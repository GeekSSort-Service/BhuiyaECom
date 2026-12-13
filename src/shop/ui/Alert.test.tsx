// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Alert } from "./Alert"

describe("Alert", () => {
  it("is a polite status for news and good news, read when the screen reader is free", () => {
    const { rerender } = render(<Alert tone="info">Delivery slots for tomorrow are open.</Alert>)
    expect(screen.getByRole("status")).toHaveTextContent("Delivery slots for tomorrow are open.")
    rerender(<Alert tone="success">Your order is placed.</Alert>)
    expect(screen.getByRole("status")).toHaveTextContent("Your order is placed.")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("interrupts for a warning or an error", () => {
    const { rerender } = render(<Alert tone="warning">Only 2 left of one item.</Alert>)
    expect(screen.getByRole("alert")).toHaveTextContent("Only 2 left")
    rerender(<Alert tone="error">We could not place your order.</Alert>)
    expect(screen.getByRole("alert")).toHaveTextContent("We could not place your order.")
  })

  it("shows the tone as a shape too (a drawn icon, hidden from screen readers), not only as a colour", () => {
    const { container } = render(<Alert tone="error">No.</Alert>)
    expect(container.querySelector(".alert")).toHaveAttribute("data-tone", "error")
    expect(container.querySelector(".alert svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("can have a title and an action", () => {
    render(<Alert tone="error" title="Something went wrong" action={<button type="button">Try again</button>}>Please try again.</Alert>)
    expect(screen.getByText("Something went wrong")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument()
  })
})
