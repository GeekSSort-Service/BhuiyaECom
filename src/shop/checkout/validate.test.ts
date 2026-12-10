import { describe, expect, it } from "vitest"
import { pngPhoneRules } from "./phone"
import type { CheckoutValues } from "./types"
import { validateCheckout, validateField } from "./validate"

const good: CheckoutValues = {
  fullName: "Mere Kila", phone: "7000 0000", smsOk: true, address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby",
  province: "NCD", note: "", countryCode: "pg", deliveryOptionId: "standard", paymentMethodId: "cod",
}
const ctx = { rules: pngPhoneRules, provinceRequired: true, cityIsChoice: false, deliveryRequired: true }

describe("validateCheckout", () => {
  it("finds nothing wrong with a complete order", () => {
    expect(validateCheckout(good, ctx)).toEqual({})
  })

  it("names every missing required field, in the order of the form", () => {
    const empty = { ...good, fullName: " ", phone: "", address1: "", city: "", province: "", deliveryOptionId: "" }
    expect(Object.keys(validateCheckout(empty, ctx))).toEqual(["fullName", "phone", "address1", "city", "province", "deliveryOptionId"])
    expect(validateCheckout(empty, ctx).fullName).toBe("Enter your full name")
  })

  it("leaves the area and the note optional", () => {
    expect(validateCheckout({ ...good, area: "", note: "" }, ctx)).toEqual({})
  })

  it("uses the country's phone rules", () => {
    expect(validateCheckout({ ...good, phone: "7000" }, ctx).phone).toBe("Enter a mobile number like 7000 0000")
  })

  it("refuses text longer than the API keeps", () => {
    expect(validateCheckout({ ...good, note: "a".repeat(301) }, ctx).note).toBe("Keep this to 300 characters or fewer")
  })

  it("asks to choose a town when towns are a list, and does not need a province or delivery choice the shop does not offer", () => {
    const relaxed = { ...ctx, provinceRequired: false, deliveryRequired: false, cityIsChoice: true }
    expect(validateCheckout({ ...good, city: "", province: "", deliveryOptionId: "" }, relaxed)).toEqual({ city: "Choose your town or district" })
  })
})

describe("validateField", () => {
  it("checks one field only (used when the shopper leaves it)", () => {
    expect(validateField("phone", { ...good, phone: "12", fullName: "" }, ctx)).toBe("Enter a mobile number like 7000 0000")
    expect(validateField("area", good, ctx)).toBeUndefined()
  })
})
