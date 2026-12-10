import { beforeEach, describe, expect, it, vi } from "vitest"

const place = vi.fn()
vi.mock("./service", () => ({ checkoutService: async () => ({ place }) }))
import { placeOrderAction } from "./actions"

const good = { fullName: "Mere Kila", phone: "7000 0000", smsOk: false, address1: "Lot 5", area: "", city: "Lae", province: "Morobe", note: "", countryCode: "pg", deliveryOptionId: "so_outside_dhaka", paymentMethodId: "cod" }

beforeEach(() => place.mockReset().mockResolvedValue({ ok: true, orderId: "order_x" }))

describe("placeOrderAction", () => {
  it("passes good values to the service and answers what it answers", async () => {
    expect(await placeOrderAction(good)).toEqual({ ok: true, orderId: "order_x" })
    expect(place).toHaveBeenCalledWith(good)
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
