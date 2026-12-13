// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Pagination, pageFrom } from "./Pagination"

describe("pageFrom", () => {
  it("reads a page number, defaulting to the first for anything that is not a whole number of 1 or more", () => {
    expect(pageFrom("3")).toBe(3)
    for (const bad of [undefined, "", "0", "-2", "1.5", "abc", "2e3", ["4", "5"]]) expect(pageFrom(bad as never)).toBe(bad && Array.isArray(bad) ? 4 : 1)
  })

  it("caps absurd numbers so a made-up address cannot ask for a huge offset", () => {
    expect(pageFrom("99999999")).toBe(1000)
  })
})

describe("Pagination", () => {
  const hrefFor = (n: number) => `/category/rice?page=${n}`

  it("renders nothing when everything fits on one page", () => {
    const { container } = render(<Pagination page={1} pages={1} hrefFor={hrefFor} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("is a labelled navigation that says where you are", () => {
    render(<Pagination page={2} pages={5} hrefFor={hrefFor} />)
    expect(screen.getByRole("navigation", { name: "Pages" })).toBeInTheDocument()
    expect(screen.getByText("Page 2 of 5")).toBeInTheDocument()
  })

  it("links to the previous and next pages", () => {
    render(<Pagination page={2} pages={5} hrefFor={hrefFor} />)
    expect(screen.getByRole("link", { name: "Previous page" })).toHaveAttribute("href", "/category/rice?page=1")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/category/rice?page=3")
  })

  it("has no previous link on the first page and no next link on the last", () => {
    const { rerender } = render(<Pagination page={1} pages={3} hrefFor={hrefFor} />)
    expect(screen.queryByRole("link", { name: "Previous page" })).not.toBeInTheDocument()
    rerender(<Pagination page={3} pages={3} hrefFor={hrefFor} />)
    expect(screen.queryByRole("link", { name: "Next page" })).not.toBeInTheDocument()
  })
})
