// @vitest-environment jsdom
// The storefront placeholder: the brand name, and a way to the admin. (A real component test: it proves jsdom works.)
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import Home from "./page"

describe("storefront home (placeholder)", () => {
  it("shows the brand as the page heading", () => {
    render(<Home />)
    expect(screen.getByRole("heading", { level: 1, name: "BhuiyaECom" })).toBeInTheDocument()
  })

  it("links to the admin screens", () => {
    render(<Home />)
    expect(screen.getByRole("link", { name: /open the admin/i })).toHaveAttribute("href", "/admin")
  })
})
