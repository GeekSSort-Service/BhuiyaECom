// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { trackSteps } from "@/shop/testing/checkout"
import { OrderStatusTimeline } from "./OrderStatusTimeline"

const zone = "Pacific/Port_Moresby"

describe("OrderStatusTimeline", () => {
  it("is an ordered, named list of the steps, the latest done one marked as the current step", () => {
    render(<OrderStatusTimeline steps={trackSteps(2)} timeZone={zone} />)
    const list = screen.getByRole("list", { name: "Order progress" })
    expect(list.tagName).toBe("OL")
    const items = within(list).getAllByRole("listitem")
    expect(items).toHaveLength(4)
    expect(items[1]).toHaveAttribute("aria-current", "step")
    expect(items.filter((i) => i.hasAttribute("aria-current"))).toHaveLength(1)
  })

  it("says each step's state in words, not only by its colour or mark", () => {
    render(<OrderStatusTimeline steps={trackSteps(2)} timeZone={zone} />)
    const items = screen.getAllByRole("listitem")
    expect(items[0]).toHaveTextContent("Done")
    expect(items[1]).toHaveTextContent("Now")
    expect(items[2]).toHaveTextContent("Not yet")
  })

  it("shows when a step happened, in the shop's time zone, as a machine-readable time", () => {
    const { container } = render(<OrderStatusTimeline steps={trackSteps(1)} timeZone={zone} />)
    const time = container.querySelector("time")!
    expect(time).toHaveAttribute("datetime", "2026-12-09T03:30:00Z")
    expect(time.textContent).toContain("1:30")
  })

  it("ends at Cancelled for a cancelled order, and leaves out the steps that will not happen", () => {
    render(<OrderStatusTimeline steps={trackSteps(1)} cancelled timeZone={zone} />)
    const items = screen.getAllByRole("listitem")
    expect(items.map((i) => i.querySelector("[data-label]")?.textContent)).toEqual(["Order placed", "Cancelled"])
    expect(items[1]).toHaveAttribute("aria-current", "step")
  })

  it("marks the last step current once the order is delivered", () => {
    render(<OrderStatusTimeline steps={trackSteps(4)} timeZone={zone} />)
    expect(screen.getAllByRole("listitem")[3]).toHaveAttribute("aria-current", "step")
  })
})
