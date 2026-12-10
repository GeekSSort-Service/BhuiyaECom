// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BagProviders } from "@/shop/bag/BagProviders"
import { useBagUi } from "@/shop/bag/BagUi"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { checkoutSummary } from "@/shop/testing/checkout"
import { installDialog, requestClose, uninstallDialog } from "@/shop/testing/dialog"
import { CheckoutDialog, type CheckoutLoad } from "./CheckoutDialog"
import type { PlaceResult } from "./types"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))

const options = [{ id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 750 }, { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 1500 }]
const ready: CheckoutLoad = { ok: true, summary: checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400 }), options }
const start = bagOf([bagLine(1)], { currencyCode: "usd" })

function Opener() {
  const ui = useBagUi()
  return (
    <button type="button" onClick={() => ui.openCheckout?.()}>
      open checkout
    </button>
  )
}

const setup = (load: () => Promise<CheckoutLoad>, place: () => Promise<PlaceResult> = vi.fn()) =>
  render(
    <BagProviders initial={start} actions={memoryActions(start)} area="pom" checkout>
      <Opener />
      <CheckoutDialog load={load} place={place} />
    </BagProviders>,
  )
const dialog = () => screen.getByRole("dialog", { hidden: true }) as HTMLDialogElement
const open = () => userEvent.click(screen.getByRole("button", { name: "open checkout" }))

beforeEach(() => {
  installDialog()
  push.mockReset()
  localStorage.clear()
})
afterEach(uninstallDialog)

describe("CheckoutDialog", () => {
  it("reads nothing until the shopper opens it, then shows that it is loading, then the checkout over the page", async () => {
    let answer: (value: CheckoutLoad) => void = () => {}
    const load = vi.fn(() => new Promise<CheckoutLoad>((resolve) => (answer = resolve)))
    setup(load)
    expect(load).not.toHaveBeenCalled()
    await open()
    expect(dialog().open).toBe(true)
    expect(screen.getByRole("dialog", { name: "Checkout" })).toBe(dialog())
    expect(within(dialog()).getByRole("status")).toHaveTextContent("Getting your checkout ready")
    await act(async () => answer(ready))
    expect(screen.getByRole("textbox", { name: "Full name" })).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Province" })).toHaveValue("National Capital District")
  })

  it("is closed only by Esc, the back gesture or its close button, never by a click on the backdrop", async () => {
    setup(async () => ready)
    await open()
    expect(dialog()).toHaveAttribute("closedby", "closerequest")
  })

  it("keeps what the shopper typed when they close it and open it again, and reads the prices again", async () => {
    const load = vi.fn(async () => ready)
    setup(load)
    await open()
    await userEvent.type(await screen.findByRole("textbox", { name: "Full name" }), "Mere Kila")
    act(() => requestClose(dialog()))
    expect(dialog().open).toBe(false)
    await open()
    expect(dialog().open).toBe(true)
    expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("Mere Kila")
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  })

  it("when the checkout cannot be read: says so, offers the checkout page and a second try", async () => {
    const load = vi.fn<() => Promise<CheckoutLoad>>().mockResolvedValueOnce({ ok: false, reason: "failed" }).mockResolvedValueOnce(ready)
    setup(load)
    await open()
    expect(await screen.findByText("We could not open the checkout here")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open the checkout page" })).toHaveAttribute("href", "/checkout")
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("textbox", { name: "Full name" })).toBeInTheDocument()
  })

  it("says the bag is empty when there is nothing left to check out", async () => {
    setup(async () => ({ ok: false, reason: "empty" }))
    await open()
    expect(await screen.findByText(/Your bag is empty/)).toBeInTheDocument()
  })

  it("once the order is placed: closes and goes to the order page", async () => {
    const place = vi.fn(async (): Promise<PlaceResult> => ({ ok: true, orderId: "order_" + "c".repeat(32) }))
    setup(async () => ready, place)
    await open()
    await userEvent.type(await screen.findByRole("textbox", { name: "Full name" }), "Mere Kila")
    await userEvent.type(screen.getByRole("textbox", { name: "Mobile number" }), "7000 0000")
    await userEvent.type(screen.getByRole("textbox", { name: "House, lot or street, or village" }), "Lot 5")
    await userEvent.type(screen.getByRole("textbox", { name: "Town or district" }), "Port Moresby")
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(place).toHaveBeenCalledOnce()
    expect(dialog().open).toBe(false)
    expect(push).toHaveBeenCalledWith("/order/order_" + "c".repeat(32))
  })
})
