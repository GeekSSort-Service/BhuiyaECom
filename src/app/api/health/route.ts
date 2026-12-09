// Liveness: the process answers. Touches nothing else, so a database outage does not make the container restart.
export const dynamic = "force-dynamic"

export function GET() {
  return Response.json({ status: "ok" })
}
