import "server-only"
import { Pool, type QueryResultRow } from "pg"
import { env } from "./env"

// One pool per server process, made on first use (so `next build` needs no database and no DATABASE_URL).
// In development hot reloading re-runs this file, so the pool is kept on globalThis.
const globalForDb = globalThis as unknown as { pgPool?: Pool }

export function getPool(): Pool {
  globalForDb.pgPool ??= new Pool({
    connectionString: env.databaseUrl,
    max: Number(process.env.PG_POOL_MAX ?? 10),
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // a query that runs for more than 15 seconds is a bug, not a slow page
    statement_timeout: 15_000,
  })
  return globalForDb.pgPool
}

export async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) {
  return getPool().query<T>(text, params)
}
