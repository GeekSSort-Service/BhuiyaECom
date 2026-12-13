// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { Chip, ChipLink } from "./Chip"

describe("Chip", () => {
  it("is a toggle button that says whether it is on", async () => {
    const onClick = vi.fn()
    const { rerender } = render(<Chip pressed={false} onClick={onClick}>Organic</Chip>)
    const chip = screen.getByRole("button", { name: "Organic", pressed: false })
    expect(chip).toHaveAttribute("type", "button")
    await userEvent.click(chip)
    expect(onClick).toHaveBeenCalledOnce()
    rerender(<Chip pressed onClick={onClick}>Organic</Chip>)
    expect(screen.getByRole("button", { name: "Organic", pressed: true })).toBeInTheDocument()
  })

  it("shows the on state by a shape (a drawn tick), not only by colour", () => {
    const { container, rerender } = render(<Chip pressed={false}>Organic</Chip>)
    expect(container.querySelector("svg")).toBeNull()
    rerender(<Chip pressed>Organic</Chip>)
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })
})

describe("ChipLink", () => {
  it("is a link, marked as the current page when it is the one the shopper is on", () => {
    const { rerender } = render(<ChipLink href="/category/rice">Rice</ChipLink>)
    expect(screen.getByRole("link", { name: "Rice" })).not.toHaveAttribute("aria-current")
    rerender(<ChipLink href="/category/rice" current>Rice</ChipLink>)
    const link = screen.getByRole("link", { name: "Rice" })
    expect(link).toHaveAttribute("aria-current", "page")
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })
})
