// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CopyButton, PrintButton } from "./OrderActions"

const clipboard = (writeText: () => Promise<void>) => Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })

describe("CopyButton", () => {
  afterEach(() => vi.restoreAllMocks())

  it("is named for what it copies, and says Copied in a status the screen reader hears", async () => {
    const writeText = vi.fn(async () => {})
    clipboard(writeText)
    render(<CopyButton text="1042" />)
    const button = screen.getByRole("button", { name: "Copy order number" })
    await act(async () => fireEvent.click(button))
    expect(writeText).toHaveBeenCalledWith("1042")
    expect(await screen.findByRole("status")).toHaveTextContent("Copied")
    expect(button).toBeEnabled()
  })

  it("says so when the browser refuses to copy", async () => {
    clipboard(vi.fn(async () => Promise.reject(new Error("denied"))))
    render(<CopyButton text="1042" />)
    await act(async () => fireEvent.click(screen.getByRole("button")))
    expect(await screen.findByRole("status")).toHaveTextContent("Could not copy")
  })
})

describe("PrintButton", () => {
  it("opens the browser's print dialog", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {})
    render(<PrintButton />)
    fireEvent.click(screen.getByRole("button", { name: "Print" }))
    expect(print).toHaveBeenCalled()
  })
})
