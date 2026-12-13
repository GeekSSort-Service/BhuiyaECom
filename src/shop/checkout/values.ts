// The checkout form's fields by name. The inputs are uncontrolled (autofill and typing are the browser's), so the values are
// read from the form when needed; the same names work for a Server Action reading FormData without JavaScript.
import type { CheckoutValues } from "./types"

const text = (data: FormData, name: string) => {
  const value = data.get(name)
  return typeof value === "string" ? value : ""
}

export function formValues(data: FormData): CheckoutValues {
  return {
    fullName: text(data, "fullName"),
    phone: text(data, "phone"),
    smsOk: data.get("smsOk") !== null,
    address1: text(data, "address1"),
    area: text(data, "area"),
    city: text(data, "city"),
    province: text(data, "province"),
    note: text(data, "note"),
    countryCode: text(data, "countryCode"),
    deliveryOptionId: text(data, "deliveryOptionId"),
    paymentMethodId: text(data, "paymentMethodId"),
  }
}
