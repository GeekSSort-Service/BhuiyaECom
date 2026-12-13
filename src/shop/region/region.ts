import { storeGet, type StoreCall } from "@/shop/api/client"
import { StoreApiError } from "@/shop/api/errors"

export type Region = { id: string; name: string; currencyCode: string }

type RegionsAnswer = { regions: Array<{ id: string; name: string; currency_code: string }> }

/** The shop's region and currency. Read from the API on purpose: this file names no country and no currency. */
export async function getRegion(call: StoreCall = {}): Promise<Region> {
  const { regions } = await storeGet<RegionsAnswer>("/store/regions", call)
  const first = regions?.[0]
  if (!first) throw new StoreApiError(503, { message: "The store API named no region" })
  return { id: first.id, name: first.name, currencyCode: first.currency_code }
}
