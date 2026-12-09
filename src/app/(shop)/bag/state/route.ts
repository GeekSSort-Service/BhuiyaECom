import { bagService } from "@/shop/bag/service"

// The header's bag count. Lives outside /api on purpose: nginx sends every /api/* to the Rust server. Never cached: it is the shopper's own.
export const dynamic = "force-dynamic"

const NO_STORE = { "cache-control": "no-store" }

export async function GET() {
  const result = await (await bagService()).read()
  // a bag that cannot be read must not break the page around it: the header shows an empty bag
  const body = result.ok ? { count: result.bag.count, totalMinor: result.bag.totalMinor, currencyCode: result.bag.currencyCode } : { count: 0, totalMinor: 0, currencyCode: "" }
  return Response.json(body, { headers: NO_STORE })
}
