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
})

describe("PageTitle", () => {
  it("is the one h1, the target of the skip link, reachable by script but not in the tab order", () => {
    render(<PageTitle>All products</PageTitle>)
    const title = screen.getByRole("heading", { level: 1, name: "All products" })
    expect(title).toHaveAttribute("id", "content")
    expect(title).toHaveAttribute("tabindex", "-1")
  })
})
