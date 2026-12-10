import { beforeEach, describe, expect, it, vi } from "vitest"

const place = vi.fn()
const load = vi.fn()
vi.mock("./service", () => ({ checkoutService: async () => ({ place, load }) }))
import { loadCheckoutAction, placeOrderAction } from "./actions"

const good = { fullName: "Mere Kila", phone: "7000 0000", smsOk: false, address1: "Lot 5", area: "", city: "Lae", province: "Morobe", note: "", countryCode: "pg", deliveryOptionId: "so_outside_dhaka", paymentMethodId: "cod" }

beforeEach(() => place.mockReset().mockResolvedValue({ ok: true, orderId: "order_x" }))

describe("placeOrderAction", () => {
  it("passes good values to the service and answers what it answers", async () => {
    expect(await placeOrderAction(good)).toEqual({ ok: true, orderId: "order_x" })
    expect(place).toHaveBeenCalledWith(good, undefined)
  })

  it("passes on the total the shopper saw, only as a whole number of minor units (it is compared, never charged)", async () => {
    await placeOrderAction(good, 3250)
    expect(place).toHaveBeenLastCalledWith(good, 3250)
    for (const odd of [-1, 12.5, "3250", Number.NaN, 1e13]) {
      expect(await placeOrderAction(good, odd)).toMatchObject({ ok: false, message: expect.any(String) })
    }
    expect(place).toHaveBeenCalledTimes(1)
  })

  it("keeps only the known fields, as text of a sane length (a browser can send anything)", async () => {
    await placeOrderAction({ ...good, extra: "x", fullName: "  Mere Kila  " })
    expect(place.mock.calls[0]![0]).not.toHaveProperty("extra")
    expect(place.mock.calls[0]![0].fullName).toBe("Mere Kila")
  })

  it.each([
    ["not an object", "hello"],
    ["null", null],
    ["a field of the wrong type", { ...good, phone: 70000000 }],
    ["a missing field", { ...good, city: undefined }],
    ["a text far too long", { ...good, note: "x".repeat(5000) }],
    ["a flag that is not true or false", { ...good, smsOk: "yes" }],
  ])("refuses %s without calling the service", async (_name, input) => {
    expect(await placeOrderAction(input)).toMatchObject({ ok: false, message: expect.any(String) })
    expect(place).not.toHaveBeenCalled()
  })
})

describe("loadCheckoutAction", () => {
  const loaded = { summary: { lines: [], totals: { currencyCode: "pgk", itemsMinor: 100, count: 1, discountMinor: 0, deliveryMinor: null, totalMinor: 100 } }, options: [] }

  it("answers this browser's bag and delivery options, read fresh from the server", async () => {
    load.mockReset().mockResolvedValue(loaded)
    expect(await loadCheckoutAction()).toEqual({ ok: true, ...loaded })
  })

  it("says the bag is empty when there is nothing to check out", async () => {
    load.mockReset().mockResolvedValue(null)
    expect(await loadCheckoutAction()).toEqual({ ok: false, reason: "empty" })
  })

  it("says it failed, without the server's words, when the shop cannot be reached", async () => {
    load.mockReset().mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1"))
    expect(await loadCheckoutAction()).toEqual({ ok: false, reason: "failed" })
  })
})
