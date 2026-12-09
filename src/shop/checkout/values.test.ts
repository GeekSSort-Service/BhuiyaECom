import { describe, expect, it } from "vitest"
import { formValues } from "./values"

describe("formValues", () => {
  it("reads the checkout form as typed, and the SMS box as yes or no", () => {
    const data = new FormData()
    data.set("fullName", " Mere Kila ")
    data.set("phone", "+675 7000-0000")
    data.set("smsOk", "on")
    data.set("address1", "Lot 5")
    data.set("city", "Port Moresby")
    data.set("countryCode", "pg")
    data.set("deliveryOptionId", "standard")
    expect(formValues(data)).toEqual({
      fullName: " Mere Kila ", phone: "+675 7000-0000", smsOk: true, address1: "Lot 5", area: "", city: "Port Moresby", province: "",
      note: "", countryCode: "pg", deliveryOptionId: "standard", paymentMethodId: "",
    })
  })

  it("reads an unticked SMS box as no", () => {
    expect(formValues(new FormData()).smsOk).toBe(false)
  })
})
