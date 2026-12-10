// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { AddToBagButton } from "./AddToBagButton"
import type { BagActions } from "./BagProvider"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

/** The memory bag, with every call written down. */
function recorded(start: Bag, options: Parameters<typeof memoryActions>[1] = {}) {
  const inner = memoryActions(start, options)
  const calls: unknown[][] = []
  const actions: BagActions = {
    add: (...a) => (calls.push(["add", ...a]), inner.add(...a)),
    addBundle: inner.addBundle,
    setQuantity: (...a) => (calls.push(["setQuantity", ...a]), inner.setQuantity(...a)),
    remove: (...a) => (calls.push(["remove", ...a]), inner.remove(...a)),
    applyPromo: inner.applyPromo,
    removePromo: inner.removePromo,
  }
  return { actions, calls }
}

const view = (ui: React.ReactNode, start = bagOf([]), options: Parameters<typeof memoryActions>[1] = {}) => {
  const { actions, calls } = recorded(start, options)
  render(<BagProviders initial={start} actions={actions}>{ui}</BagProviders>)
  return calls
}

describe("AddToBagButton", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())
  const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

  it("adds one to the bag, then becomes the stepper for that line with the focus on 'one more'", async () => {
    const calls = view(<AddToBagButton variantId="variant_7" title="Rice" />)
    await user().click(screen.getByRole("button", { name: "Add to bag: Rice" }))
    expect(calls).toEqual([["add", "variant_7", 1]])
    expect(await screen.findByRole("textbox", { name: "Quantity of Rice" })).toHaveValue("1")
    expect(screen.getByRole("button", { name: "One more Rice" })).toHaveFocus()
  })

  it("ignores a bundle's line of the same product: it cannot be stepped one by one, so the product can still be added by itself", async () => {
    const calls = view(<AddToBagButton variantId="variant_1" title="Rice" />, bagOf([bagLine(1, { quantity: 1, bundle: { id: "bnd_1", title: "Weekend pack" } })]))
    expect(screen.queryByRole("textbox", { name: "Quantity of Rice" })).not.toBeInTheDocument()
    await user().click(screen.getByRole("button", { name: "Add to bag: Rice" }))
    expect(calls).toEqual([["add", "variant_1", 1]])
  })

  it("shows each tap at once but sends only the last number, after a pause", async () => {
    const calls = view(<AddToBagButton variantId="variant_1" title="Rice" />, bagOf([bagLine(1, { quantity: 1 })]))
    const more = screen.getByRole("button", { name: "One more Rice" })
    const u = user()
    await u.click(more)
    await u.click(more)
    await u.click(more)
    expect(screen.getByRole("textbox", { name: "Quantity of Rice" })).toHaveValue("4")
    expect(calls).toEqual([])
    await act(() => vi.advanceTimersByTimeAsync(450))
    expect(calls).toEqual([["setQuantity", "line_1", 4]])
  })

  it("takes the item out at one with the minus, and is 'Add to bag' again", async () => {
    const calls = view(<AddToBagButton variantId="variant_1" title="Rice" />, bagOf([bagLine(1, { quantity: 1 })]))
    await user().click(screen.getByRole("button", { name: "Remove Rice from your bag" }))
    await act(() => vi.advanceTimersByTimeAsync(450))
    expect(calls).toEqual([["setQuantity", "line_1", 0]])
    expect(await screen.findByRole("button", { name: "Add to bag: Rice" })).toBeInTheDocument()
  })

  it("is a disabled 'Sold out' when nothing is left", () => {
    view(<AddToBagButton variantId="variant_1" title="Rice" soldOut />)
    expect(screen.getByRole("button", { name: /sold out/i })).toBeDisabled()
  })

  it("links to the product page when there is no single item to add (several options)", () => {
    view(<AddToBagButton variantId={null} title="Rice" chooseHref="/product/rice" />)
    expect(screen.getByRole("link", { name: "Choose options: Rice" })).toHaveAttribute("href", "/product/rice")
  })

  it("shows a refusal beside the control that asked, not beside the others", async () => {
    view(
      <>
        <AddToBagButton variantId="variant_1" title="Rice" />
        <AddToBagButton variantId="variant_2" title="Tea" />
      </>,
      bagOf([]),
      { fail: { ok: false, error: "out_of_stock", message: "" } },
    )
    await user().click(screen.getByRole("button", { name: "Add to bag: Rice" }))
    const words = await screen.findAllByText("Sorry, an item in your bag is out of stock.")
    expect(words.filter((p) => p.closest("p")?.tagName === "P" && !p.closest('[role="status"]'))).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Add to bag: Rice" }).parentElement).toHaveTextContent("out of stock")
    expect(screen.getByRole("button", { name: "Add to bag: Tea" }).parentElement).not.toHaveTextContent("out of stock")
  })
})
