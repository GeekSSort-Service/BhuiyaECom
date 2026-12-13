// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { CategoryHero } from "./CategoryHero"

const link = (name: string, handle: string) => ({ id: `pcat_${handle}`, name, handle })
const kids = [link("Soft Drinks", "soft-drinks"), link("Water", "water")]
const drinks = { name: "Drinks", handle: "drinks", imageUrl: null, children: kids, parent: null }
const water = { name: "Water", handle: "water", imageUrl: null, children: [], parent: { ...link("Drinks", "drinks"), children: kids } }
const hero = (container: HTMLElement) => container.querySelector(".cat-hero") as HTMLElement

describe("CategoryHero", () => {
  it("names the category as the page's one h1, where the skip link lands", () => {
    render(<CategoryHero category={drinks} />)
    expect(screen.getByRole("heading", { level: 1, name: "Drinks" })).toHaveAttribute("id", "content")
  })

  it("shows a department's way back: Home, then the department as the current page", () => {
    render(<CategoryHero category={drinks} />)
    const trail = screen.getByRole("navigation", { name: "You are here" })
    expect(within(trail).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Home", "/"], ["Drinks", "/category/drinks"]])
    expect(within(trail).getByRole("link", { name: "Drinks" })).toHaveAttribute("aria-current", "page")
  })

  it("shows a sub-category's way back through its department", () => {
    render(<CategoryHero category={water} />)
    const trail = screen.getByRole("navigation", { name: "You are here" })
    expect(within(trail).getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Drinks", "Water"])
    expect(within(trail).getByRole("link", { name: "Drinks" })).toHaveAttribute("href", "/category/drinks")
    expect(within(trail).getByRole("link", { name: "Water" })).toHaveAttribute("aria-current", "page")
  })

  it("lists a department's sub-categories after 'All', which is the page the shopper is on", () => {
    render(<CategoryHero category={drinks} />)
    const chips = within(screen.getByRole("navigation", { name: "Sub-categories" })).getAllByRole("link")
    expect(chips.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["All", "/category/drinks", "page"],
      ["Soft Drinks", "/category/soft-drinks", null],
      ["Water", "/category/water", null],
    ])
  })

  it("lists a sub-category's siblings, with the one the shopper is on marked", () => {
    render(<CategoryHero category={water} />)
    const sub = screen.getByRole("navigation", { name: "Sub-categories" })
    expect(within(sub).getByRole("link", { name: "All" })).not.toHaveAttribute("aria-current")
    expect(within(sub).getByRole("link", { name: "Water" })).toHaveAttribute("aria-current", "page")
    expect(within(sub).getByRole("link", { name: "Soft Drinks" })).toHaveAttribute("href", "/category/soft-drinks")
  })

  it("has no sub-category row for a department without any", () => {
    render(<CategoryHero category={{ ...drinks, children: [] }} />)
    expect(screen.queryByRole("navigation", { name: "Sub-categories" })).not.toBeInTheDocument()
  })

  it("says how many products there are, in words that fit the number, and nothing when none or unknown", () => {
    const { rerender } = render(<CategoryHero category={drinks} count={12} />)
    expect(screen.getByText("12 products")).toBeInTheDocument()
    rerender(<CategoryHero category={drinks} count={1} />)
    expect(screen.getByText("1 product")).toBeInTheDocument()
    rerender(<CategoryHero category={drinks} count={0} />)
    expect(screen.queryByText(/product/)).not.toBeInTheDocument()
    rerender(<CategoryHero category={drinks} />)
    expect(screen.queryByText(/product/)).not.toBeInTheDocument()
  })

  it("draws the department's picture, hidden from screen readers, when the owner has set none", () => {
    const { container } = render(<CategoryHero category={drinks} />)
    const art = container.querySelector(".cat-hero-art") as HTMLElement
    expect(art).toHaveAttribute("aria-hidden", "true")
    expect(art.querySelector("svg")).not.toBeNull()
    expect(art.querySelector("img")).toBeNull()
  })

  it("shows the owner's picture instead, as decoration with a fixed size", () => {
    const { container } = render(<CategoryHero category={{ ...drinks, imageUrl: "http://img.test/drinks.jpg" }} />)
    const img = container.querySelector(".cat-hero-art img") as HTMLImageElement
    expect(img).toHaveAttribute("src", "http://img.test/drinks.jpg")
    expect(img).toHaveAttribute("alt", "")
    expect(img).toHaveAttribute("width")
    expect(img).toHaveAttribute("height")
  })

  it("takes its tint from the department, so a sub-category looks like its department", () => {
    const one = render(<CategoryHero category={drinks} />)
    expect(hero(one.container)).toHaveAttribute("data-tone", "bottle")
    one.unmount()
    const two = render(<CategoryHero category={water} />)
    expect(hero(two.container)).toHaveAttribute("data-tone", "bottle")
  })

  it("falls back to the plain shop tint for a department no drawing fits", () => {
    const { container } = render(<CategoryHero category={{ ...drinks, name: "Zebra goods" }} />)
    expect(hero(container)).toHaveAttribute("data-tone", "plain")
  })
})
