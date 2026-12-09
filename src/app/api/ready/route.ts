// Readiness: PostgreSQL and Redis both answer, each within two seconds.
import { query } from "@/server/db"
import { getRedis } from "@/server/redis"

export const dynamic = "force-dynamic"

async function within<T>(work: Promise<T>, ms = 2_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

const check = (work: Promise<unknown>) =>
  within(work).then(
    () => "ok" as const,
    () => "down" as const,
  )

export async function GET() {
  const [postgres, cache] = await Promise.all([check(query("select 1")), check(Promise.resolve().then(() => getRedis().ping()))])
  const ready = postgres === "ok" && cache === "ok"
  return Response.json({ status: ready ? "ready" : "not ready", postgres, redis: cache }, { status: ready ? 200 : 503 })
}
