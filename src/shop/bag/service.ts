import "server-only"
import { shopperAddress } from "@/shop/api/address"
import { storeDelete, storeGet, storePost, type StoreCall } from "@/shop/api/client"
import { StoreApiError } from "@/shop/api/errors"
import { getRegion } from "@/shop/region/region"
import { EMPTY_BAG, toBag, type StoreCart } from "./mapper"
import { cookieSession, type BagSession } from "./session"
import type { Bag, BagResult } from "./types"

type Deps = { session: BagSession; call: StoreCall }

const failure = (error: unknown, bag?: Bag): BagResult => {
  if (error instanceof StoreApiError) return { ok: false, error: error.kind, message: error.message, bag }
  throw error
}

/**
 * The bag: the server's cart is the truth, the cookie only remembers its id. A cart that is gone or already an order is forgotten
 * quietly; a server that is down never makes the shop forget it (a hiccup must not empty a shopper's bag). A write is never repeated
 * (an item must not be added twice); only "the cart is gone" starts a new cart once.
 */
export function createBagService({ session, call }: Deps) {
  async function accept(cart: StoreCart): Promise<BagResult> {
    const bag = toBag(cart)
    if (bag.completed) {
      await session.clear()
      return { ok: true, bag: EMPTY_BAG }
    }
    await session.set(cart.id)
    return { ok: true, bag }
  }

  async function read(): Promise<BagResult> {
    const id = await session.get()
    if (!id) return { ok: true, bag: EMPTY_BAG }
    try {
      return await accept((await storeGet<{ cart: StoreCart }>(`/store/carts/${id}`, call)).cart)
    } catch (error) {
      if (error instanceof StoreApiError && error.kind === "cart_gone") {
        await session.clear()
        return { ok: true, bag: EMPTY_BAG }
      }
      return failure(error)
    }
  }

  /** What the bag is now, to show beside a refusal. Never throws: a refusal is already the answer. */
  async function current(): Promise<Bag | undefined> {
    const result = await read().catch(() => null)
    return result?.ok ? result.bag : undefined
  }

  async function create(variantId: string, quantity: number): Promise<BagResult> {
    const region = await getRegion(call)
    const { cart } = await storePost<{ cart: StoreCart }>("/store/carts", { region_id: region.id, items: [{ variant_id: variantId, quantity }] }, call)
    return accept(cart)
  }

  async function add(variantId: string, quantity: number): Promise<BagResult> {
    try {
      const id = await session.get()
      if (!id) return await create(variantId, quantity)
      try {
        return await accept((await storePost<{ cart: StoreCart }>(`/store/carts/${id}/line-items`, { variant_id: variantId, quantity }, call)).cart)
      } catch (error) {
        if (!(error instanceof StoreApiError && error.kind === "cart_gone")) throw error
        await session.clear()
        return await create(variantId, quantity)
      }
    } catch (error) {
      return failure(error, await current())
    }
  }

  /** A bundle goes only into a bag that exists, so a shopper with none gets an empty one first. */
  async function startEmpty(): Promise<string> {
    const region = await getRegion(call)
    const { cart } = await storePost<{ cart: StoreCart }>("/store/carts", { region_id: region.id }, call)
    await session.set(cart.id)
    return cart.id
  }

  async function addBundle(bundleId: string): Promise<BagResult> {
    try {
      const put = (cartId: string) => storePost(`/store/bundles/${bundleId}/add`, { cart_id: cartId }, call)
      const id = (await session.get()) ?? (await startEmpty())
      try {
        await put(id)
      } catch (error) {
        // only "the bag is gone" starts a new one, once; any other refusal stands (a bundle must not be added twice)
        if (!(error instanceof StoreApiError && error.kind === "cart_gone")) throw error
        await session.clear()
        await put(await startEmpty())
      }
      return await read()
    } catch (error) {
      return failure(error, await current())
    }
  }

  async function setQuantity(lineId: string, quantity: number): Promise<BagResult> {
    const id = await session.get()
    if (!id) return { ok: true, bag: EMPTY_BAG }
    try {
      return await accept((await storePost<{ cart: StoreCart }>(`/store/carts/${id}/line-items/${lineId}`, { quantity }, call)).cart)
    } catch (error) {
      return failure(error, await current())
    }
  }

  async function remove(lineId: string): Promise<BagResult> {
    const id = await session.get()
    if (!id) return { ok: true, bag: EMPTY_BAG }
    try {
      return await accept((await storeDelete<{ parent: StoreCart }>(`/store/carts/${id}/line-items/${lineId}`, call)).parent)
    } catch (error) {
      return failure(error, await current())
    }
  }

  /** The whole set of codes wanted: `[code]` puts it on, `[]` takes it off. The server refuses a code that is wrong, off or too small a bag, in its own words. */
  async function setPromo(codes: string[]): Promise<BagResult> {
    const id = await session.get()
    if (!id) return { ok: true, bag: EMPTY_BAG }
    try {
      return await accept((await storePost<{ cart: StoreCart }>(`/store/carts/${id}`, { promo_codes: codes }, call)).cart)
    } catch (error) {
      return failure(error, await current())
    }
  }
  const applyPromo = (code: string) => setPromo([code])
  const removePromo = () => setPromo([])

  return { read, add, addBundle, setQuantity, remove, applyPromo, removePromo }
}

/** The bag for this request: the shopper's cookie and the shopper's address (the server's limits count shoppers). */
export async function bagService() {
  return createBagService({ session: cookieSession, call: { clientIp: await shopperAddress() } })
}
