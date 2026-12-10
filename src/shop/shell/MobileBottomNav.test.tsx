// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { MobileBottomNav } from "./MobileBottomNav"

const nav = () => screen.getByRole("navigation", { name: "Shop" })

describe("MobileBottomNav", () => {
  it("is a navigation with Home, Search, Bag and Account links and a Categories button, in that order", () => {
    render(<MobileBottomNav onCategories={() => {}} />)
    const items = [...nav().querySelectorAll("a, button")]
    expect(items.map((i) => i.textContent)).toEqual(["Home", "Categories", "Search", "Bag", "Account"])
    expect(within(nav()).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/")
    expect(within(nav()).getByRole("link", { name: "Search" })).toHaveAttribute("href", "/search")
    expect(within(nav()).getByRole("link", { name: /^Bag/ })).toHaveAttribute("href", "/bag")
    expect(within(nav()).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account")
  })

  it("marks the page the shopper is on", () => {
    render(<MobileBottomNav onCategories={() => {}} current="search" />)
    expect(within(nav()).getByRole("link", { name: "Search" })).toHaveAttribute("aria-current", "page")
    expect(within(nav()).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current")
  })

  it("opens the categories through the callback and says whether they are open", async () => {
    const onCategories = vi.fn()
    const { rerender } = render(<MobileBottomNav onCategories={onCategories} />)
    const button = within(nav()).getByRole("button", { name: "Categories" })
    expect(button).toHaveAttribute("aria-expanded", "false")
    await userEvent.click(button)
    expect(onCategories).toHaveBeenCalledOnce()
    rerender(<MobileBottomNav onCategories={onCategories} categoriesOpen />)
    expect(button).toHaveAttribute("aria-expanded", "true")
  })

  it("shows the bag count as a badge and in the link's name; no badge when the bag is empty", () => {
    const { rerender } = render(<MobileBottomNav onCategories={() => {}} bagCount={3} />)
    expect(within(nav()).getByRole("link", { name: "Bag, 3 items" })).toBeInTheDocument()
    rerender(<MobileBottomNav onCategories={() => {}} bagCount={0} />)
    expect(within(nav()).getByRole("link", { name: "Bag" })).toBeInTheDocument()
  })

  it("steps aside while a text field has the focus (the phone keyboard is open), and comes back after", () => {
    render(
      <>
        <input aria-label="Search products" />
        <input type="checkbox" aria-label="SMS" />
        <MobileBottomNav onCategories={() => {}} />
      </>,
    )
    const root = nav().closest("[data-bottom-nav]") as HTMLElement
    act(() => screen.getByRole("textbox").focus())
    expect(root).toHaveAttribute("data-keyboard", "open")
    expect(root).toHaveAttribute("inert")
    act(() => screen.getByRole("checkbox").focus())
    expect(root).not.toHaveAttribute("data-keyboard")
    expect(root).not.toHaveAttribute("inert")
  })

  it("is only for phones and marks itself so the page can keep room for it (--bottom-nav-h)", () => {
    render(<MobileBottomNav onCategories={() => {}} />)
    const root = nav().closest("[data-bottom-nav]") as HTMLElement
    expect(root.className).toContain("md:hidden")
    expect(root.className).toContain("h-(--bottom-nav-h)")
  })
})
