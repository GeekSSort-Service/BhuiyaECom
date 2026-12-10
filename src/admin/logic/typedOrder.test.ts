import { describe, expect, it } from "vitest"
import type { Schemas } from "../api"
import { addItem, blank, itemsTotal, orderBody, setQuantity, stillNeeded } from "./typedOrder"

const soap: Schemas["CounterItem"] = { variant_id: "v1", product_id: "p1", title: "Soap", price_paisa: 10_000, tax_rate_bp: 0, available: 3 }
const oil: Schemas["CounterItem"] = { variant_id: "v2", product_id: "p2", title: "Oil", price_paisa: 25_050, tax_rate_bp: 0 }
const full = { ...blank(), name: "Rina", phone: "01712345678", address: "House 1", lines: addItem([], soap) }

describe("an order typed in by the shop", () => {
  it("counts a product tapped again, never past what is in stock", () => {
    let lines = addItem(addItem([], soap), oil)
    for (let i = 0; i < 5; i += 1) lines = addItem(lines, soap)
    expect(lines.map((line) => [line.item.variant_id, line.quantity])).toEqual([["v1", 3], ["v2", 1]])
    expect(itemsTotal(lines)).toBe(55_050)
  })

  it("takes a line away at none", () => {
    expect(setQuantity(addItem([], soap), "v1", 0)).toEqual([])
    expect(setQuantity(addItem([], oil), "v2", 500)[0]?.quantity).toBe(100)
  })

  it("does not add what has none left", () => {
    expect(addItem([], { ...soap, available: 0 })).toEqual([])
  })

  it("says the one thing still needed", () => {
    expect(stillNeeded(blank())).toBe("Add at least one product")
    expect(stillNeeded({ ...full, name: " " })).toBe("Add the buyer's name")
    expect(stillNeeded({ ...full, phone: "" })).toBe("Add the mobile number")
    expect(stillNeeded({ ...full, address: "" })).toBe("Add the address")
    expect(stillNeeded({ ...full, place: "outside" })).toBe("Add the district")
    expect(stillNeeded(full)).toBeNull()
  })

  it("sends no prices, and Dhaka city by its own name", () => {
    expect(orderBody(full, "key")).toEqual({
      request_id: "key",
      channel: "messenger",
      confirmed: true,
      name: "Rina",
      phone: "01712345678",
      address: "House 1",
      district: "National Capital District",
      note: "",
      items: [{ variant_id: "v1", quantity: 1 }],
    })
    expect(orderBody({ ...full, place: "outside", district: " Sylhet " }, "key").district).toBe("Sylhet")
  })
})
