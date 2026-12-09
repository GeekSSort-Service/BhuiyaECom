import { docsEnabled, notFound, scalarBundle } from "@/server/api-docs"

export const dynamic = "force-dynamic"

export async function GET() {
  if (!docsEnabled()) return notFound()
  return new Response(new Uint8Array(await scalarBundle()), {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=86400" },
  })
}
