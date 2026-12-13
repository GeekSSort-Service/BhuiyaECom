// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { DeliveryZones } from "./DeliveryZones"

describe("DeliveryZones", () => {
  it("lists each zone under its name, with no fee when none is given", () => {
    render(<DeliveryZones zones={[{ name: "Zone A" }, { name: "Zone B" }]} />)
    const list = screen.getByRole("list", { name: "Delivery zones" })
    expect(within(list).getAllByRole("listitem")).toHaveLength(2)
    expect(screen.getByRole("heading", { level: 2, name: "Zone A" })).toBeInTheDocument()
    expect(screen.queryByText("Delivery fee")).not.toBeInTheDocument()
  })

  it("shows a zone's note", () => {
    render(<DeliveryZones zones={[{ name: "Zone A", note: "Sample note" }]} />)
    expect(screen.getByText("Sample note")).toBeInTheDocument()
  })

  it("shows a fee in the shop's money, and Free for zero", () => {
    render(<DeliveryZones zones={[{ name: "Zone A", fee: { minor: 1250, currencyCode: "pgk" } }, { name: "Zone B", fee: { minor: 0, currencyCode: "pgk" } }]} />)
    const [a, b] = screen.getAllByRole("listitem")
    expect(within(a).getByText("Delivery fee")).toBeInTheDocument()
    expect(within(a).getByText("K12.50")).toBeInTheDocument()
    expect(within(b).getByText("Free")).toBeInTheDocument()
  })
})
