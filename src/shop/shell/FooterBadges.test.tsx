// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AppBadges, PaymentBadges } from "./FooterBadges"

describe("PaymentBadges", () => {
  it("lists the ways to pay as words in a named list, nothing when there are none", () => {
    const { container, rerender } = render(<PaymentBadges methods={[]} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<PaymentBadges methods={["Cash on delivery", "Bank transfer"]} />)
    const list = screen.getByRole("list", { name: "Ways to pay" })
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash on delivery", "Bank transfer"])
  })
})

describe("AppBadges", () => {
  it("links to each app store in words (no store logos), nothing when there is no app", () => {
    const { container, rerender } = render(<AppBadges apps={[]} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<AppBadges apps={[{ store: "Google Play", href: "https://example.com/app" }]} />)
    const list = screen.getByRole("list", { name: "Get the app" })
    expect(within(list).getByRole("link", { name: "Get it on Google Play" })).toHaveAttribute("href", "https://example.com/app")
    expect(list.querySelector("img")).toBeNull()
  })
})
