// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { installDialog, uninstallDialog } from "@/shop/testing/dialog"
import { ProductGallery } from "./ProductGallery"

const three = [{ id: "a", url: "https://x/a.jpg" }, { id: "b", url: "https://x/b.jpg" }, { id: "c", url: "https://x/c.jpg" }]

describe("ProductGallery, the ribbon and the enlarged picture", () => {
  beforeEach(installDialog)
  afterEach(uninstallDialog)

  it("hangs the caller's ribbon on the picture", () => {
    render(<ProductGallery images={three} title="Rice" flag={<span data-testid="ribbon">K3 off</span>} />)
    expect(screen.getByTestId("ribbon")).toBeInTheDocument()
  })

  it("offers to enlarge the picture being shown, and not when there is no picture", () => {
    const { rerender } = render(<ProductGallery images={three} title="Rice" />)
    expect(screen.getByRole("button", { name: "Enlarge picture" })).toBeInTheDocument()
    rerender(<ProductGallery images={[]} title="Rice" />)
    expect(screen.queryByRole("button", { name: "Enlarge picture" })).not.toBeInTheDocument()
  })

  it("opens the picture large in a dialog named after the product, and closes it with its button", async () => {
    const user = userEvent.setup()
    const { container } = render(<ProductGallery images={three} title="Rice" />)
    const dialog = container.querySelector("dialog") as HTMLDialogElement
    expect(dialog).not.toHaveAttribute("open")
    await user.click(screen.getByRole("button", { name: "Enlarge picture" }))
    expect(dialog).toHaveAttribute("open")
    expect(dialog).toHaveAccessibleName("Rice, enlarged")
    expect(dialog.querySelector("img")).toHaveAttribute("alt", "Rice")
    await user.click(screen.getByRole("button", { name: "Close" }))
    expect(dialog).not.toHaveAttribute("open")
  })
})

describe("ProductGallery", () => {
  it("shows one picture as just a picture: no group, no thumbnails (only the enlarge button)", () => {
    render(<ProductGallery images={three.slice(0, 1)} title="Rice" />)
    expect(screen.getAllByRole("img")).toHaveLength(1)
    expect(screen.queryByRole("group", { name: "Pictures of Rice" })).not.toBeInTheDocument()
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Enlarge picture"])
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
