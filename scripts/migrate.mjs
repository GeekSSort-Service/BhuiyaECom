// Brings the database up to date: runs each file of db/migrations that has not run yet, in name order, each in one
// transaction, and records it in schema_migrations. Run with `pnpm db:migrate`.
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import pg from "pg"

const url = process.env.DATABASE_URL
if (!url) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env and run: pnpm db:migrate (it reads .env)")
  process.exit(1)
}

const dir = join(process.cwd(), "db", "migrations")
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()

const client = new pg.Client({ connectionString: url })
await client.connect()
try {
  // one migration run at a time, even if two deploys start together
  await client.query("select pg_advisory_lock(727274)")
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  )
  const done = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name))

  let ran = 0
  for (const file of files) {
    if (done.has(file)) continue
    const sql = readFileSync(join(dir, file), "utf8")
    try {
      await client.query("begin")
      await client.query(sql)
      await client.query("insert into schema_migrations (name) values ($1)", [file])
      await client.query("commit")
    } catch (error) {
      await client.query("rollback").catch(() => {})
      console.error(`FAILED ${file}: ${error instanceof Error ? error.message : error}`)
      process.exitCode = 1
      break
    }
    console.log(`applied ${file}`)
    ran += 1
  }
  if (process.exitCode !== 1) console.log(ran === 0 ? "database is up to date" : `${ran} migration(s) applied`)
} finally {
  await client.end()
}
