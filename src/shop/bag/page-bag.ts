import "server-only"
import { shopperAddress } from "@/shop/api/address"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { StoreApiError } from "@/shop/api/errors"
import { EMPTY_BAG, toBag, type StoreCart } from "./mapper"
import { cookieSession, type BagSession } from "./session"
import type { Bag } from "./types"

/**
 * The bag the layout renders first. A page render may not write cookies (Next.js allows that only in Server Actions and route
 * handlers), so this only READS: a cart that is gone or already an order shows as an empty bag and its cookie is tidied by the
 * shopper's next action. It never throws: a bag that cannot be read must not take the whole page down (the error is logged).
 */
export async function readPageBag({ session, call }: { session: Pick<BagSession, "get">; call: StoreCall }): Promise<Bag> {
  try {
    const id = await session.get()
    if (!id) return EMPTY_BAG
    const bag = toBag((await storeGet<{ cart: StoreCart }>(`/store/carts/${id}`, call)).cart)
    return bag.completed ? EMPTY_BAG : bag
  } catch (error) {
    if (!(error instanceof StoreApiError && error.kind === "cart_gone")) console.error("shop: the bag could not be read for the page", error)
    return EMPTY_BAG
  }
}

/** For this request: the shopper's cookie and address. */
export async function pageBag(): Promise<Bag> {
  return readPageBag({ session: cookieSession, call: { clientIp: await shopperAddress() } })
}
