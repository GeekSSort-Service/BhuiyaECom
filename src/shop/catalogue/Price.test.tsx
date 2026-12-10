// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Price } from "./Price"

describe("Price", () => {
  it("shows the price alone when there is no unit", () => {
    const { container } = render(<Price minor={1250} currencyCode="pgk" />)
    expect(container.querySelector("[data-unit]")).toBeNull()
  })

  it("shows a unit after the price, muted, read in the same sentence (\"... per 100 g\")", () => {
    const { container } = render(<Price minor={250} currencyCode="pgk" unit="per 100 g" />)
    const unit = screen.getByText("per 100 g")
    expect(unit).toHaveAttribute("data-unit")
    expect(unit.className).toContain("text-muted")
    expect(container.querySelector(".price")?.textContent).toMatch(/2\.50.*per 100 g$/)
  })

  it("keeps the unit after the old price, so the old price still sits beside the new one", () => {
    const { container } = render(<Price minor={1000} currencyCode="pgk" wasMinor={1500} unit="each" />)
    const parts = [...(container.querySelector(".price")?.children ?? [])].map((e) => e.tagName.toLowerCase() + (e.hasAttribute("data-unit") ? "[unit]" : ""))
    expect(parts.indexOf("s")).toBeLessThan(parts.indexOf("span[unit]"))
  })
})
