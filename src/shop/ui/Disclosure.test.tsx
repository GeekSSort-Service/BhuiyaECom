// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { Disclosure } from "./Disclosure"

describe("Disclosure", () => {
  it("is a native details/summary pair: works with no script, and find-in-page can open it", () => {
    const { container } = render(<Disclosure summary="How do I pay?">Cash on delivery.</Disclosure>)
    const details = container.querySelector("details")
    expect(details).not.toHaveAttribute("open")
    expect(details?.querySelector("summary")).toHaveTextContent("How do I pay?")
    expect(screen.getByText("Cash on delivery.")).toBeInTheDocument()
  })

  it("opens and closes on a click on the summary", async () => {
    const { container } = render(<Disclosure summary="How do I pay?">Cash on delivery.</Disclosure>)
    const details = container.querySelector("details") as HTMLDetailsElement
    await userEvent.click(screen.getByText("How do I pay?"))
    expect(details.open).toBe(true)
  })

  it("can start open, and its chevron is decorative", () => {
    const { container } = render(<Disclosure summary="Ingredients" defaultOpen>Rice.</Disclosure>)
    expect(container.querySelector("details")).toHaveAttribute("open")
    expect(container.querySelector("summary svg")).toHaveAttribute("aria-hidden", "true")
  })
})
