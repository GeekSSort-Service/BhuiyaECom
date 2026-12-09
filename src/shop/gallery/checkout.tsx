// Gallery entries for the checkout parts (src/shop/checkout), every state side by side: the phone field, the address and
// contact fields, delivery options, payment, the summary, and the whole form idle, with errors, placing and refused.
// Registered in sections.tsx; the order and tracking entries are in order.tsx.
import type { ReactNode } from "react"
import { AddressFields } from "@/shop/checkout/AddressFields"
import { ContactFields } from "@/shop/checkout/ContactFields"
import { DeliveryOptionPicker } from "@/shop/checkout/DeliveryOptionPicker"
import { OrderSummary } from "@/shop/checkout/OrderSummary"
import { cashOnDelivery } from "@/shop/checkout/payment"
import { PaymentMethodNote } from "@/shop/checkout/PaymentMethodNote"
import { PhoneField } from "@/shop/checkout/PhoneField"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { SummaryRows } from "@/shop/checkout/SummaryRows"
import { addressChoices, checkoutSummary, deliveryOptions } from "@/shop/testing/checkout"
import { Group } from "./basics-actions"
import { CheckoutDemo } from "./checkout-demos"
import type { GallerySection } from "./sections"

const Grid = ({ children }: { children: ReactNode }) => <div className="grid w-full max-w-4xl gap-x-8 gap-y-6 md:grid-cols-2">{children}</div>
const Box = ({ children }: { children: ReactNode }) => <div className="w-full max-w-2xl rounded-xl border border-line bg-card p-5 shadow-card">{children}</div>
const rows = (over = {}) => ({ currencyCode: "pgk", itemsMinor: 5800, count: 4, discountMinor: 0, deliveryMinor: 0, totalMinor: 5800, ...over })

export const checkoutSections: GallerySection[] = [
  {
    id: "phone-field",
    title: "Checkout: phone field",
    note: "+675 shown as a chip and said in the hint; phone keypad; autofill of the national number; the rules are a prop (pngPhoneRules).",
    render: () => (
      <Grid>
        <PhoneField name="g-phone-a" rules={pngPhoneRules} required />
        <PhoneField name="g-phone-b" rules={pngPhoneRules} required defaultValue="+675 7000-0000" />
        <PhoneField name="g-phone-c" rules={pngPhoneRules} required error="Enter your mobile number" />
        <PhoneField name="g-phone-d" rules={pngPhoneRules} required defaultValue="7000" error="Enter a mobile number like 7000 0000" />
      </Grid>
    ),
  },
  {
    id: "address-fields",
    title: "Checkout: contact and address fields",
    note: "One Full name field; PNG address (house or village, suburb, town, province, landmark), no postcode; shipping autofill tokens. Empty, with errors, towns as a list.",
    render: () => (
      <div className="grid gap-6">
        <Group title="Empty">
          <Box>
            <ContactFields idPrefix="g-contact-a" rules={pngPhoneRules} />
            <AddressFields idPrefix="g-address-a" choices={addressChoices()} className="mt-5" />
          </Box>
        </Group>
        <Group title="Errors">
          <Box>
            <ContactFields idPrefix="g-contact-b" rules={pngPhoneRules} errors={{ fullName: "Enter your full name", phone: "Enter your mobile number" }} />
            <AddressFields
              idPrefix="g-address-b"
              choices={addressChoices()}
              defaults={{ note: "A very long note. ".repeat(18) }}
              errors={{ address1: "Enter your house, street or village", city: "Enter your town or district", province: "Choose your province", note: "Keep this to 300 characters or fewer" }}
              className="mt-5"
            />
          </Box>
        </Group>
        <Group title="Towns from the shop (a list), filled">
          <Box>
            <AddressFields
              idPrefix="g-address-c"
              choices={addressChoices({ cities: [{ value: "Port Moresby", label: "Port Moresby" }, { value: "Lae", label: "Lae" }] })}
              defaults={{ address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby", province: "National Capital District" }}
            />
          </Box>
        </Group>
      </div>
    ),
  },
  {
    id: "delivery-options",
    title: "Checkout: delivery options",
    note: "Several = radio cards with the price as a pill beside the name (Free in green words); one = a statement, not a choice of one; the error state.",
    render: () => (
      <Grid>
        <DeliveryOptionPicker name="g-delivery-a" options={deliveryOptions} currencyCode="pgk" defaultValue="standard" />
        <DeliveryOptionPicker name="g-delivery-b" options={deliveryOptions} currencyCode="pgk" error="Choose a delivery option" />
        <DeliveryOptionPicker name="g-delivery-c" options={[deliveryOptions[1]!]} currencyCode="pgk" />
        <DeliveryOptionPicker name="g-delivery-d" options={[{ id: "free", label: "Free delivery", priceMinor: 0, note: "Sample: we call before we come" }]} currencyCode="pgk" />
      </Grid>
    ),
  },
  {
    id: "payment-method",
    title: "Checkout: payment",
    note: "Cash on delivery only = a plain statement. More than one way = a radio group (sample second method).",
    render: () => (
      <Grid>
        <PaymentMethodNote name="g-pay-a" methods={[cashOnDelivery()]} />
        <PaymentMethodNote name="g-pay-b" methods={[cashOnDelivery(), { id: "mobile", label: "Mobile money (sample)", text: "Sample: pay from your phone wallet." }]} />
      </Grid>
    ),
  },
  {
    id: "order-summary",
    title: "Checkout: order summary",
    note: "Phone: closed, the count and total in its line. From 64rem: the open panel. Rows: discount with code, delivery not chosen yet, free.",
    render: () => (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="grid content-start gap-4">
          <Box><SummaryRows totals={rows({ discountMinor: 500, promoCode: "SAMPLE5", deliveryMinor: 1000, totalMinor: 6300 })} /></Box>
          <Box><SummaryRows totals={rows({ count: 1, deliveryMinor: null })} /></Box>
        </div>
        <OrderSummary summary={checkoutSummary()} />
      </div>
    ),
  },
  { id: "checkout-form", title: "Checkout form", note: "Idle. Two columns from 64rem (summary sticky right), one on a phone (summary closed first). Leave a field after typing to see it checked.", render: () => <CheckoutDemo state="idle" /> },
  { id: "checkout-form-errors", title: "Checkout form: errors", note: "After a failed submit: the summary at the top (it takes the focus) links to each field.", render: () => <CheckoutDemo state="errors" /> },
  { id: "checkout-form-placing", title: "Checkout form: placing", note: "The fields are inert and faded, the button busy: it cannot be sent twice.", render: () => <CheckoutDemo state="placing" /> },
  { id: "checkout-form-refused", title: "Checkout form: refused by the shop", note: "The server's message at the top; every typed word is kept.", render: () => <CheckoutDemo state="serverError" /> },
]
