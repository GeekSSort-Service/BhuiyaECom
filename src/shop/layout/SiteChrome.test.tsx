// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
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

  it("links the help centre and the delivery area under Help", () => {
    render(<SiteFooter />)
    expect(screen.getByRole("link", { name: "Help centre" })).toHaveAttribute("href", "/help")
    expect(screen.getByRole("link", { name: "Where we deliver" })).toHaveAttribute("href", "/coverage")
  })

  it("only links to the shop's own pages: no invented phone numbers, e-mail or social accounts", () => {
    render(<SiteFooter />)
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href") ?? "")
    for (const href of hrefs) expect(href).toMatch(/^\/(search|track|category|help|coverage|admin)?$/)
  })

  it("shows no Legal nav when no legal page is published (the default)", () => {
    const { rerender } = render(<SiteFooter />)
    expect(screen.queryByRole("navigation", { name: "Legal" })).not.toBeInTheDocument()
    rerender(<SiteFooter legalPages={[]} />)
    expect(screen.queryByRole("navigation", { name: "Legal" })).not.toBeInTheDocument()
  })

  it("links only the legal pages it is given, with our own labels, in the order given", () => {
    render(<SiteFooter legalPages={["terms", "delivery-policy"]} />)
    const nav = screen.getByRole("navigation", { name: "Legal" })
    const links = within(nav).getAllByRole("link")
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Terms and conditions", "/pages/terms"],
      ["Delivery policy", "/pages/delivery-policy"],
    ])
    expect(screen.queryByRole("link", { name: "Privacy policy" })).not.toBeInTheDocument()
  })

  it("labels all four known pages", () => {
    render(<SiteFooter legalPages={["terms", "privacy", "returns", "delivery-policy"]} />)
    const nav = screen.getByRole("navigation", { name: "Legal" })
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Terms and conditions", "Privacy policy", "Returns and refunds", "Delivery policy"])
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
