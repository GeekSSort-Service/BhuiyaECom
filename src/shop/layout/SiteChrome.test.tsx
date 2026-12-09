// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PageTitle } from "./PageTitle"
import { SiteFooter } from "./SiteFooter"

describe("SiteFooter", () => {
  it("is the page's content-info landmark", () => {
    render(<SiteFooter />)
    expect(screen.getByRole("contentinfo")).toBeInTheDocument()
  })

  it("has Shop, Help and About columns, each a titled group of links", () => {
    render(<SiteFooter />)
    for (const name of ["Shop", "Help", "About"]) expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Track an order" })).toHaveAttribute("href", "/track")
    expect(screen.getByRole("link", { name: "Search products" })).toHaveAttribute("href", "/search")
  })

  it("only links to the shop's own pages: no invented phone numbers, e-mail or social accounts", () => {
    render(<SiteFooter />)
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href") ?? "")
    for (const href of hrefs) expect(href).toMatch(/^\/(search|track|category|admin)?$/)
  })

  it("keeps the staff sign-in link", () => {
    render(<SiteFooter />)
    expect(screen.getByRole("link", { name: "Staff sign-in" })).toHaveAttribute("href", "/admin")
  })
})

describe("PageTitle", () => {
  it("is the one h1, the target of the skip link, reachable by script but not in the tab order", () => {
    render(<PageTitle>All products</PageTitle>)
    const title = screen.getByRole("heading", { level: 1, name: "All products" })
    expect(title).toHaveAttribute("id", "content")
    expect(title).toHaveAttribute("tabindex", "-1")
  })
})
