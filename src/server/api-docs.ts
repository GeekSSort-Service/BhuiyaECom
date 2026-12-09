import "server-only"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

// The API documentation pages are off unless API_DOCS=true: they list every endpoint, so a public shop leaves them off.
export const docsEnabled = () => process.env.API_DOCS === "true"

export const notFound = () => Response.json({ message: "Not found" }, { status: 404 })

/** The admin API as the admin screens expect it (docs/openapi/admin.json), pointed at this app's /api. */
export async function adminSpec(): Promise<string> {
  const spec = JSON.parse(await readFile(join(process.cwd(), "docs", "openapi", "admin.json"), "utf8"))
  spec.info = {
    ...spec.info,
    title: "BhuiyaECom admin API",
    description:
      "The contract the admin screens (src/admin) call. Endpoints are built milestone by milestone; any path without its own " +
      "route file answers 501 `{ \"message\": \"Not built yet: ...\" }`.",
  }
  spec.servers = [{ url: "/api", description: "this app" }]
  // the tags carry the old server's module paths ("super::admin::orders"): show plain names
  const plain = (tag: string) => tag.replace(/^super::(admin::)?/, "")
  for (const methods of Object.values<Record<string, { tags?: string[] }>>(spec.paths)) {
    for (const operation of Object.values(methods)) {
      if (Array.isArray(operation?.tags)) operation.tags = operation.tags.map(plain)
    }
  }
  if (Array.isArray(spec.tags)) spec.tags = spec.tags.map((t: { name: string }) => ({ ...t, name: plain(t.name) }))
  return JSON.stringify(spec)
}

export const scalarBundle = () =>
  readFile(join(process.cwd(), "node_modules", "@scalar", "api-reference", "dist", "browser", "standalone.js"))
