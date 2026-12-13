// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { installDialog, uninstallDialog } from "@/shop/testing/dialog"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { CategoryDrawer } from "./CategoryDrawer"

beforeEach(installDialog)
afterEach(uninstallDialog)

const drawer = (open = true) => <CategoryDrawer open={open} onClose={() => {}} categories={shellTree} />
const dialog = () => screen.getByRole("dialog", { name: "Shop by category" })

describe("CategoryDrawer", () => {
  it("is a sheet from the start edge, named Shop by category", () => {
    render(drawer())
    expect(dialog()).toHaveAttribute("data-side", "start")
  })

  it("starts with the top categories: a button for each that has sub-categories, a link for one that has none", () => {
    render(<CategoryDrawer open onClose={() => {}} categories={[...shellTree, { id: "x", name: "Gift cards", handle: "gift-cards" }]} />)
    expect(within(dialog()).getByRole("heading", { level: 2, name: "All categories" })).toBeInTheDocument()
    expect(within(dialog()).getByRole("button", { name: /^Fruit & Vegetables/ })).toBeInTheDocument()
    expect(within(dialog()).getByRole("link", { name: "Gift cards" })).toHaveAttribute("href", "/category/gift-cards")
  })

  it("opens a category's sub-categories with a Back button (which takes the focus), a See all link and a spoken summary", async () => {
    render(drawer())
    await userEvent.click(within(dialog()).getByRole("button", { name: /^Fruit & Vegetables/ }))
    expect(within(dialog()).getByRole("heading", { level: 2, name: "Fruit & Vegetables" })).toBeInTheDocument()
    expect(within(dialog()).getByRole("button", { name: "Back to All categories" })).toHaveFocus()
    expect(within(dialog()).getByRole("link", { name: "See all Fruit & Vegetables" })).toHaveAttribute("href", "/category/fruit-and-vegetables")
    expect(within(dialog()).getByRole("link", { name: "Herbs & spices" })).toHaveAttribute("href", "/category/herbs-and-spices")
    expect(within(dialog()).getByRole("status")).toHaveTextContent("Fruit & Vegetables, 4 sub-categories")
  })

  it("goes down a third level and back, returning the focus to the row it came from", async () => {
    render(drawer())
    await userEvent.click(within(dialog()).getByRole("button", { name: /^Fruit & Vegetables/ }))
    await userEvent.click(within(dialog()).getByRole("button", { name: /^Fresh fruit/ }))
    expect(within(dialog()).getByRole("link", { name: "Bananas" })).toHaveAttribute("href", "/category/bananas")
    await userEvent.click(within(dialog()).getByRole("button", { name: "Back to Fruit & Vegetables" }))
    expect(within(dialog()).getByRole("button", { name: /^Fresh fruit/ })).toHaveFocus()
    await userEvent.click(within(dialog()).getByRole("button", { name: "Back to All categories" }))
    expect(within(dialog()).getByRole("button", { name: /^Fruit & Vegetables/ })).toHaveFocus()
  })

  it("says how many sub-categories a row opens", () => {
    render(drawer())
    expect(within(dialog()).getByRole("button", { name: /^Bakery/ })).toHaveAccessibleName("Bakery, 3 sub-categories")
  })

  it("starts again at the top the next time it opens", async () => {
    const { rerender } = render(drawer())
    await userEvent.click(within(dialog()).getByRole("button", { name: /^Drinks/ }))
    rerender(drawer(false))
    rerender(drawer(true))
    expect(within(dialog()).getByRole("heading", { level: 2, name: "All categories" })).toBeInTheDocument()
  })
})
