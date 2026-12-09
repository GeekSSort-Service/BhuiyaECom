// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { BagLine } from "./BagLine"
import { BagLineView } from "./BagLineView"
import { BagProviders } from "./BagProviders"
import type { BagActions } from "./BagProvider"

const rice = bagLine(1, { title: "Basmati rice", handle: "basmati-rice", variantTitle: "5 kg", imageUrl: "https://img.test/rice.jpg", unitMinor: 800, wasUnitMinor: 1000, quantity: 2, lineMinor: 1600, maxQuantity: 9 })
const list = (node: React.ReactNode) => <ul>{node}</ul>

describe("BagLineView", () => {
  it("shows the picture, the name as a link to the product, the option, the unit price with the old one and the line total", () => {
    render(list(<BagLineView line={rice} currencyCode="usd" quantity={2} onQuantity={() => {}} onRemove={() => {}} />))
    // the picture repeats the name beside it: decorative, and its link is out of the tab order (one stop per line)
    expect(document.querySelector("img")).toHaveAttribute("src", "https://img.test/rice.jpg")
    expect(screen.getAllByRole("link")).toHaveLength(1)
    expect(screen.getByRole("link", { name: "Basmati rice" })).toHaveAttribute("href", "/product/basmati-rice")
    expect(screen.getByText("5 kg")).toBeInTheDocument()
    expect(screen.getByText("$8.00 each")).toBeInTheDocument()
    expect(screen.getByText(/Was \$10\.00/)).toBeInTheDocument()
    expect(screen.getByText("$16.00")).toBeInTheDocument()
  })

  it("has a remove button named after the product", async () => {
    const onRemove = vi.fn()
    render(list(<BagLineView line={rice} currencyCode="usd" quantity={2} onQuantity={() => {}} onRemove={onRemove} />))
    await userEvent.click(screen.getByRole("button", { name: "Remove Basmati rice from your bag" }))
    expect(onRemove).toHaveBeenCalledOnce()
  })

  it("is marked busy while it saves, and shows its own refusal in words", () => {
    render(list(<BagLineView line={rice} currencyCode="usd" quantity={3} pending error="Sorry, an item in your bag is out of stock." onQuantity={() => {}} onRemove={() => {}} />))
    expect(screen.getByRole("listitem")).toHaveAttribute("aria-busy", "true")
    expect(screen.getByText("Sorry, an item in your bag is out of stock.")).toBeInTheDocument()
  })

  it("warns when only a few are left, and says 'Sold out' when none are", () => {
    const { rerender } = render(list(<BagLineView line={{ ...rice, maxQuantity: 3 }} currencyCode="usd" quantity={1} onQuantity={() => {}} onRemove={() => {}} />))
    expect(screen.getByText("Only 3 left")).toBeInTheDocument()
    rerender(list(<BagLineView line={{ ...rice, maxQuantity: 0 }} currencyCode="usd" quantity={1} onQuantity={() => {}} onRemove={() => {}} />))
    expect(screen.getByText("Sold out")).toBeInTheDocument()
  })
})

describe("BagLine", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())

  it("changes the quantity after a pause and removes the line with the remove button", async () => {
    const calls: unknown[][] = []
    const inner = memoryActions(bagOf([rice]))
    const actions: BagActions = {
      add: inner.add,
      setQuantity: (...a) => (calls.push(["setQuantity", ...a]), inner.setQuantity(...a)),
      remove: (...a) => (calls.push(["remove", ...a]), inner.remove(...a)),
    }
    render(<BagProviders initial={bagOf([rice])} actions={actions}>{list(<BagLine line={rice} currencyCode="usd" />)}</BagProviders>)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.click(screen.getByRole("button", { name: "One more Basmati rice" }))
    expect(screen.getByRole("textbox", { name: "Quantity of Basmati rice" })).toHaveValue("3")
    await act(() => vi.advanceTimersByTimeAsync(450))
    await user.click(screen.getByRole("button", { name: "Remove Basmati rice from your bag" }))
    expect(calls).toEqual([["setQuantity", "line_1", 3], ["remove", "line_1"]])
  })
})
