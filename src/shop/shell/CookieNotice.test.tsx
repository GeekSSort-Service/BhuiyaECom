// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CookieNotice, NOTICE_KEY } from "./CookieNotice"

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe("CookieNotice", () => {
  it("tells a first-time visitor that the shop keeps only what it needs and tracks nothing, with one OK button", () => {
    render(<CookieNotice />)
    const notice = screen.getByRole("region", { name: "How this shop uses your browser's storage" })
    expect(notice).toHaveTextContent(/no tracking or advertising cookies/i)
    expect(screen.getAllByRole("button")).toHaveLength(1)
    expect(screen.getByRole("button", { name: "OK" })).toBeInTheDocument()
  })

  it("goes away on OK and is remembered on this device", async () => {
    const { container, unmount } = render(<CookieNotice />)
    await userEvent.click(screen.getByRole("button", { name: "OK" }))
    expect(container).toBeEmptyDOMElement()
    expect(NOTICE_KEY).toBe("bx_notice")
    expect(localStorage.getItem(NOTICE_KEY)).toBe("1")
    unmount()
    const again = render(<CookieNotice />)
    expect(again.container).toBeEmptyDOMElement()
  })

  it("still closes when the browser blocks storage (it then shows again next visit)", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError")
    })
    const { container } = render(<CookieNotice />)
    await userEvent.click(screen.getByRole("button", { name: "OK" }))
    expect(container).toBeEmptyDOMElement()
  })
})
