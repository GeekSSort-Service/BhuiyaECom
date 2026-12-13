// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/shop/order/track-actions", () => ({ trackOrderAction: vi.fn() }))

import TrackPage, { metadata } from "./page"

describe("track page", () => {
  it("is not for search engines, and has the one h1 and the form", () => {
    expect(metadata.robots).toMatchObject({ index: false })
    render(<TrackPage />)
    expect(screen.getByRole("heading", { level: 1, name: "Track an order" })).toHaveAttribute("id", "content")
    expect(screen.getByLabelText("Order number")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Track order" })).toBeInTheDocument()
  })
})
