// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { checkoutSummary } from "@/shop/testing/checkout"
import { CheckoutClient } from "./CheckoutClient"
import type { CheckoutValues, PlaceResult } from "./types"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

const options = [{ id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 750 }, { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 1500 }]
const start = bagOf([bagLine(1)], { currencyCode: "usd" })
const setup = (place: (values: CheckoutValues) => Promise<PlaceResult>) =>
  render(
    <BagProviders initial={start} actions={memoryActions(start)}>
      <p data-testid="bag-count">bag</p>
      <CheckoutClient summary={checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400 })} options={options} place={place} />
    </BagProviders>,
  )

async function fill() {
  await userEvent.type(screen.getByRole("textbox", { name: "Full name" }), "Mere Kila")
  await userEvent.type(screen.getByRole("textbox", { name: "Mobile number" }), "7000 0000")
  await userEvent.type(screen.getByRole("textbox", { name: "House, lot or street, or village" }), "Lot 5")
  await userEvent.type(screen.getByRole("textbox", { name: "Town or district" }), "Port Moresby")
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "National Capital District")
}

beforeEach(() => push.mockReset())

describe("CheckoutClient", () => {
  it("has the provinces of Papua New Guinea to pick from, and picks the zone for the province", async () => {
    setup(vi.fn())
    expect(screen.getByRole("option", { name: "Morobe" })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "National Capital District")
    expect(screen.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "Morobe")
    expect(screen.getByRole("radio", { name: /Rest of PNG/ })).toBeChecked()
  })

  it("goes to the order page once the order is placed", async () => {
    const place = vi.fn(async (): Promise<PlaceResult> => ({ ok: true, orderId: "order_" + "a".repeat(32) }))
    setup(place)
    await fill()
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(place).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledWith("/order/order_" + "a".repeat(32))
  })

  it("stays on the page and keeps what was typed when the order is refused", async () => {
    setup(vi.fn(async (): Promise<PlaceResult> => ({ ok: false, message: "Some variant does not have the required inventory" })))
    await fill()
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(await screen.findByText("Some variant does not have the required inventory")).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
    expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("Mere Kila")
  })
})
