import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { toBundle, type Bundle, type StoreBundle } from "./bundle"

/**
 * The bundles on offer now that hold this product, the owner's order first. A bundle is an extra: when they cannot be read the
 * product page still works, so this gives none and logs, it never throws.
 */
export async function listBundles(productId: string, call: StoreCall = {}): Promise<Bundle[]> {
  try {
    const answer = await storeGet<{ bundles: StoreBundle[] }>(`/store/bundles?product_id=${encodeURIComponent(productId)}`, call)
    return answer.bundles.map(toBundle)
  } catch (error) {
    console.error("shop: bundles could not be read", error)
    return []
  }
}
