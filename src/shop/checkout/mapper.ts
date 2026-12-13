// The server's cart, shipping options and order become what the checkout and order components take (checkout/types.ts and
// order/types.ts). Pure functions, no server-only imports, so tests and stories use them. Amounts arrive as decimals in whole units
// and leave in minor units, once, here (money/money.ts: toMinor). The only file besides bag/mapper.ts that reads the server's shapes.
import type { DeliveryArea } from "@/shop/bag/area"
import { toMinor } from "@/shop/money/money"
import type { OrderStatus, OrderView } from "@/shop/order/types"
import { cashOnDelivery } from "./payment"
import { pngPhoneRules, toE164 } from "./phone"
import type { CheckoutSummary, CheckoutValues, DeliveryOption } from "./types"

type Address = { first_name?: string; last_name?: string; phone?: string; address_1?: string; address_2?: string; city?: string; province?: string; country_code?: string }

export type StoreCheckoutCart = {
  id: string
  currency_code: string
  completed_at: string | null
  item_subtotal: number
  discount_total: number
  shipping_total: number
  total: number
  promotions: Array<{ code: string }>
  shipping_methods: Array<{ name: string; amount: number }>
  items: Array<{ id: string; title: string; product_title: string; variant_title: string; thumbnail: string | null; quantity: number; unit_price: number; total: number; compare_at_unit_price?: number | null }>
}

/** (regular - now) x quantity per line, only where the regular price is higher: the same sum as the bag's "You save". */
function savedOn(items: StoreCheckoutCart["items"]): number {
  return items.reduce((sum, item) => {
    const was = item.compare_at_unit_price == null ? 0 : toMinor(item.compare_at_unit_price)
    const now = toMinor(item.unit_price)
    return sum + (was > now ? (was - now) * item.quantity : 0)
  }, 0)
}

export function toCheckoutSummary(cart: StoreCheckoutCart): CheckoutSummary {
  return {
    lines: cart.items.map((item) => ({
      id: item.id,
      title: item.product_title,
      variantTitle: item.variant_title || null,
      imageUrl: item.thumbnail,
      quantity: item.quantity,
      lineMinor: toMinor(item.total),
    })),
    totals: {
      currencyCode: cart.currency_code,
      itemsMinor: toMinor(cart.item_subtotal),
      count: cart.items.reduce((sum, item) => sum + item.quantity, 0),
      discountMinor: toMinor(cart.discount_total),
      promoCode: cart.promotions[0]?.code ?? null,
      savedMinor: savedOn(cart.items),
      // no delivery method on the cart yet = not chosen: the total then has no delivery in it
      deliveryMinor: cart.shipping_methods.length > 0 ? toMinor(cart.shipping_total) : null,
      totalMinor: toMinor(cart.total),
    },
  }
}

export function toDeliveryOptions(answer: { shipping_options: Array<{ id: string; name: string; amount: number }> }): DeliveryOption[] {
  return answer.shipping_options.map((option) => ({ id: option.id, label: option.name, priceMinor: toMinor(option.amount) }))
}

/** The server's two zones: the capital district is inside, everywhere else outside. The ids are the server's own. */
export const INSIDE_ZONE = "so_inside_dhaka"
export const OUTSIDE_ZONE = "so_outside_dhaka"
/** The one district the server calls inside (domain/totals.rs INSIDE_DHAKA_DISTRICT), exactly. */
export const CAPITAL_DISTRICT = "National Capital District"

export function deliveryForProvince(province: string): string | undefined {
  if (!province) return undefined
  return province === CAPITAL_DISTRICT ? INSIDE_ZONE : OUTSIDE_ZONE
}

/** The bag panel's area as the checkout's start: Port Moresby is the capital district; elsewhere the province is the shopper's to pick. */
export function defaultsForArea(area: DeliveryArea | null): Partial<CheckoutValues> {
  if (area === "pom") return { province: CAPITAL_DISTRICT, deliveryOptionId: INSIDE_ZONE }
  if (area === "png") return { deliveryOptionId: OUTSIDE_ZONE }
  return {}
}

/** What to save on the cart before it is placed. The server reads the delivery zone from `city`, so Port Moresby sends the district's own name. */
export function toAddressBody(values: CheckoutValues) {
  const phone = toE164(values.phone, pngPhoneRules) ?? values.phone
  const inCapital = values.province === CAPITAL_DISTRICT
  const area = inCapital ? [values.area, values.city].map((part) => part.trim()).filter(Boolean).join(", ") : values.area
  return {
    shipping_address: {
      first_name: values.fullName,
      last_name: "",
      phone,
      address_1: values.address1,
      address_2: area,
      city: inCapital ? CAPITAL_DISTRICT : values.city,
      province: values.province,
      country_code: values.countryCode,
    },
    metadata: { ...(values.note ? { kc_note: values.note } : {}), kc_sms_ok: values.smsOk, kc_phone: phone, kc_source: "web" as const },
  }
}

export type StoreOrder = {
  id: string
  display_id: number
  created_at: string
  status: "pending" | "canceled"
  currency_code: string
  item_subtotal: number
  discount_total: number
  shipping_total: number
  tax_total: number
  total: number
  metadata: { kc_confirmation?: string; kc_courier?: { status: string } & Record<string, unknown> }
  shipping_address: Address
  shipping_methods: Array<{ name: string; amount: number }>
  items: Array<{ id: string; title: string; product_title: string; product_handle?: string; product_id?: string; variant_id?: string; variant_title?: string; thumbnail: string | null; quantity: number; unit_price: number; compare_at_unit_price?: number | null }>
}

function stageOf(order: StoreOrder): OrderStatus {
  if (order.status === "canceled" || order.metadata.kc_confirmation === "cancelled") return "cancelled"
  const courier = order.metadata.kc_courier?.status
  if (courier === "delivered") return "delivered"
  if (courier) return "on_the_way"
  return order.metadata.kc_confirmation === "confirmed" ? "confirmed" : "placed"
}

/** Only the last four digits of the phone ever reach a page. */
const masked = (phone: string | undefined) => (phone && phone.length >= 4 ? `•••• ${phone.slice(-4)}` : null)

export function toOrderView(order: StoreOrder): OrderView {
  const address = order.shipping_address
  return {
    id: order.id,
    number: String(order.display_id),
    status: stageOf(order),
    placedAt: order.created_at,
    firstName: (address.first_name ?? "").trim().split(/\s+/)[0] ?? "",
    lines: order.items.map((item) => ({
      id: item.id,
      title: item.product_title,
      variantTitle: item.variant_title || null,
      imageUrl: item.thumbnail,
      quantity: item.quantity,
      lineMinor: toMinor(item.unit_price) * item.quantity,
    })),
    totals: {
      currencyCode: order.currency_code,
      itemsMinor: toMinor(order.item_subtotal),
      count: order.items.reduce((sum, item) => sum + item.quantity, 0),
      discountMinor: toMinor(order.discount_total),
      deliveryMinor: toMinor(order.shipping_total),
      totalMinor: toMinor(order.total),
    },
    address: {
      fullName: [address.first_name, address.last_name].filter(Boolean).join(" "),
      address1: address.address_1 ?? "",
      area: address.address_2 ?? "",
      // the zone name the server reads from `city` is the province itself for the capital: say it once
      city: address.city && address.city !== address.province ? address.city : "",
      province: address.province ?? "",
      note: "",
    },
    deliveryLabel: order.shipping_methods[0]?.name ?? "",
    payment: cashOnDelivery(),
    phoneMasked: masked(address.phone),
  }
}
