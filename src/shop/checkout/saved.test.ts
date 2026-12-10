// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { defaultsFromSaved, forgetDetails, readSavedDetails, SAVED_KEY, saveDetails } from "./saved"
import type { CheckoutValues } from "./types"

const values: CheckoutValues = {
  fullName: "Mere Kila", phone: "7000 0000", smsOk: true, address1: "Lot 5", area: "Boroko", city: "Port Moresby",
  province: "National Capital District", note: "Blue gate", countryCode: "pg", deliveryOptionId: "so_inside_dhaka", paymentMethodId: "cod",
}

afterEach(() => localStorage.clear())

describe("saved checkout details", () => {
  it("keeps only the name, phone and address on this browser (no note, no SMS choice, no delivery)", () => {
    saveDetails(values)
    expect(JSON.parse(localStorage.getItem(SAVED_KEY) ?? "")).toEqual({
      fullName: "Mere Kila", phone: "7000 0000", address1: "Lot 5", area: "Boroko", city: "Port Moresby", province: "National Capital District",
    })
    expect(readSavedDetails(localStorage.getItem(SAVED_KEY))).toMatchObject({ fullName: "Mere Kila", province: "National Capital District" })
  })

  it("forgets them when asked", () => {
    saveDetails(values)
    forgetDetails()
    expect(localStorage.getItem(SAVED_KEY)).toBeNull()
  })

  it("ignores something that is not ours or not sane (a broken or edited entry)", () => {
    expect(readSavedDetails(null)).toBeNull()
    expect(readSavedDetails("{not json")).toBeNull()
    expect(readSavedDetails(JSON.stringify({ fullName: 5 }))).toBeNull()
    expect(readSavedDetails(JSON.stringify({ fullName: "x".repeat(5000), phone: "", address1: "", area: "", city: "", province: "" }))).toBeNull()
  })

  it("starts the form from them, with the delivery zone that goes with the saved province", () => {
    const saved = readSavedDetails(JSON.stringify({ fullName: "Mere Kila", phone: "7000 0000", address1: "Lot 5", area: "", city: "Lae", province: "Morobe" }))
    expect(defaultsFromSaved(saved, { province: "National Capital District", deliveryOptionId: "so_inside_dhaka" })).toEqual({
      fullName: "Mere Kila", phone: "7000 0000", address1: "Lot 5", area: "", city: "Lae", province: "Morobe", deliveryOptionId: "so_outside_dhaka",
    })
    expect(defaultsFromSaved(null, { deliveryOptionId: "so_outside_dhaka" })).toEqual({ deliveryOptionId: "so_outside_dhaka" })
  })
})
