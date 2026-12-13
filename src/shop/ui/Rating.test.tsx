// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { RatingInput, RatingStars } from "./Rating"

describe("RatingStars", () => {
  it("says the rating in words; the drawn stars are hidden from screen readers", () => {
    const { container } = render(<RatingStars value={4.5} count={12} />)
    expect(container).toHaveTextContent("4.5 out of 5 from 12 reviews")
    for (const svg of container.querySelectorAll("svg")) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it("rounds to the nearest half star and keeps inside 0 to 5", () => {
    const { container, rerender } = render(<RatingStars value={3.74} />)
    expect(container).toHaveTextContent("3.5 out of 5")
    expect(container.querySelectorAll('[data-fill="full"]')).toHaveLength(3)
    expect(container.querySelectorAll('[data-fill="half"]')).toHaveLength(1)
    rerender(<RatingStars value={7} />)
    expect(container).toHaveTextContent("5 out of 5")
    rerender(<RatingStars value={-1} />)
    expect(container).toHaveTextContent("0 out of 5")
  })

  it("with `precise`, still draws half stars but says the real average to one decimal (a summary that prints 4.3 must not read 4.5)", () => {
    const { container } = render(<RatingStars value={4.34} count={12} precise />)
    expect(container).toHaveTextContent("4.3 out of 5 from 12 reviews")
    expect(container.querySelectorAll('[data-fill="full"]')).toHaveLength(4)
    expect(container.querySelectorAll('[data-fill="half"]')).toHaveLength(1)
  })

  it("with `starsOnly`, draws just the stars: the words are still said to a screen reader, and no number is printed beside them", () => {
    const { container } = render(<RatingStars value={4.34} precise starsOnly />)
    expect(screen.getByText("4.3 out of 5")).toHaveClass("sr-only")
    expect(container.querySelector('[aria-hidden="true"].tabular-nums')).toBeNull()
  })

  it("says one review, and says when there are none yet", () => {
    const { container, rerender } = render(<RatingStars value={4} count={1} />)
    expect(screen.getByText("4 out of 5 from 1 review")).toBeInTheDocument()
    rerender(<RatingStars value={0} count={0} />)
    expect(container).toHaveTextContent("No reviews yet")
  })
})

describe("RatingInput", () => {
  it("is a named group of five real radio buttons, one per star", () => {
    render(<RatingInput legend="Your rating" name="rating" />)
    expect(screen.getByRole("group", { name: "Your rating" })).toBeInTheDocument()
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["1", "2", "3", "4", "5"])
    expect(screen.getByRole("radio", { name: "1 star" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "5 stars" })).toBeInTheDocument()
  })

  it("picks a rating with a click on a star or the arrow keys", async () => {
    render(<RatingInput legend="Your rating" name="rating" defaultValue={3} />)
    expect(screen.getByRole("radio", { name: "3 stars" })).toBeChecked()
    await userEvent.click(screen.getByRole("radio", { name: "5 stars" }))
    expect(screen.getByRole("radio", { name: "5 stars" })).toBeChecked()
    await userEvent.keyboard("{ArrowLeft}")
    expect(screen.getByRole("radio", { name: "4 stars" })).toBeChecked()
  })

  it("shows an error in words and reads it with the group", () => {
    render(<RatingInput legend="Your rating" name="rating" error="Choose a rating" required />)
    expect(screen.getByRole("group", { name: "Your rating" })).toHaveAccessibleDescription("Error: Choose a rating")
    expect(screen.getByRole("radio", { name: "1 star" })).toBeRequired()
  })
})
