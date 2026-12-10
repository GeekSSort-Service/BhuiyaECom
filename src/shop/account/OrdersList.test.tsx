// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { orderSummary, sampleOrders } from "./fixtures"
import { OrdersList } from "./OrdersList"

const zone = "Pacific/Port_Moresby"

describe("OrdersList", () => {
  it("lists each order with its number as a link, the day in the shop's time zone, its status and total", () => {
    // 22:10 UTC on 9 Dec is already 10 Dec in Port Moresby (UTC+10)
    render(<OrdersList view={{ kind: "ready", orders: [orderSummary({ id: "o 1", placedAt: "2026-12-09T22:10:00Z", status: "on_the_way", totalMinor: 12890 })] }} timeZone={zone} />)
    const list = screen.getByRole("list", { name: "Your orders" })
    const [item] = within(list).getAllByRole("listitem")
    expect(within(item!).getByRole("link", { name: "Order #1042" })).toHaveAttribute("href", "/order/o%201")
    expect(item).toHaveTextContent("Placed 10 Dec 2026")
    expect(item!.querySelector("time")).toHaveAttribute("datetime", "2026-12-09T22:10:00Z")
    expect(item).toHaveTextContent("Status: On the way")
    expect(item).toHaveTextContent("Total K128.90")
  })

  it("names every status in words", () => {
    render(<OrdersList view={{ kind: "ready", orders: sampleOrders }} timeZone={zone} />)
    for (const words of ["On the way", "Delivered", "Cancelled", "Confirmed", "Placed"]) {
      expect(screen.getAllByText(words, { exact: true }).length).toBeGreaterThan(0)
    }
  })

  it("says so when there are no orders, with a way to start shopping", () => {
    render(<OrdersList view={{ kind: "ready", orders: [] }} timeZone={zone} shopHref="/" />)
    expect(screen.getByText("No orders yet")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Start shopping" })).toHaveAttribute("href", "/")
    expect(screen.queryByRole("list")).not.toBeInTheDocument()
  })

  it("says Loading once while the orders load", () => {
    render(<OrdersList view={{ kind: "loading" }} timeZone={zone} />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading your orders")
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })

  it("offers to try again when loading failed", async () => {
    const onRetry = vi.fn()
    render(<OrdersList view={{ kind: "error" }} timeZone={zone} onRetry={onRetry} />)
    expect(screen.getByRole("alert")).toHaveTextContent("We could not load your orders.")
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
