// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Breadcrumb } from "./Breadcrumb"

const items = [{ label: "Home", href: "/" }, { label: "Rice", href: "/category/rice" }, { label: "Basmati rice", href: "/product/basmati" }]

// The breadcrumbs guide: a named nav with an ordered list; the last step is the current page; the dividers are drawn, not text.
describe("Breadcrumb", () => {
  it("is a named navigation with the steps in order", () => {
    render(<Breadcrumb items={items} />)
    const nav = screen.getByRole("navigation", { name: "You are here" })
    const list = within(nav).getByRole("list")
    expect(list.tagName.toLowerCase()).toBe("ol")
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Home", "Rice", "Basmati rice"])
  })

  it("links every step and marks the last one as the current page", () => {
    render(<Breadcrumb items={items} />)
    expect(screen.getByRole("link", { name: "Rice" })).toHaveAttribute("href", "/category/rice")
    expect(screen.getByRole("link", { name: "Rice" })).not.toHaveAttribute("aria-current")
    expect(screen.getByRole("link", { name: "Basmati rice" })).toHaveAttribute("aria-current", "page")
  })

  it("shows a step with no address as plain words; the last one still marked as the current page", () => {
    render(<Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Your order" }]} />)
    expect(screen.queryByRole("link", { name: "Your order" })).not.toBeInTheDocument()
    expect(screen.getByText("Your order")).toHaveAttribute("aria-current", "page")
  })

  it("takes another name when a page has two trails", () => {
    render(<Breadcrumb items={items} label="Category path" />)
    expect(screen.getByRole("navigation", { name: "Category path" })).toBeInTheDocument()
  })

  it("shows nothing for an empty trail", () => {
    const { container } = render(<Breadcrumb items={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
