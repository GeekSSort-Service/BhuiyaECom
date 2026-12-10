// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Announcer, AnnouncerProvider, useAnnounce } from "./Announcer"

function AddButton({ text }: { text: string }) {
  const announce = useAnnounce()
  return (
    <button type="button" onClick={() => announce(text)}>
      Add
    </button>
  )
}

const page = (text = "Added Rice to your bag") => (
  <AnnouncerProvider>
    <AddButton text={text} />
    <Announcer />
  </AnnouncerProvider>
)

describe("Announcer", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("is one polite live region, on the page and empty before anything is said (a region that appears with its text is not read)", () => {
    render(page())
    const regions = screen.getAllByRole("status")
    expect(regions).toHaveLength(1)
    expect(regions[0]).toHaveAttribute("aria-live", "polite")
    expect(regions[0]).toBeEmptyDOMElement()
  })

  it("speaks what a component asks it to, a moment after clearing the region", () => {
    render(page())
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
    expect(screen.getByRole("status")).toBeEmptyDOMElement()
    act(() => vi.runAllTimers())
    expect(screen.getByRole("status")).toHaveTextContent("Added Rice to your bag")
  })

  it("speaks the same words again when they are repeated (a second Add of the same item)", () => {
    render(page())
    const region = screen.getByRole("status")
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
    act(() => vi.runAllTimers())
    const first = region.textContent
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
    act(() => vi.runAllTimers())
    // the region's text changes (screen readers skip an unchanged one) but reads the same
    expect(region.textContent).not.toBe(first)
    expect(region.textContent?.trim()).toBe("Added Rice to your bag")
  })

  it("refuses to work outside its provider, so a missing provider is found at once", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect(() => render(<AddButton text="x" />)).toThrow(/AnnouncerProvider/)
  })
})
