// Readiness: the database (asked through the Rust server, which owns it: this app has no database login) and Redis
// both answer, each within two seconds.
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

// The Rust server's own check: 200 when its database answers, 503 when not.
async function databaseAnswers() {
  const base = process.env.API_INTERNAL_URL ?? `http://localhost:${process.env.API_PORT ?? "9100"}`
  const answer = await fetch(`${base}/health/deep`, { cache: "no-store", signal: AbortSignal.timeout(2_000) })
  if (!answer.ok) throw new Error(`database check answered ${answer.status}`)
}

export async function GET() {
  const [postgres, cache] = await Promise.all([check(databaseAnswers()), check(Promise.resolve().then(() => getRedis().ping()))])
  const ready = postgres === "ok" && cache === "ok"
  return Response.json({ status: ready ? "ready" : "not ready", postgres, redis: cache }, { status: ready ? 200 : 503 })
}
