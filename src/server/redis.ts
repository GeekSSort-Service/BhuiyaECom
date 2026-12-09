import "server-only"
import Redis from "ioredis"
import { env } from "./env"

// One connection per server process, made on first use (so `next build` needs no Redis and no REDIS_URL).
// Kept on globalThis in development, see db.ts.
const globalForRedis = globalThis as unknown as { redis?: Redis }

export function getRedis(): Redis {
  globalForRedis.redis ??= new Redis(env.redisUrl, {
    maxRetriesPerRequest: 2,
    connectTimeout: 5_000,
    lazyConnect: true,
  })
  return globalForRedis.redis
}
