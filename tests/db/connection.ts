// The database for `pnpm test:db`: `shop_test`, made fresh by scripts/test-db.sh from the Rust migrations. Never the dev `shop`.
import { Pool } from "pg"

export function testPool(): Pool {
  const url = process.env.TEST_DATABASE_URL
  if (!url) throw new Error("TEST_DATABASE_URL is not set. Run `pnpm test:db` (it makes the database and sets this).")
  // a guard: these tests must never run against the shop's own data
  if (!/\/[^/]*_test(\?|$)/.test(url)) throw new Error("TEST_DATABASE_URL must name a database that ends in _test")
  return new Pool({ connectionString: url, max: 2 })
}
