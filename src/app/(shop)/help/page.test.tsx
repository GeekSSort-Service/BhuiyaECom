// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
const api = vi.hoisted(() => ({ calls: [] as unknown[][], answer: (async () => null) as () => Promise<unknown> }))
vi.mock("@/shop/info/contact", () => ({ readShopContact: (...a: unknown[]) => { api.calls.push(a); return api.answer() } }))

import HelpPage, { metadata } from "./page"

describe("help page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.answer = async () => null
  })

  it("has the one h1 and the four topics", async () => {
    expect(metadata.title).toBe("Help centre")
    render(await HelpPage())
    expect(screen.getByRole("heading", { level: 1, name: "Help centre" })).toHaveAttribute("id", "content")
    for (const name of ["Ordering", "Delivery", "Payment", "Tracking"]) expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument()
  })

  it("invents no contact details or returns policy: none shows when the owner set none", async () => {
    const { container } = render(await HelpPage())
    expect(api.calls).toEqual([[{ clientIp: "203.0.113.9" }]])
    expect(screen.queryByRole("heading", { name: "Contact us" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Returns" })).not.toBeInTheDocument()
    expect(container.querySelector("a[href^='tel:'], a[href^='mailto:']")).toBeNull()
  })

  it("shows the contact block with what the owner set", async () => {
    api.answer = async () => ({
      phone: { label: "7000 0000", href: "tel:70000000" },
      email: "help@shop.example",
      hours: "8 am to 6 pm",
      address: "Sample street",
      mapUrl: "https://maps.example/x",
    })
    render(await HelpPage())
    expect(screen.getByRole("heading", { level: 2, name: "Contact us" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "7000 0000" })).toHaveAttribute("href", "tel:70000000")
    expect(screen.getByRole("link", { name: "help@shop.example" })).toHaveAttribute("href", "mailto:help@shop.example")
    expect(screen.getByText("8 am to 6 pm")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open the map" })).toHaveAttribute("href", "https://maps.example/x")
  })
})
