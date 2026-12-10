// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
const service = vi.hoisted(() => ({ calls: [] as string[], found: null as unknown }))
vi.mock("@/shop/checkout/service", () => ({ checkoutService: async () => ({ order: async (id: string) => { service.calls.push(id); return service.found } }) }))

import { orderView } from "@/shop/testing/checkout"
import OrderPage, { metadata } from "./page"

const params = (id: string) => ({ params: Promise.resolve({ id }) })
beforeEach(() => { service.calls.length = 0; service.found = null })

describe("order page", () => {
  it("thanks the shopper and shows the order the browser that placed it may see", async () => {
    service.found = orderView({ number: "1042", firstName: "Mere" })
    render(await OrderPage(params("order_x")))
    expect(service.calls).toEqual(["order_x"])
    expect(screen.getByRole("heading", { level: 1, name: /Thank you, Mere/ })).toBeInTheDocument()
    expect(screen.getByText(/1042/)).toBeInTheDocument()
  })

  it("answers the same way for an order that is not this browser's as for one that does not exist, never saying which", async () => {
    render(await OrderPage(params("order_unknown")))
    expect(screen.getByRole("heading", { level: 1, name: "Your order" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /track/i })).toHaveAttribute("href", "/track")
  })

  it("stays out of search engines", () => {
    expect(metadata.robots).toMatchObject({ index: false })
  })
})
