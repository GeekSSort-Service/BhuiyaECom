// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { OwnerPageView } from "./OwnerPageView"

const page = {
  slug: "terms",
  title: "Terms of sale",
  updatedAt: "2026-11-30T20:00:00Z",
  html: "<p>Opening words.</p><h2>Orders</h2><p>First.</p><p>Second.</p><ul><li>One</li></ul><p>See <a href=\"/help\">the help centre</a>.</p>",
}

describe("OwnerPageView", () => {
  it("is an article with the page title as the one h1 and the body's headings as h2", () => {
    render(<OwnerPageView page={page} timeZone="Pacific/Port_Moresby" />)
    expect(screen.getByRole("article")).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1, name: "Terms of sale" })).toHaveAttribute("id", "content")
    expect(screen.getByRole("heading", { level: 2, name: "Orders" })).toBeInTheDocument()
    expect(screen.getAllByRole("heading")).toHaveLength(2)
  })

  it("shows the body's paragraphs, list and links as the server's HTML gives them", () => {
    render(<OwnerPageView page={page} timeZone="Pacific/Port_Moresby" />)
    for (const text of ["Opening words.", "First.", "Second."]) expect(screen.getByText(text).tagName).toBe("P")
    expect(screen.getByRole("listitem")).toHaveTextContent("One")
    expect(screen.getByRole("link", { name: "the help centre" })).toHaveAttribute("href", "/help")
  })

  it("says when it was last updated, by the shop's clock, in a time element", () => {
    render(<OwnerPageView page={page} timeZone="Pacific/Port_Moresby" />)
    const when = screen.getByText("1 Dec 2026")
    expect(when.tagName).toBe("TIME")
    expect(when).toHaveAttribute("datetime", "2026-11-30T20:00:00Z")
    expect(when.parentElement).toHaveTextContent("Last updated 1 Dec 2026")
  })

  it("leaves the date out when the page has none", () => {
    render(<OwnerPageView page={{ ...page, updatedAt: null }} timeZone="Pacific/Port_Moresby" />)
    expect(screen.queryByText(/Last updated/)).not.toBeInTheDocument()
  })
})
