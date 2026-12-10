// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { SearchForm } from "./SearchForm"

// A plain form that goes to /search: it works without JavaScript, and the address can be shared.
describe("SearchForm", () => {
  it("is a search landmark that sends the words to the search page by GET", () => {
    render(<SearchForm />)
    const form = screen.getByRole("search")
    expect(form).toHaveAttribute("action", "/search")
    expect(form).toHaveAttribute("method", "get")
  })

  it("has a field that is named for a screen reader, not only by its placeholder", () => {
    render(<SearchForm />)
    const field = screen.getByRole("searchbox", { name: "Search products" })
    expect(field).toHaveAttribute("name", "q")
    expect(field).toHaveAttribute("placeholder")
  })

  it("has a submit button with a name (its icon is decorative)", () => {
    render(<SearchForm />)
    const button = screen.getByRole("button", { name: "Search" })
    expect(button).toHaveAttribute("type", "submit")
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("shows what was searched for, so it can be changed", () => {
    render(<SearchForm defaultValue="basmati rice" />)
    expect(screen.getByRole("searchbox")).toHaveValue("basmati rice")
  })
})
