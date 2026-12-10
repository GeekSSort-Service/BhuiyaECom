// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { CategoryNode } from "@/shop/catalogue/categories"

vi.mock("next/navigation", () => ({ usePathname: () => "/" }))

import { CategoryBar } from "./CategoryBar"
import { offerLinks } from "./offers"

const links = offerLinks({ popular: false, packs: false, collections: [] })

const tree: CategoryNode[] = [
  { id: "a", name: "Food", handle: "food", children: [{ id: "r", name: "Rice", handle: "rice" }, { id: "p", name: "Pulses", handle: "pulses" }] },
  { id: "b", name: "Baby Care", handle: "baby-care", children: [] },
]

// The `navbar` guide: one real <nav>, a button that controls a native popover list placed right after it, links stay in the tab
// order, and no menu roles (these are links, not commands).
describe("CategoryBar", () => {
  it("shows nothing when there are no categories and no offers (a button that opens an empty panel is worse than none)", () => {
    const { container } = render(<CategoryBar categories={[]} links={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  // two buttons say "Shop by category": the phone's (this panel) and the wide screen's tabbed menu; CSS shows one of them
  const phoneButton = () => document.querySelector('[popovertarget="category-menu"]') as HTMLElement

  it("is a labelled navigation with a button that controls the panel", () => {
    render(<CategoryBar categories={tree} links={links} />)
    const nav = screen.getByRole("navigation", { name: "Categories" })
    const button = phoneButton()
    expect(nav).toContainElement(button)
    expect(button).toHaveAccessibleName("Shop by category")
    expect(button).toHaveAttribute("popovertarget", "category-menu")
    expect(button).toHaveAttribute("aria-controls", "category-menu")
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("puts the panel right after its button, as a popover, with no menu roles", () => {
    render(<CategoryBar categories={tree} links={links} />)
    const button = phoneButton()
    const panel = button.nextElementSibling
    expect(panel).toHaveAttribute("id", "category-menu")
    expect(panel).toHaveAttribute("popover", "auto")
    expect(document.querySelector('[role="menu"], [role="menuitem"], [aria-haspopup]')).toBeNull()
  })

  it("lists every category and its children as links to the category pages", () => {
    render(<CategoryBar categories={tree} links={links} />)
    const panel = document.getElementById("category-menu") as HTMLElement
    // hidden: a closed popover is out of the accessibility tree until the button opens it
    const link = (name: string) => within(panel).getByRole("link", { name, hidden: true })
    expect(link("Food")).toHaveAttribute("href", "/category/food")
    expect(link("Rice")).toHaveAttribute("href", "/category/rice")
    expect(link("Baby Care")).toHaveAttribute("href", "/category/baby-care")
  })

  it("puts the offer pages beside the button, not the departments again (the menu already holds those)", () => {
    render(<CategoryBar categories={tree} links={links} />)
    const offers = screen.getByRole("navigation", { name: "Offers" })
    expect(within(offers).getAllByRole("link").map((a) => a.textContent)).toEqual(["Deals", "New arrivals"])
    const categories = screen.getByRole("navigation", { name: "Categories" })
    expect(categories).not.toContainElement(offers)
    expect(within(categories).queryByRole("link", { name: "Food" })).toBeNull() // only inside the closed panels
  })

  it("still shows the offers when the categories cannot be read", () => {
    render(<CategoryBar categories={[]} links={links} />)
    expect(screen.getByRole("navigation", { name: "Offers" })).toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Categories" })).toBeNull()
  })

  it("offers the wide screen a tabbed menu (one department at a time) instead of one long panel", () => {
    render(<CategoryBar categories={tree} links={links} />)
    const nav = screen.getByRole("navigation", { name: "Categories" })
    const wide = within(nav).getAllByRole("button", { name: "Shop by category" }).find((b) => b !== phoneButton()) as HTMLElement
    const panel = document.getElementById(wide.getAttribute("popovertarget") ?? "") as HTMLElement
    expect(panel).toHaveAttribute("popover", "auto")
    expect(within(panel).getByRole("tab", { name: "Food", hidden: true })).toBeInTheDocument()
  })
})
