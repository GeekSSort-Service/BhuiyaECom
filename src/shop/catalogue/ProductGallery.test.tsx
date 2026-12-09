// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { ProductGallery } from "./ProductGallery"

const three = [{ id: "a", url: "https://x/a.jpg" }, { id: "b", url: "https://x/b.jpg" }, { id: "c", url: "https://x/c.jpg" }]

describe("ProductGallery", () => {
  it("shows one picture as just a picture: no group, no thumbnails", () => {
    render(<ProductGallery images={three.slice(0, 1)} title="Rice" />)
    expect(screen.getAllByRole("img")).toHaveLength(1)
    expect(screen.queryByRole("group", { name: "Pictures of Rice" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("keeps the room with the drawn bag when there is no picture", () => {
    const { container } = render(<ProductGallery images={[]} title="Rice" />)
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(container.querySelector(".media")).toHaveAttribute("aria-hidden", "true")
  })

  it("makes several pictures a named, focusable row with one thumbnail button per picture, the first marked current", () => {
    render(<ProductGallery images={three} title="Rice" />)
    expect(screen.getByRole("group", { name: "Pictures of Rice" })).toHaveAttribute("tabindex", "0")
    const thumbs = screen.getAllByRole("button", { name: /show picture/i })
    expect(thumbs.map((b) => b.getAttribute("aria-label"))).toEqual(["Show picture 1 of 3", "Show picture 2 of 3", "Show picture 3 of 3"])
    expect(thumbs[0]).toHaveAttribute("aria-current", "true")
    expect(screen.getAllByRole("img")).toHaveLength(3) // the thumbnails' pictures are decorative
  })

  it("loads the first picture at once with high priority and the rest lazily", () => {
    render(<ProductGallery images={three} title="Rice" />)
    const [first, second] = screen.getAllByRole("img")
    expect(first).toHaveAttribute("fetchpriority", "high")
    expect(second).toHaveAttribute("loading", "lazy")
  })

  it("moves to a picture from its thumbnail and with the arrow keys", async () => {
    const scrollTo = vi.fn()
    Element.prototype.scrollTo = scrollTo
    render(<ProductGallery images={three} title="Rice" />)
    await userEvent.click(screen.getByRole("button", { name: "Show picture 3 of 3" }))
    expect(screen.getByRole("button", { name: "Show picture 3 of 3" })).toHaveAttribute("aria-current", "true")
    fireEvent.keyDown(screen.getByRole("group", { name: "Pictures of Rice" }), { key: "ArrowLeft" })
    expect(screen.getByRole("button", { name: "Show picture 2 of 3" })).toHaveAttribute("aria-current", "true")
    expect(scrollTo).toHaveBeenCalled()
  })
})
