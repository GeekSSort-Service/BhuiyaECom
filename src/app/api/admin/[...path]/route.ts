// Every admin address (/api/admin/...) that has no handler of its own yet. The admin screens (src/admin) expect the
// endpoints in spec/ of the plan they were copied from; each one is built as its own route file next to this one,
// and a more specific route always wins over this catch-all.
//
// Until then the answer is a plain 501 in the shape the screens already show: { "message": "..." }.
export const dynamic = "force-dynamic"

function notBuilt(request: Request) {
  const { pathname } = new URL(request.url)
  return Response.json({ message: `Not built yet: ${request.method} ${pathname}` }, { status: 501 })
}

export const GET = notBuilt
export const POST = notBuilt
export const PUT = notBuilt
export const PATCH = notBuilt
export const DELETE = notBuilt
