// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { BagUiProvider, useBagUi } from "./BagUi"

function Probe({ id }: { id: string }) {
  const ui = useBagUi()
  return (
    <div>
      <p data-testid={`open-${id}`}>{String(ui.drawerOpen)}</p>
      <p data-testid={`mine-${id}`}>{String(ui.owns(id))}</p>
      <button onClick={ui.openDrawer}>open {id}</button>
      <button onClick={ui.closeDrawer}>close {id}</button>
      <button onClick={() => ui.claim(id)}>claim {id}</button>
    </div>
  )
}

describe("BagUi", () => {
  it("lets any part of the page open and close the one bag drawer", async () => {
    render(
      <BagUiProvider>
        <Probe id="a" />
        <Probe id="b" />
      </BagUiProvider>,
    )
    expect(screen.getByTestId("open-b")).toHaveTextContent("false")
    await userEvent.click(screen.getByRole("button", { name: "open a" }))
    expect(screen.getByTestId("open-b")).toHaveTextContent("true")
    await userEvent.click(screen.getByRole("button", { name: "close b" }))
    expect(screen.getByTestId("open-a")).toHaveTextContent("false")
  })

  it("opens the checkout popup in place of the drawer (one dialog at a time), only where the shop has one", async () => {
    function Checkout() {
      const ui = useBagUi()
      return (
        <div>
          <p data-testid="checkout">{String(ui.checkoutOpen)}</p>
          <button onClick={() => ui.openCheckout?.()}>checkout</button>
          <button onClick={ui.closeCheckout}>close checkout</button>
        </div>
      )
    }
    const { unmount } = render(
      <BagUiProvider checkout>
        <Probe id="a" />
        <Checkout />
      </BagUiProvider>,
    )
    await userEvent.click(screen.getByRole("button", { name: "open a" }))
    await userEvent.click(screen.getByRole("button", { name: "checkout" }))
    expect(screen.getByTestId("checkout")).toHaveTextContent("true")
    expect(screen.getByTestId("open-a")).toHaveTextContent("false")
    await userEvent.click(screen.getByRole("button", { name: "close checkout" }))
    expect(screen.getByTestId("checkout")).toHaveTextContent("false")
    unmount()

    let seen: unknown = "unset"
    function Without() {
      seen = useBagUi().openCheckout
      return null
    }
    render(
      <BagUiProvider>
        <Without />
      </BagUiProvider>,
    )
    expect(seen).toBeNull()
  })

  it("remembers which control made the last change, so only that one shows a refusal", async () => {
    render(
      <BagUiProvider>
        <Probe id="a" />
        <Probe id="b" />
      </BagUiProvider>,
    )
    await userEvent.click(screen.getByRole("button", { name: "claim a" }))
    expect(screen.getByTestId("mine-a")).toHaveTextContent("true")
    expect(screen.getByTestId("mine-b")).toHaveTextContent("false")
    await userEvent.click(screen.getByRole("button", { name: "claim b" }))
    expect(screen.getByTestId("mine-a")).toHaveTextContent("false")
  })

  it("needs its provider", () => {
    expect(() => render(<Probe id="x" />)).toThrow(/BagUiProvider/)
  })
})
