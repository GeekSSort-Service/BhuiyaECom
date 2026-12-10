import "server-only"
import { cookies } from "next/headers"
import { shopperAddress } from "@/shop/api/address"
import { storeGet, storePost, type StoreCall } from "@/shop/api/client"
import { StoreApiError } from "@/shop/api/errors"
import { cookieSession, isCartId, type BagSession } from "@/shop/bag/session"
import { t } from "@/shop/i18n/t"
import { formatMoney, toMinor } from "@/shop/money/money"
import type { OrderView } from "@/shop/order/types"
import { deliveryForProvince, toAddressBody, toCheckoutSummary, toDeliveryOptions, toOrderView, type StoreCheckoutCart, type StoreOrder } from "./mapper"
import { pngPhoneRules } from "./phone"
import type { CheckoutSummary, CheckoutValues, DeliveryOption, PlaceResult } from "./types"
import { validateCheckout } from "./validate"

/** Who may see an order after it is placed: the browser that placed it. The server's order page wants the cart the order came from. */
export type OrderAccess = {
  remember(orderId: string, cartId: string): Promise<void>
  cartFor(orderId: string): Promise<string | null>
}

type Deps = { session: BagSession; access: OrderAccess; call: StoreCall }

export type Loaded = { summary: CheckoutSummary; options: DeliveryOption[] }

const ORDER_ID = /^order_[0-9a-f]{32}$/
export const ORDER_COOKIE = "bx_order"
const DAY = 60 * 60 * 24

/** One cookie holding `<order id>:<cart id>` for the last order: private to the server, kept a day. */
export const cookieOrderAccess: OrderAccess = {
  async remember(orderId, cartId) {
    ;(await cookies()).set(ORDER_COOKIE, `${orderId}:${cartId}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: DAY })
  },
  async cartFor(orderId) {
    const [order, cart] = ((await cookies()).get(ORDER_COOKIE)?.value ?? "").split(":")
    return order === orderId && isCartId(cart) ? cart : null
  },
}

/** What the checkout needs from the server, in order: read the bag, place it, read the order. Money is the server's; this only carries it. */
export function createCheckoutService({ session, access, call }: Deps) {
  async function load(): Promise<Loaded | null> {
    const id = await session.get()
    if (!id) return null
    try {
      const { cart } = await storeGet<{ cart: StoreCheckoutCart }>(`/store/carts/${id}`, call)
      if (cart.completed_at || cart.items.length === 0) return null
      const options = await storeGet<{ shipping_options: Array<{ id: string; name: string; amount: number }> }>(`/store/shipping-options?cart_id=${id}`, call)
      return { summary: toCheckoutSummary(cart), options: toDeliveryOptions(options) }
    } catch (error) {
      if (error instanceof StoreApiError && error.kind === "cart_gone") return null
      throw error
    }
  }

  /** `seenTotalMinor`: the total on the button the shopper pressed. Only compared, never charged: the server prices the order. */
  async function place(values: CheckoutValues, seenTotalMinor?: number): Promise<PlaceResult> {
    // the same checks the form makes: a browser can send anything
    const fieldErrors = validateCheckout(values, { rules: pngPhoneRules, provinceRequired: true, cityIsChoice: false, deliveryRequired: false })
    if (Object.values(fieldErrors).some(Boolean)) return { ok: false, fieldErrors }
    const id = await session.get()
    if (!id) return { ok: false, message: t("checkout.bagEmpty") }
    const option = deliveryForProvince(values.province)
    if (!option) return { ok: false, fieldErrors: { province: t("checkout.province.missing") } }
    try {
      await storePost(`/store/carts/${id}`, toAddressBody(values), call)
      const { cart } = await storePost<{ cart: StoreCheckoutCart }>(`/store/carts/${id}/shipping-methods`, { option_id: option }, call)
      // the server's prices are the truth: if they moved since the shopper looked, they look again before anything is placed
      const totalMinor = toMinor(cart.total)
      if (seenTotalMinor !== undefined && totalMinor !== seenTotalMinor) {
        return { ok: false, refresh: true, message: t("checkout.totalChanged", { total: formatMoney(totalMinor, cart.currency_code) }) }
      }
      // never repeated: an order must not be placed twice (the server also answers a second press with the same order)
      const placed = await storePost<{ type: "order"; order: StoreOrder }>(`/store/carts/${id}/complete`, undefined, call)
      await access.remember(placed.order.id, id)
      await session.clear()
      return { ok: true, orderId: placed.order.id }
    } catch (error) {
      if (!(error instanceof StoreApiError)) throw error
      if (error.kind === "cart_gone") return { ok: false, message: t("checkout.bagEmpty") }
      // a refusal of ours (stock, a code that ended, a number) comes in the server's own words; anything else in ours
      return { ok: false, message: error.kind === "invalid" || error.kind === "out_of_stock" ? error.message : t(`error.${error.kind}` as "error.unavailable") }
    }
  }

  async function order(orderId: string): Promise<OrderView | null> {
    if (!ORDER_ID.test(orderId)) return null
    const cartId = await access.cartFor(orderId)
    if (!cartId) return null
    try {
      const { order: found } = await storeGet<{ order: StoreOrder }>(`/store/orders/${orderId}`, { ...call, headers: { ...call.headers, "x-kc-order-cart": cartId } })
      return toOrderView(found)
    } catch (error) {
      if (error instanceof StoreApiError && error.kind === "not_found") return null
      throw error
    }
  }

  return { load, place, order }
}

/** For this request: the shopper's cookies and address. */
export async function checkoutService() {
  return createCheckoutService({ session: cookieSession, access: cookieOrderAccess, call: { clientIp: await shopperAddress() } })
}
