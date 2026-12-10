// The checkout's own checks, for the shopper's sake (the forms guide: client checks are for people, the server checks again
// for safety). One function per field, so the form can check a field when the shopper leaves it and all of them on submit.
import { t } from "@/shop/i18n/t"
import { phoneError } from "./phone"
import { fieldMax, type CheckoutField, type CheckoutValues, type FieldErrors, type PhoneRules } from "./types"

export type CheckContext = {
  rules: PhoneRules
  /** The shop gave provinces to pick from. */
  provinceRequired: boolean
  /** Towns are a list (Select), so the error says "Choose". */
  cityIsChoice: boolean
  /** More than one delivery option: the shopper must pick. */
  deliveryRequired: boolean
}

const tooLong = (text: string, max: number) => (text.length > max ? t("checkout.tooLong", { n: max }) : undefined)
const missing = (text: string, words: string) => (text.trim() === "" ? words : undefined)

const checks: Record<CheckoutField, (v: CheckoutValues, c: CheckContext) => string | undefined> = {
  fullName: (v) => missing(v.fullName, t("checkout.name.missing")) ?? tooLong(v.fullName.trim(), fieldMax.fullName),
  phone: (v, c) => phoneError(v.phone, c.rules) ?? undefined,
  address1: (v) => missing(v.address1, t("checkout.address1.missing")) ?? tooLong(v.address1.trim(), fieldMax.address1),
  area: (v) => tooLong(v.area.trim(), fieldMax.area),
  city: (v, c) => missing(v.city, t(c.cityIsChoice ? "checkout.city.missingChoice" : "checkout.city.missing")) ?? tooLong(v.city.trim(), fieldMax.city),
  province: (v, c) => (c.provinceRequired ? missing(v.province, t("checkout.province.missing")) : undefined),
  note: (v) => tooLong(v.note.trim(), fieldMax.note),
  deliveryOptionId: (v, c) => (c.deliveryRequired ? missing(v.deliveryOptionId, t("checkout.delivery.missing")) : undefined),
}

/** The order of the fields on the page: the error summary lists them in this order. */
export const fieldOrder = Object.keys(checks) as CheckoutField[]

export function validateField(field: CheckoutField, values: CheckoutValues, context: CheckContext): string | undefined {
  return checks[field](values, context)
}

export function validateCheckout(values: CheckoutValues, context: CheckContext): FieldErrors {
  const errors: FieldErrors = {}
  for (const field of fieldOrder) {
    const error = checks[field](values, context)
    if (error) errors[field] = error
  }
  return errors
}
