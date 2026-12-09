// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PageTitle } from "./PageTitle"
import { SiteFooter } from "./SiteFooter"
import { SiteHeader } from "./SiteHeader"

describe("SiteHeader", () => {
  it("starts with a skip link that goes to the page title, before the repeated navigation", () => {
    render(<SiteHeader />)
    const links = screen.getAllByRole("link")
    expect(links[0]).toHaveAccessibleName(/skip to content/i)
    expect(links[0]).toHaveAttribute("href", "#content")
  })

  it("has the shop name as a link home, in a labelled navigation", () => {
    render(<SiteHeader />)
    expect(screen.getByRole("link", { name: "BhuiyaECom" })).toHaveAttribute("href", "/")
    expect(screen.getByRole("navigation", { name: /main/i })).toBeInTheDocument()
    expect(screen.getByRole("banner")).toBeInTheDocument()
  })
})

describe("SiteFooter", () => {
  it("is the page's content-info landmark", () => {
    render(<SiteFooter />)
    expect(screen.getByRole("contentinfo")).toBeInTheDocument()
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
