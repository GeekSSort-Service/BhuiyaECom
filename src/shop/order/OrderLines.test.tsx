// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { checkoutSummary } from "@/shop/testing/checkout"
import { OrderLines } from "./OrderLines"

describe("OrderLines", () => {
  it("is a named list with one row per line: picture, name, size, quantity in words and the line total", () => {
    render(<OrderLines lines={checkoutSummary().lines} currencyCode="usd" label="Your items" />)
    const rows = within(screen.getByRole("list", { name: "Your items" })).getAllByRole("listitem")
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent("Rice sample, long grain")
    expect(rows[0]).toHaveTextContent("5 kg")
    expect(within(rows[0]!).getByText("Quantity 2")).toBeInTheDocument()
    expect(rows[0]).toHaveTextContent("$25.00")
    // the name is right beside it, so the picture is decorative (alt="")
    expect(rows[0]!.querySelector("img")).toHaveAttribute("alt", "")
  })

  it("draws the empty frame for a line with no picture", () => {
    const { container } = render(<OrderLines lines={checkoutSummary().lines} currencyCode="usd" label="Your items" />)
    expect(container.querySelectorAll("li")[1]!.querySelector(".media")).not.toBeNull()
  })
})
