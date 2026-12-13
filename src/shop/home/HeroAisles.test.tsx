// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { MenuCategory } from "@/shop/shell/types"
import { HeroAisles } from "./HeroAisles"

const department = (n: number, subs: string[] = []): MenuCategory => ({
  id: `d${n}`,
  name: `Department ${n}`,
  handle: `department-${n}`,
  children: subs.map((s, i) => ({ id: `d${n}s${i}`, name: s, handle: s.toLowerCase().replace(/\W+/g, "-") })),
})
const twelve = Array.from({ length: 12 }, (_, i) => department(i + 1, i === 0 ? ["Rice", "Noodles & Pasta"] : []))
const rows = () => within(screen.getByRole("navigation", { name: "Browse categories" })).getAllByRole("listitem").filter((li) => li.parentElement?.parentElement?.tagName === "NAV")

// The `navbar` guide's nested site navigation: each department is a link, and one with sub-categories has a button with
// aria-controls whose native popover="auto" panel comes right after it (Esc, light dismiss and focus return are the browser's).
describe("HeroAisles", () => {
  it("lists every department, in the order given, as a link to its page", () => {
    render(<HeroAisles categories={twelve} />)
    expect(rows()).toHaveLength(12)
    expect(within(rows()[11]).getByRole("link", { name: "Department 12" })).toHaveAttribute("href", "/category/department-12")
  })

  it("gives a department with sub-categories a button that controls a popover right after it", () => {
    render(<HeroAisles categories={twelve} />)
    const button = screen.getByRole("button", { name: "Department 1: sub-categories" })
    const panel = button.nextElementSibling as HTMLElement
    expect(panel).toHaveAttribute("popover", "auto")
    expect(button).toHaveAttribute("popovertarget", panel.id)
    expect(button).toHaveAttribute("aria-controls", panel.id)
    expect(button).toHaveAttribute("aria-expanded", "false")
  })

  it("puts the sub-categories and a 'See all' link in the panel", () => {
    render(<HeroAisles categories={twelve} />)
    const panel = screen.getByRole("button", { name: "Department 1: sub-categories" }).nextElementSibling as HTMLElement
    // hidden: a closed popover is out of the accessibility tree until it opens
    expect(within(panel).getByRole("link", { name: "Noodles & Pasta", hidden: true })).toHaveAttribute("href", "/category/noodles-pasta")
    expect(within(panel).getByRole("link", { name: "See all Department 1", hidden: true })).toHaveAttribute("href", "/category/department-1")
  })

  it("has no button for a department without sub-categories, and no menu roles", () => {
    render(<HeroAisles categories={twelve} />)
    expect(screen.getAllByRole("button")).toHaveLength(1)
    expect(document.querySelector('[role="menu"], [role="menuitem"], [aria-haspopup]')).toBeNull()
  })
})
