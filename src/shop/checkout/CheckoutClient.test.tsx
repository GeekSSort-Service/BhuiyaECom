// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SAVED_KEY } from "./saved"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { checkoutSummary } from "@/shop/testing/checkout"
import { CheckoutClient } from "./CheckoutClient"
import type { CheckoutValues, PlaceResult } from "./types"

const push = vi.fn()
const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }))

const options = [{ id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 750 }, { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 1500 }]
const start = bagOf([bagLine(1)], { currencyCode: "usd" })
const setup = (place: (values: CheckoutValues, seen: number) => Promise<PlaceResult>, area: "pom" | "png" | null = null) =>
  render(
    <BagProviders initial={start} actions={memoryActions(start)}>
      <p data-testid="bag-count">bag</p>
      <CheckoutClient summary={checkoutSummary("usd", { deliveryMinor: null, totalMinor: 3400 })} options={options} place={place} area={area} />
    </BagProviders>,
  )

async function fill() {
  await userEvent.type(screen.getByRole("textbox", { name: "Full name" }), "Mere Kila")
  await userEvent.type(screen.getByRole("textbox", { name: "Mobile number" }), "7000 0000")
  await userEvent.type(screen.getByRole("textbox", { name: "House, lot or street, or village" }), "Lot 5")
  await userEvent.type(screen.getByRole("textbox", { name: "Town or district" }), "Port Moresby")
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "National Capital District")
}

beforeEach(() => {
  push.mockReset()
  refresh.mockReset()
  localStorage.clear()
})

describe("CheckoutClient", () => {
  it("has the provinces of Papua New Guinea to pick from, and picks the zone for the province", async () => {
    setup(vi.fn())
    expect(screen.getByRole("option", { name: "Morobe" })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "National Capital District")
    expect(screen.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Province" }), "Morobe")
    expect(screen.getByRole("radio", { name: /Rest of PNG/ })).toBeChecked()
  })

  it("starts from the area chosen in the bag: Port Moresby picks the province and its zone, and the total has the fee", () => {
    setup(vi.fn(), "pom")
    expect(screen.getByRole("combobox", { name: "Province" })).toHaveValue("National Capital District")
    expect(screen.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()
    expect(screen.getByRole("button", { name: /Place order/ })).toHaveTextContent("$41.50")
  })

  it("applies a promo code to the bag and reads the server's prices again", async () => {
    setup(vi.fn())
    await userEvent.type(screen.getByRole("textbox", { name: "Promo code" }), "welcome")
    await userEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(await screen.findByText("Code WELCOME applied")).toBeInTheDocument()
    expect(refresh).toHaveBeenCalled()
  })

  it("when the server's total moved: says so, stays, and reads the prices again", async () => {
    const place = vi.fn(async (): Promise<PlaceResult> => ({ ok: false, refresh: true, message: "The total is now $45.00" }))
    setup(place, "pom")
    await fill()
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(place.mock.calls[0]).toEqual([expect.objectContaining({ province: "National Capital District" }), 4150])
    expect(await screen.findByText("The total is now $45.00")).toBeInTheDocument()
    expect(refresh).toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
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

  it("remembers the name, phone and address on this browser only when the shopper ticks the box, and fills them in next time", async () => {
    const place = vi.fn(async (): Promise<PlaceResult> => ({ ok: true, orderId: "order_" + "a".repeat(32) }))
    const { unmount } = setup(place)
    expect(screen.getByRole("checkbox", { name: "Remember my details on this device" })).not.toBeChecked()
    await fill()
    await userEvent.click(screen.getByRole("checkbox", { name: "Remember my details on this device" }))
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(JSON.parse(localStorage.getItem(SAVED_KEY) ?? "{}")).toMatchObject({ fullName: "Mere Kila", province: "National Capital District" })
    unmount()

    setup(place)
    expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("Mere Kila")
    expect(screen.getByRole("textbox", { name: "Mobile number" })).toHaveValue("7000 0000")
    expect(screen.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()
    // they said yes before, so the box shows it; unticking it and ordering forgets them
    await userEvent.click(screen.getByRole("checkbox", { name: "Remember my details on this device" }))
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(localStorage.getItem(SAVED_KEY)).toBeNull()
  })

  it("keeps nothing on this browser when the box is left unticked", async () => {
    setup(vi.fn(async (): Promise<PlaceResult> => ({ ok: true, orderId: "order_" + "a".repeat(32) })))
    await fill()
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(localStorage.getItem(SAVED_KEY)).toBeNull()
  })

  it("in the popup: reads the prices again through its own loader, and tells it once the order is placed", async () => {
    const reload = vi.fn()
    const onPlaced = vi.fn()
    const results: PlaceResult[] = [{ ok: false, refresh: true, message: "The total is now $45.00" }, { ok: true, orderId: "order_" + "b".repeat(32) }]
    render(
      <BagProviders initial={start} actions={memoryActions(start)}>
        <CheckoutClient layout="dialog" summary={checkoutSummary("usd")} options={options} place={async () => results.shift()!} area="pom" reload={reload} onPlaced={onPlaced} />
      </BagProviders>,
    )
    await fill()
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(await screen.findByText("The total is now $45.00")).toBeInTheDocument()
    expect(reload).toHaveBeenCalledOnce()
    expect(refresh).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole("button", { name: /Place order/ }))
    expect(onPlaced).toHaveBeenCalledOnce()
    expect(push).toHaveBeenCalledWith("/order/order_" + "b".repeat(32))
  })
})
