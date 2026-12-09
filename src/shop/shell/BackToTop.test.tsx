// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BackToTop, SHOW_AFTER_PX } from "./BackToTop"

const scrollTo = vi.fn()
const motion = (reduce: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }))
const scrollBy = (y: number) => {
  Object.defineProperty(window, "scrollY", { configurable: true, value: y })
  act(() => {
    fireEvent.scroll(window)
  })
}

beforeEach(() => {
  vi.stubGlobal("scrollTo", scrollTo)
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => (fn(0), 0))
  motion(false)
})
afterEach(() => {
  vi.unstubAllGlobals()
  scrollTo.mockReset()
  scrollBy(0)
})

describe("BackToTop", () => {
  it("stays out of sight and out of the tab order near the top of the page", () => {
    render(<BackToTop />)
    const button = screen.getByRole("button", { name: "Back to top", hidden: true })
    expect(button.closest("[inert]")).not.toBeNull()
  })

  it("appears once the shopper has scrolled a good way down", () => {
    render(<BackToTop />)
    scrollBy(SHOW_AFTER_PX + 1)
    expect(screen.getByRole("button", { name: "Back to top" }).closest("[inert]")).toBeNull()
  })

  it("scrolls to the top (smoothly only when motion is allowed) and moves the focus to the page's start", async () => {
    document.body.insertAdjacentHTML("afterbegin", '<h1 id="content" tabindex="-1">Page</h1>')
    render(<BackToTop />)
    scrollBy(SHOW_AFTER_PX + 1)
    await userEvent.click(screen.getByRole("button", { name: "Back to top" }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" })
    expect(document.getElementById("content")).toHaveFocus()
    document.getElementById("content")?.remove()
  })

  it("jumps without the smooth scroll when the shopper asked for less motion", async () => {
    motion(true)
    render(<BackToTop />)
    scrollBy(SHOW_AFTER_PX + 1)
    await userEvent.click(screen.getByRole("button", { name: "Back to top" }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" })
  })
})
