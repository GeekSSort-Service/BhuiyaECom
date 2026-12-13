// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { installDialog, uninstallDialog } from "@/shop/testing/dialog"
import { ProductZoom } from "./ProductZoom"

beforeEach(installDialog)
afterEach(uninstallDialog)

const zoom = () => render(<ProductZoom src="/rice.png" largeSrc="/rice-big.png" alt="Rice sample, 1 kg" />)

describe("ProductZoom", () => {
  it("is a button around the picture, named by the picture's alt text and what it does", () => {
    zoom()
    const button = screen.getByRole("button", { name: "Rice sample, 1 kg (enlarge picture)" })
    expect(within(button).getByRole("img", { name: "Rice sample, 1 kg" })).toHaveAttribute("src", "/rice.png")
    expect(button).toHaveAttribute("aria-haspopup", "dialog")
  })

  it("opens a dialog with the large picture in a box that scrolls both ways (pan), keeping the alt text", async () => {
    zoom()
    await userEvent.click(screen.getByRole("button", { name: /enlarge picture/ }))
    const dialog = screen.getByRole("dialog", { name: "Rice sample, 1 kg" })
    expect(dialog).toHaveAttribute("data-side", "center")
    const big = within(dialog).getByRole("img", { name: "Rice sample, 1 kg" })
    expect(big).toHaveAttribute("src", "/rice-big.png")
    const pan = within(dialog).getByRole("group", { name: "Picture, drag or scroll to look around" })
    expect(pan).toHaveAttribute("tabindex", "0")
    expect(pan.className).toContain("overflow-auto")
  })

  it("zooms in and out with buttons, within its limits", async () => {
    zoom()
    await userEvent.click(screen.getByRole("button", { name: /enlarge picture/ }))
    const dialog = screen.getByRole("dialog")
    const zoomIn = within(dialog).getByRole("button", { name: "Zoom in" })
    const zoomOut = within(dialog).getByRole("button", { name: "Zoom out" })
    const scale = () => within(dialog).getByRole("img").closest("[data-zoom]")?.getAttribute("data-zoom")
    expect(scale()).toBe("1")
    expect(zoomOut).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(zoomIn)
    await userEvent.click(zoomIn)
    expect(scale()).toBe("3")
    expect(zoomIn).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(zoomIn)
    expect(scale()).toBe("3")
    await userEvent.click(zoomOut)
    expect(scale()).toBe("2")
    expect(within(dialog).getByRole("status")).toHaveTextContent("Zoom 2x")
  })

  it("uses the same picture when there is no larger one", async () => {
    render(<ProductZoom src="/milk.png" alt="Milk sample" />)
    await userEvent.click(screen.getByRole("button", { name: /enlarge picture/ }))
    expect(within(screen.getByRole("dialog")).getByRole("img")).toHaveAttribute("src", "/milk.png")
  })
})
