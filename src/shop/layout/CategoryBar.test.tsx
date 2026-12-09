// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { CategoryNode } from "@/shop/catalogue/categories"
import { CategoryBar } from "./CategoryBar"

const tree: CategoryNode[] = [
  { id: "a", name: "Food", handle: "food", children: [{ id: "r", name: "Rice", handle: "rice" }, { id: "p", name: "Pulses", handle: "pulses" }] },
  { id: "b", name: "Baby Care", handle: "baby-care", children: [] },
]

// The `navbar` guide: one real <nav>, a button that controls a native popover list placed right after it, links stay in the tab
// order, and no menu roles (these are links, not commands).
describe("CategoryBar", () => {
  it("shows nothing when there are no categories (a button that opens an empty panel is worse than none)", () => {
    const { container } = render(<CategoryBar categories={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("is a labelled navigation with a button that controls the panel", () => {
    render(<CategoryBar categories={tree} />)
    const nav = screen.getByRole("navigation", { name: "Categories" })
    const button = within(nav).getByRole("button", { name: "Shop by category" })
    expect(button).toHaveAttribute("popovertarget", "category-menu")
    expect(button).toHaveAttribute("aria-controls", "category-menu")
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("puts the panel right after its button, as a popover, with no menu roles", () => {
    render(<CategoryBar categories={tree} />)
    const button = screen.getByRole("button", { name: "Shop by category" })
    const panel = button.nextElementSibling
    expect(panel).toHaveAttribute("id", "category-menu")
    expect(panel).toHaveAttribute("popover", "auto")
    expect(document.querySelector('[role="menu"], [role="menuitem"], [aria-haspopup]')).toBeNull()
  })

  it("lists every category and its children as links to the category pages", () => {
    render(<CategoryBar categories={tree} />)
    const panel = document.getElementById("category-menu") as HTMLElement
    // hidden: a closed popover is out of the accessibility tree until the button opens it
    const link = (name: string) => within(panel).getByRole("link", { name, hidden: true })
    expect(link("Food")).toHaveAttribute("href", "/category/food")
    expect(link("Rice")).toHaveAttribute("href", "/category/rice")
    expect(link("Baby Care")).toHaveAttribute("href", "/category/baby-care")
  })

  it("also shows the top-level categories as a row of links beside the button", () => {
    render(<CategoryBar categories={tree} />)
    const row = document.querySelector(".category-chips") as HTMLElement
    expect(within(row).getAllByRole("link").map((a) => a.textContent)).toEqual(["Food", "Baby Care"])
    expect(within(row).queryByRole("link", { name: "Rice" })).toBeNull()
  })
})
