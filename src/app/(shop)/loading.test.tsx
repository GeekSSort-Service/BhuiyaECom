// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import Loading from "./loading"

describe("the shop's loading page", () => {
  it("says once that it is loading, politely, and keeps the room of the page with grey shapes the screen reader skips", () => {
    const { container } = render(<Loading />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading")
    expect(container.querySelectorAll("[data-shape='card']").length).toBeGreaterThanOrEqual(4)
    expect(container.querySelectorAll("[aria-hidden='true'][data-shape]").length).toBe(container.querySelectorAll("[data-shape]").length)
  })
})
