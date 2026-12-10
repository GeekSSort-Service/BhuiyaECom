import { describe, expect, it } from "vitest"
import { defaultsForArea, deliveryForProvince, toAddressBody, toCheckoutSummary, toDeliveryOptions, toOrderView, type StoreCheckoutCart, type StoreOrder } from "./mapper"
import type { CheckoutValues } from "./types"

const cart = (over: Partial<StoreCheckoutCart> = {}): StoreCheckoutCart => ({
  id: "cart_1", currency_code: "pgk", completed_at: null, item_subtotal: 34, discount_total: 0, shipping_total: 0, total: 34, promotions: [], shipping_methods: [],
  items: [
    { id: "line_1", title: "x", product_title: "Rice 5kg", variant_title: "5 kg", thumbnail: null, quantity: 2, unit_price: 12.5, total: 25 },
    { id: "line_2", title: "x", product_title: "Milk", variant_title: "", thumbnail: "/m.png", quantity: 1, unit_price: 9, total: 9 },
  ],
  ...over,
})

describe("toCheckoutSummary", () => {
  it("turns whole-unit amounts into minor units and counts the pieces, not the lines", () => {
    const { lines, totals } = toCheckoutSummary(cart())
    expect(lines).toEqual([
      { id: "line_1", title: "Rice 5kg", variantTitle: "5 kg", imageUrl: null, quantity: 2, lineMinor: 2500 },
      { id: "line_2", title: "Milk", variantTitle: null, imageUrl: "/m.png", quantity: 1, lineMinor: 900 },
    ])
    expect(totals).toMatchObject({ currencyCode: "pgk", itemsMinor: 3400, count: 3, discountMinor: 0, totalMinor: 3400 })
  })

  it("says the delivery is not chosen yet until the cart has a delivery method, and shows the price after", () => {
    expect(toCheckoutSummary(cart()).totals.deliveryMinor).toBeNull()
    const chosen = toCheckoutSummary(cart({ shipping_methods: [{ name: "Port Moresby", amount: 7.5 }], shipping_total: 7.5, total: 41.5 }))
    expect(chosen.totals).toMatchObject({ deliveryMinor: 750, totalMinor: 4150 })
  })

  it("adds up what the shopper saves against the regular prices, only where the regular price is higher", () => {
    const items = cart().items
    const saved = toCheckoutSummary(cart({ items: [{ ...items[0]!, compare_at_unit_price: 14 }, { ...items[1]!, compare_at_unit_price: 8 }] }))
    expect(saved.totals.savedMinor).toBe(300) // (14 - 12.50) x 2; the milk's "regular" price is lower, so no saving
    expect(toCheckoutSummary(cart()).totals.savedMinor).toBe(0)
  })

  it("carries the promotion code the server applied", () => {
    expect(toCheckoutSummary(cart({ promotions: [{ code: "WELCOME" }], discount_total: 3.4, total: 30.6 })).totals).toMatchObject({ promoCode: "WELCOME", discountMinor: 340 })
  })
})

describe("toDeliveryOptions", () => {
  it("lists the zones with their price in minor units, free as 0", () => {
    expect(toDeliveryOptions({ shipping_options: [{ id: "so_inside_dhaka", name: "Port Moresby", amount: 7.5 }, { id: "so_outside_dhaka", name: "Rest of PNG", amount: 0 }] })).toEqual([
      { id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 750 },
      { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 0 },
    ])
  })
})

describe("deliveryForProvince", () => {
  it("is the Port Moresby zone for the National Capital District and the other zone everywhere else", () => {
    expect(deliveryForProvince("National Capital District")).toBe("so_inside_dhaka")
    expect(deliveryForProvince("Morobe")).toBe("so_outside_dhaka")
    expect(deliveryForProvince("")).toBeUndefined()
  })
})

const values: CheckoutValues = {
  fullName: "Mere Kila", phone: "7000 0000", smsOk: true, address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby",
  province: "National Capital District", note: "Blue gate", countryCode: "pg", deliveryOptionId: "so_inside_dhaka", paymentMethodId: "cod",
}

