// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { installDialog, requestClose, uninstallDialog } from "@/shop/testing/dialog"
import { Sheet } from "./Sheet"

beforeEach(installDialog)
afterEach(uninstallDialog)

const sheet = (over: Partial<Parameters<typeof Sheet>[0]> = {}) => (
  <Sheet open={false} onClose={() => {}} title="Your bag" {...over}>
    <p>Three items</p>
  </Sheet>
)
const dialogOf = (container: HTMLElement) => container.querySelector("dialog") as HTMLDialogElement

describe("Sheet", () => {
  it("is a closed dialog until asked to open", () => {
    const { container } = render(sheet())
    expect(dialogOf(container).open).toBe(false)
  })

  it("opens as a modal dialog named by its title (a heading), with the content inside", () => {
    const { container, rerender } = render(sheet())
    rerender(sheet({ open: true }))
    const dialog = dialogOf(container)
    expect(dialog.open).toBe(true)
    expect(screen.getByRole("dialog", { name: "Your bag" })).toBe(dialog)
    expect(screen.getByRole("heading", { name: "Your bag" })).toBeInTheDocument()
    expect(screen.getByText("Three items")).toBeInTheDocument()
    expect(dialog).not.toHaveAttribute("role")
    expect(dialog).not.toHaveAttribute("aria-modal")
  })

  it("is light-dismissable (a click outside closes it) and shows from the side it is given", () => {
    const { container } = render(sheet({ side: "bottom" }))
    expect(dialogOf(container)).toHaveAttribute("closedby", "any")
    expect(dialogOf(container)).toHaveAttribute("data-side", "bottom")
  })

  it("can come from the start edge (a navigation drawer), full height", () => {
    const { container } = render(sheet({ side: "start" }))
    expect(dialogOf(container)).toHaveAttribute("data-side", "start")
    expect(dialogOf(container).className).toContain("h-dvh")
  })

  it("has a 44 px close button that closes it and tells the caller", async () => {
    const onClose = vi.fn()
    const { container } = render(sheet({ open: true, onClose }))
    await userEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(dialogOf(container).open).toBe(false)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("tells the caller when the browser closes it (Esc, the back gesture, a click on the backdrop)", () => {
    const onClose = vi.fn()
    const { container } = render(sheet({ open: true, onClose }))
    act(() => requestClose(dialogOf(container)))
    expect(dialogOf(container).open).toBe(false)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("closes when the caller sets open to false", () => {
    const { container, rerender } = render(sheet({ open: true }))
    rerender(sheet({ open: false }))
    expect(dialogOf(container).open).toBe(false)
  })

  it("moves the focus in when it opens and back to the button that opened it", () => {
    const opener = document.createElement("button")
    opener.textContent = "Open bag"
    document.body.append(opener)
    opener.focus()
    const { container, rerender } = render(sheet())
    rerender(sheet({ open: true }))
    expect(dialogOf(container).contains(document.activeElement)).toBe(true)
    rerender(sheet({ open: false }))
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it("lets a keyboard reach the scrolling content, so a list with no links can still be scrolled with the arrow keys", () => {
    render(sheet({ open: true }))
    const body = screen.getByText("Three items").parentElement
    expect(body).toHaveAttribute("tabindex", "0")
    expect(body).toHaveAccessibleName("Your bag")
  })

  it("can be a tall box that only Esc, the back gesture or its close button close (a form, so a stray click outside loses nothing)", () => {
    const onClose = vi.fn()
    const { container } = render(sheet({ open: true, onClose, side: "tall", dismiss: "request" }))
    const dialog = dialogOf(container)
    expect(dialog).toHaveAttribute("closedby", "closerequest")
    expect(dialog).toHaveAttribute("data-side", "tall")
    // a press and release far outside the box: Safari's stand-in for closedby must not close it either
    dialog.getBoundingClientRect = () => ({ left: 100, right: 200, top: 100, bottom: 200, x: 100, y: 100, width: 100, height: 100, toJSON: () => ({}) })
    act(() => {
      dialog.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 5, clientY: 5 }))
      dialog.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 5, clientY: 5 }))
    })
    expect(dialog.open).toBe(true)
    act(() => requestClose(dialog))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("puts an optional footer under the scrolling content", () => {
    render(sheet({ open: true, footer: <button type="button">Go to checkout</button> }))
    expect(screen.getByRole("button", { name: "Go to checkout" })).toBeInTheDocument()
  })
})
