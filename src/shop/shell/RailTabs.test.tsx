// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { shellProducts } from "@/shop/testing/shell-fixtures"
import { RailTabs } from "./RailTabs"

const tabs = [
  { id: "best", label: "Best sellers", products: shellProducts(4, 0), seeAllHref: "/search?sort=best" },
  { id: "new", label: "New", products: shellProducts(3, 4), seeAllHref: "/search?sort=new" },
  { id: "offers", label: "Offers", products: shellProducts(2, 8, { wasMinor: 2000 }) },
]
const rail = () => render(<RailTabs id="home" title="Popular now" tabs={tabs} />)
const tab = (name: string) => screen.getByRole("tab", { name })

describe("RailTabs", () => {
  it("shows nothing when no tab has products, and leaves out tabs that are empty", () => {
    const { container, rerender } = render(<RailTabs id="x" title="Popular" tabs={[{ id: "a", label: "A", products: [] }]} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<RailTabs id="x" title="Popular" tabs={[...tabs, { id: "empty", label: "Empty", products: [] }]} />)
    expect(screen.queryByRole("tab", { name: "Empty" })).toBeNull()
  })

  it("is a titled section with a tab list named by the title; the first tab is chosen and the only one in the tab order", () => {
    rail()
    expect(screen.getByRole("heading", { level: 2, name: "Popular now" })).toBeInTheDocument()
    const list = screen.getByRole("tablist", { name: "Popular now" })
    const all = within(list).getAllByRole("tab")
    expect(all.map((t) => t.textContent)).toEqual(["Best sellers", "New", "Offers"])
    expect(all[0]).toHaveAttribute("aria-selected", "true")
    expect(all.map((t) => t.tabIndex)).toEqual([0, -1, -1])
  })

  it("renders every panel's products in the page and hides the ones not chosen", () => {
    rail()
    const panels = screen.getAllByRole("tabpanel", { hidden: true })
    expect(panels).toHaveLength(3)
    expect(panels.map((p) => p.hidden)).toEqual([false, true, true])
    // a hidden panel has no computed name: check what names it
    expect(document.getElementById(panels[1]?.getAttribute("aria-labelledby") ?? "")).toHaveTextContent("New")
    expect(within(panels[1] as HTMLElement).getAllByRole("article", { hidden: true })).toHaveLength(3)
  })

  it("moves with the arrow keys (wrapping), Home and End; the choice follows the focus", async () => {
    rail()
    act(() => tab("Best sellers").focus())
    await userEvent.keyboard("{ArrowRight}")
    expect(tab("New")).toHaveFocus()
    expect(tab("New")).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("New")
    await userEvent.keyboard("{End}")
    expect(tab("Offers")).toHaveFocus()
    await userEvent.keyboard("{ArrowRight}")
    expect(tab("Best sellers")).toHaveFocus()
    await userEvent.keyboard("{ArrowLeft}")
    expect(tab("Offers")).toHaveFocus()
    await userEvent.keyboard("{Home}")
    expect(tab("Best sellers")).toHaveAttribute("aria-selected", "true")
  })

  it("points See all at the chosen tab, and hides it for a tab with nowhere to go", async () => {
    rail()
    expect(screen.getByRole("link", { name: "See all Best sellers" })).toHaveAttribute("href", "/search?sort=best")
    await userEvent.click(tab("New"))
    expect(screen.getByRole("link", { name: "See all New" })).toHaveAttribute("href", "/search?sort=new")
    await userEvent.click(tab("Offers"))
    expect(screen.queryByRole("link", { name: /^See all/ })).toBeNull()
  })
})
