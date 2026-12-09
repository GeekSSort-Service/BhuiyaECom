// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { EmptyState } from "./EmptyState"

describe("EmptyState", () => {
  it("says what is empty, and what to do next when there is something", () => {
    render(<EmptyState title="Your bag is empty" text="Add something fresh to get started." action={<a href="/">Start shopping</a>} />)
    expect(screen.getByText("Your bag is empty")).toBeInTheDocument()
    expect(screen.getByText("Add something fresh to get started.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Start shopping" })).toHaveAttribute("href", "/")
  })

  it("leaves out the line and the action when there are none", () => {
    const { container } = render(<EmptyState title="No products to show yet." />)
    expect(container.querySelectorAll("p")).toHaveLength(1)
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })

  it("draws the outline bag, or a chosen icon, as decoration only", () => {
    const { container, rerender } = render(<EmptyState title="Nothing here" />)
    expect(container.querySelector(".empty-state-art")).toHaveAttribute("aria-hidden", "true")
    rerender(<EmptyState title="No results" icon="search" />)
    expect(container.querySelector(".empty-state-art svg")).toHaveAttribute("aria-hidden", "true")
  })
})
