// The API documentation page: /api/docs (only when API_DOCS=true). Everything it needs comes from this app, nothing from a CDN.
import { docsEnabled, notFound } from "@/server/api-docs"

export const dynamic = "force-dynamic"

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>BhuiyaECom API</title>
  </head>
  <body>
    <!-- no telemetry, no promotional panels, no toolbar: just the reference -->
    <script
      id="api-reference"
      data-url="/api/docs/admin.json"
      data-configuration='{"telemetry":false,"showDeveloperTools":"never","showToolbar":"never","hideClientButton":true,"mcp":{"disabled":true},"agent":{"disabled":true},"hideDownloadButton":true}'
    ></script>
    <script src="/api/docs/scalar.js"></script>
  </body>
</html>`

export function GET() {
  if (!docsEnabled()) return notFound()
  return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })
}
