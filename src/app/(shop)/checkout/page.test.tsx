// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), redirect: (to: string) => { throw new Error(`REDIRECT ${to}`) } }))
const service = vi.hoisted(() => ({ loaded: null as unknown }))
vi.mock("@/shop/checkout/service", () => ({ checkoutService: async () => ({ load: async () => service.loaded }) }))
vi.mock("@/shop/checkout/actions", () => ({ placeOrderAction: vi.fn() }))

import { checkoutSummary } from "@/shop/testing/checkout"
import CheckoutPage, { metadata } from "./page"

beforeEach(() => { service.loaded = null })

describe("checkout page", () => {
  it("sends the shopper back to the bag when there is nothing to check out", async () => {
    await expect(CheckoutPage()).rejects.toThrow("REDIRECT /cart")
  })

  it("shows the checkout for the bag the server priced, with the page's one h1", async () => {
    service.loaded = { summary: checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400 }), options: [{ id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 750 }, { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 1500 }] }
    render(await CheckoutPage())
    expect(screen.getByRole("heading", { level: 1, name: "Checkout" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Place order/ })).toBeInTheDocument()
    expect(metadata.robots).toMatchObject({ index: false })
  })
})
