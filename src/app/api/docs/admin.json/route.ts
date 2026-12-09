import { adminSpec, docsEnabled, notFound } from "@/server/api-docs"

export const dynamic = "force-dynamic"

export async function GET() {
  if (!docsEnabled()) return notFound()
  return new Response(await adminSpec(), { headers: { "content-type": "application/json", "cache-control": "no-store" } })
}