describe("toAddressBody", () => {
  it("sends the zone the server reads in `city`: the district's own name for Port Moresby, with the typed town kept in the area", () => {
    const body = toAddressBody(values)
    expect(body.shipping_address).toMatchObject({ first_name: "Mere Kila", phone: "+67570000000", address_1: "Lot 5, Section 12", address_2: "Boroko, Port Moresby", city: "National Capital District", province: "National Capital District", country_code: "pg" })
    expect(body.metadata).toEqual({ kc_note: "Blue gate", kc_sms_ok: true, kc_phone: "+67570000000", kc_source: "web" })
  })

  it("sends the typed town as it is outside the capital, and leaves the note out when empty", () => {
    const body = toAddressBody({ ...values, city: "Lae", province: "Morobe", area: "", note: "" })
    expect(body.shipping_address).toMatchObject({ city: "Lae", province: "Morobe", address_2: "" })
    expect(body.metadata).not.toHaveProperty("kc_note")
  })
})

const order = (over: Partial<StoreOrder> = {}): StoreOrder => ({
  id: "order_" + "a".repeat(32), display_id: 1042, created_at: "2026-12-09T03:30:00Z", status: "pending", currency_code: "pgk",
  item_subtotal: 34, discount_total: 0, shipping_total: 7.5, tax_total: 0, total: 41.5,
  metadata: { kc_confirmation: "pending" },
  shipping_address: { first_name: "Mere Kila", last_name: "", phone: "+67570000000", address_1: "Lot 5", address_2: "Boroko", city: "National Capital District", province: "National Capital District", country_code: "pg" },
  shipping_methods: [{ name: "Port Moresby", amount: 7.5 }],
  items: [{ id: "oi_1", title: "x", product_title: "Rice 5kg", product_handle: "rice", product_id: "p", variant_id: "v", thumbnail: null, quantity: 2, unit_price: 12.5, compare_at_unit_price: null }],
  ...over,
})

describe("toOrderView", () => {
  it("shows the number, the stage, the first name, the amounts in minor units and only the end of the phone", () => {
    const view = toOrderView(order())
    expect(view).toMatchObject({ number: "1042", status: "placed", placedAt: "2026-12-09T03:30:00Z", firstName: "Mere", deliveryLabel: "Port Moresby", phoneMasked: "•••• 0000" })
    expect(view.totals).toMatchObject({ currencyCode: "pgk", itemsMinor: 3400, deliveryMinor: 750, totalMinor: 4150, count: 2 })
    expect(view.lines[0]).toMatchObject({ title: "Rice 5kg", quantity: 2, lineMinor: 2500 })
    expect(view.payment).toMatchObject({ id: "cod" })
  })

  it("maps the stage: confirmed, on the way (a courier booked) and delivered, and cancelled from the status", () => {
    expect(toOrderView(order({ metadata: { kc_confirmation: "confirmed" } })).status).toBe("confirmed")
    expect(toOrderView(order({ metadata: { kc_confirmation: "confirmed", kc_courier: { name: "Shop", status: "in_transit", tracking_code: null, tracking_url: null } } })).status).toBe("on_the_way")
    expect(toOrderView(order({ metadata: { kc_confirmation: "confirmed", kc_courier: { name: "Shop", status: "delivered", tracking_code: null, tracking_url: null } } })).status).toBe("delivered")
    expect(toOrderView(order({ status: "canceled", metadata: { kc_confirmation: "cancelled" } })).status).toBe("cancelled")
  })

  it("does not say the capital district twice: the server's zone name in `city` is dropped when it is the province too", () => {
    expect(toOrderView(order()).address).toMatchObject({ city: "", province: "National Capital District", area: "Boroko" })
    expect(toOrderView(order({ shipping_address: { first_name: "Mere", city: "Lae", province: "Morobe" } })).address).toMatchObject({ city: "Lae", province: "Morobe" })
  })

  it("leaves the empty parts of the address as empty text", () => {
    expect(toOrderView(order({ shipping_address: { first_name: "Mere", address_1: "Lot 5" } })).address).toMatchObject({ fullName: "Mere", address1: "Lot 5", area: "", city: "", province: "", note: "" })
  })
})

describe("defaultsForArea (the bag panel's area starts the checkout)", () => {
  it("Port Moresby picks the capital district and the inside zone; the rest of the country the outside zone, with the province left to the shopper", () => {
    expect(defaultsForArea("pom")).toEqual({ province: "National Capital District", deliveryOptionId: "so_inside_dhaka" })
    expect(defaultsForArea("png")).toEqual({ deliveryOptionId: "so_outside_dhaka" })
    expect(defaultsForArea(null)).toEqual({})
  })
})
