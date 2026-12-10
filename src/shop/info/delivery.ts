import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { cachedRead } from "@/shop/layout/cachedRead"
import { toMinor } from "@/shop/money/money"

// The delivery charges the owner set in the admin, from GET /store/kc/delivery (whole units of kina; they equal what checkout
// charges). Fees are a help to the shopper, so a failed read is "no fees", never an error page.

export type DeliveryFees = {
  /** Port Moresby (National Capital District), in toea. */
  insideMinor: number
  /** The rest of Papua New Guinea, in toea. */
  outsideMinor: number
  /** Delivery is free when the items come to at least this many toea; 0 = no free delivery. */
  freeOverMinor: number
}

const amount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0

export async function readDeliveryFees(call: StoreCall = {}): Promise<DeliveryFees | null> {
  try {
    const { delivery } = await storeGet<{ delivery?: { inside_fee?: unknown; outside_fee?: unknown; free_over?: unknown } }>("/store/kc/delivery", call)
    if (!delivery || !amount(delivery.inside_fee) || !amount(delivery.outside_fee) || !amount(delivery.free_over)) return null
    return { insideMinor: toMinor(delivery.inside_fee), outsideMinor: toMinor(delivery.outside_fee), freeOverMinor: toMinor(delivery.free_over) }
  } catch {
    return null
  }
}

const NO_FEES = new Error("the delivery charges could not be read")

/** For the bag panel on every page: one read a minute for the whole server; a failed read (null) is not kept. */
export function feesForPages(read: () => Promise<DeliveryFees | null> = readDeliveryFees, now: () => number = Date.now): () => Promise<DeliveryFees | null> {
  return cachedRead<DeliveryFees | null>(
    async () => {
      const fees = await read()
      if (!fees) throw NO_FEES
      return fees
    },
    null,
    now,
  )
}

export const deliveryFeesForPage = feesForPages()
