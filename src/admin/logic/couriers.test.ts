import { describe, expect, it } from "vitest"
import type { Schemas } from "../api"
import { courierStanding } from "./couriers"

const account: Schemas["CourierAccount"] = {
  courier: "carrybee",
  label: "CarryBee",
  default: true,
  on: true,
  connected: true,
  missing: [],
  needs_store_id: true,
  store_id: "77",
  store_id_from: "server",
  sandbox: false,
}
const ok: Schemas["CourierCheck"] = { ok: true, not_connected: false, no_store_id: false, stores: [] }

describe("how a courier stands", () => {
  it("says plainly when the keys are not on the server", () => {
    const standing = courierStanding({ ...account, connected: false, missing: ["CARRYBEE_CLIENT_ID"] }, null)
    expect(standing.title).toBe("Not connected")
    expect(standing.text).toContain("Add CARRYBEE_CLIENT_ID on the server")
  })

  it("off, missing a store, untested, failing, working", () => {
    expect(courierStanding({ ...account, on: false }, null).title).toBe("Switched off")
    expect(courierStanding({ ...account, store_id: "", store_id_from: "none" }, null).title).toBe("Almost ready")
    expect(courierStanding(account, null).title).toBe("Keys are set on the server")
    expect(courierStanding(account, { ...ok, ok: false, message: "Could not reach CarryBee" }).text).toBe("Could not reach CarryBee. Try again in a minute.")
    expect(courierStanding(account, { ...ok, ok: false, message: "CarryBee: the keys were not accepted (HTTP 401)" }).text).toContain("did not accept the keys")
    expect(courierStanding(account, { ...ok, store_problem: "Store ID 9 is not one of your stores" }).text).toBe("Store ID 9 is not one of your stores")
    expect(courierStanding({ ...account, courier: "steadfast", label: "Steadfast", needs_store_id: false }, { ...ok, balance: "1250" })).toEqual({
      tone: "good",
      title: "Working",
      text: "Send parcels from the order desk. Balance ৳1250.",
    })
  })
})
