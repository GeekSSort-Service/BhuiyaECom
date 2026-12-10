// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { CategoryMegaMenu, HOVER_INTENT_MS } from "./CategoryMegaMenu"
import { MegaMenuContent } from "./MegaMenuContent"

// a closed popover hides its content from the accessibility tree: queries pass hidden: true
const tab = (name: string) => screen.getByRole("tab", { name, hidden: true })
const visiblePanel = () => {
  const panels = screen.getAllByRole("tabpanel", { hidden: true }).filter((p) => !p.hidden)
  expect(panels).toHaveLength(1)
  return panels[0] as HTMLElement
}

describe("CategoryMegaMenu", () => {
  afterEach(() => vi.useRealTimers())

  it("shows nothing when there are no categories", () => {
    const { container } = render(<CategoryMegaMenu categories={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("is a button that controls a native popover placed right after it, with no menu roles (these are links)", () => {
    render(<CategoryMegaMenu categories={shellTree} />)
    const button = screen.getByRole("button", { name: "Shop by category" })
    const panel = button.nextElementSibling as HTMLElement
    expect(panel).toHaveAttribute("popover", "auto")
    expect(button).toHaveAttribute("popovertarget", panel.id)
    expect(button).toHaveAttribute("aria-controls", panel.id)
    expect(document.querySelector('[role="menu"], [role="menuitem"], [aria-haspopup]')).toBeNull()
  })

  it("lists the top categories as a vertical list of tabs, the first one chosen and the only one in the tab order", () => {
    render(<CategoryMegaMenu categories={shellTree} />)
    const list = screen.getByRole("tablist", { name: "Categories", hidden: true })
    expect(list).toHaveAttribute("aria-orientation", "vertical")
    const tabs = within(list).getAllByRole("tab", { hidden: true })
    expect(tabs.map((t) => t.textContent)).toEqual(shellTree.map((c) => c.name))
    expect(tabs[0]).toHaveAttribute("aria-selected", "true")
    expect(tabs.filter((t) => t.tabIndex === 0)).toEqual([tabs[0]])
  })

  it("shows the chosen category's sub-categories and their children as links, with a See all link", () => {
    render(<CategoryMegaMenu categories={shellTree} />)
    const panel = visiblePanel()
    const link = (name: string) => within(panel).getByRole("link", { name, hidden: true })
    expect(link("See all Fruit & Vegetables")).toHaveAttribute("href", "/category/fruit-and-vegetables")
    expect(link("Fresh fruit")).toHaveAttribute("href", "/category/fresh-fruit")
    expect(link("Bananas")).toHaveAttribute("href", "/category/bananas")
    expect(within(panel).queryByRole("link", { name: "Chicken", hidden: true })).toBeNull()
  })

  it("keeps every category's links in the page (server HTML), hiding the ones not chosen", () => {
    render(<CategoryMegaMenu categories={shellTree} />)
    const panels = screen.getAllByRole("tabpanel", { hidden: true })
    expect(panels).toHaveLength(shellTree.length)
    expect(panels.filter((p) => p.hidden)).toHaveLength(shellTree.length - 1)
  })

  it("chooses a category on click", async () => {
    render(<CategoryMegaMenu categories={shellTree} />)
    await userEvent.click(tab("Drinks"))
    expect(tab("Drinks")).toHaveAttribute("aria-selected", "true")
    expect(within(visiblePanel()).getByRole("link", { name: "See all Drinks", hidden: true })).toBeInTheDocument()
  })

  // the panel's inside on its own: a closed popover cannot hold the focus (jsdom knows that much), an open one can
  it("moves between top categories with the arrow keys, Home and End, and the choice follows the focus", async () => {
    render(<MegaMenuContent categories={shellTree} />)
    act(() => tab("Fruit & Vegetables").focus())
    await userEvent.keyboard("{ArrowDown}")
    expect(tab("Meat & Fish")).toHaveFocus()
    expect(tab("Meat & Fish")).toHaveAttribute("aria-selected", "true")
    await userEvent.keyboard("{End}")
    expect(tab("Household & cleaning")).toHaveFocus()
    await userEvent.keyboard("{ArrowDown}")
    expect(tab("Fruit & Vegetables")).toHaveFocus()
    await userEvent.keyboard("{ArrowUp}")
    expect(tab("Household & cleaning")).toHaveFocus()
    await userEvent.keyboard("{Home}")
    expect(tab("Fruit & Vegetables")).toHaveAttribute("aria-selected", "true")
    await userEvent.keyboard("{ArrowRight}")
    expect(screen.getByRole("link", { name: "See all Fruit & Vegetables" })).toHaveFocus()
  })

  it("chooses a category the pointer rests on, but not one it only passes over", () => {
    vi.useFakeTimers()
    render(<CategoryMegaMenu categories={shellTree} />)
    fireEvent.pointerEnter(tab("Bakery"))
    fireEvent.pointerLeave(tab("Bakery"))
    act(() => vi.advanceTimersByTime(HOVER_INTENT_MS + 10))
    expect(tab("Bakery")).toHaveAttribute("aria-selected", "false")
    fireEvent.pointerEnter(tab("Drinks"))
    act(() => vi.advanceTimersByTime(HOVER_INTENT_MS + 10))
    expect(tab("Drinks")).toHaveAttribute("aria-selected", "true")
  })

  it("opens on the category the shopper is in", () => {
    render(<CategoryMegaMenu categories={shellTree} currentHandle="drinks" />)
    expect(tab("Drinks")).toHaveAttribute("aria-selected", "true")
  })
})
