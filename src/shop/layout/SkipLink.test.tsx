// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { SkipLink } from "./SkipLink"

describe("SkipLink", () => {
  it("is a link to the page's content, named 'Skip to content'", () => {
    render(<SkipLink />)
    const link = screen.getByRole("link", { name: "Skip to content" })
    expect(link).toHaveAttribute("href", "#content")
    expect(link).toHaveClass("skip-link") // the class keeps it off screen until it has the keyboard focus
  })
})
