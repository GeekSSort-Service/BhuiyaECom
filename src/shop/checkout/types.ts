// What the checkout components take and give: plain data, no API shapes (the lead's mapper turns the store API into these).
// Money is in integer minor units (toea for PGK) with its currency code; the server computes every amount (RULES 3.2).

/**
 * The country's phone rules, from the shop's settings (RULES 3.9): changing country changes this object, never a component.
 * Plain data, so a server page can pass it to a client form. `checkout/phone.ts` makes it (`makePhoneRules`, `pngPhoneRules`)
 * and checks with it (`phoneError`, `toE164`).
 */
export type PhoneRules = {
  /** Digits only: "675". */
  countryCode: string
  /** Shown before the field: "+675". */
  prefix: string
  /** The national number's pattern as RegExp source text, digits only: "^7\\d{7}$". */
  national: string
  /** A sample national number for hints and errors, e.g. "7000 0000". */
  example: string
  /** The most characters the shopper may type (with spaces and the country code). */
  maxLength: number
}

/** One choice of a Select (province, town). */
export type Choice = { value: string; label: string }

/** What the address part needs from the shop: the country (sent hidden) and the lists to pick from. */
export type AddressChoices = {
  countryCode: string
  provinces: Choice[]
  /** Towns or districts to pick from; none = a text field. */
  cities?: Choice[]
}

/** A way to deliver. `priceMinor` 0 = free, null = the shop tells the price when it calls. */
export type DeliveryOption = { id: string; label: string; priceMinor: number | null; note?: string }

/** A way to pay. Cash on delivery is the only one at launch (D7); `cashOnDelivery()` in payment.ts makes it. */
export type PaymentMethod = { id: string; label: string; text?: string }

/** One line of the order summary. */
export type SummaryLine = {
  id: string
  title: string
  variantTitle?: string | null
  imageUrl: string | null
  quantity: number
  lineMinor: number
}

/** The money rows, as the server computed them. `deliveryMinor` null = not chosen yet. */
export type SummaryTotals = {
  currencyCode: string
  itemsMinor: number
  /** The pieces in the order (a line of 3 counts 3). */
  count: number
  discountMinor: number
  promoCode?: string | null
  deliveryMinor: number | null
  totalMinor: number
  /** What the shopper saves against the regular prices; "You save" shows when above 0. */
  savedMinor?: number
}

export type CheckoutSummary = { lines: SummaryLine[]; totals: SummaryTotals }

/** Everything the shopper typed or picked; `onSubmit` gets this. Text is kept as typed (trimmed by the lead's parser). */
export type CheckoutValues = {
  fullName: string
  phone: string
  smsOk: boolean
  address1: string
  area: string
  city: string
  province: string
  note: string
  countryCode: string
  deliveryOptionId: string
  paymentMethodId: string
}

export type CheckoutField = Exclude<keyof CheckoutValues, "countryCode" | "smsOk" | "paymentMethodId">

/** Words per field ("Enter your full name"). */
export type FieldErrors = Partial<Record<CheckoutField, string>>

/** What placing the order answers. A refusal keeps the form as it is and shows these; `refresh` = the server's prices moved, read them again. */
export type PlaceResult = { ok: true; orderId: string } | { ok: false; fieldErrors?: FieldErrors; message?: string; refresh?: boolean }

/** What the checkout popup reads when it opens (loadCheckoutAction): the bag and its delivery options, or why not. */
export type CheckoutLoad = { ok: true; summary: CheckoutSummary; options: DeliveryOption[] } | { ok: false; reason: "empty" | "failed" }

/** The longest text each field takes (the store API's Address and CartMetadata limits). */
export const fieldMax = { fullName: 200, address1: 250, area: 120, city: 60, province: 60, note: 300 } as const
