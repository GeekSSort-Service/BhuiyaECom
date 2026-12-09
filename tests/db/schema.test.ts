// Rules about the database that every migration, old and new (0037 and later), must keep (RULES.md section 4).
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { testPool } from "./connection"

const pool = testPool()
afterAll(() => pool.end())

const names = async (sql: string) => (await pool.query<{ name: string }>(sql)).rows.map((r) => r.name)

describe("migrations", () => {
  it("every file in server/migrations has been applied, and all of them succeeded", async () => {
    const files = readdirSync(join(process.cwd(), "server", "migrations")).filter((f) => f.endsWith(".sql"))
    const { rows } = await pool.query<{ version: string; success: boolean }>(
      "select version, success from _sqlx_migrations order by version",
    )
    expect(rows.length).toBe(files.length)
    expect(rows.filter((r) => !r.success)).toEqual([])
  })

  it("versions follow the file numbers (no gap is hiding a missing file)", async () => {
    const files = readdirSync(join(process.cwd(), "server", "migrations"))
      .filter((f) => f.endsWith(".sql"))
      .map((f) => Number(f.slice(0, 4)))
      .sort((a, b) => a - b)
    const { rows } = await pool.query<{ version: string }>("select version from _sqlx_migrations order by version")
    expect(rows.map((r) => Number(r.version))).toEqual(files)
  })
})

describe("money and time", () => {
  it("no column is a float or a decimal: money is whole paisa", async () => {
    const found = await names(`select table_name||'.'||column_name as name from information_schema.columns
      where table_schema='public' and data_type in ('real','double precision','numeric','money')`)
    expect(found).toEqual([])
  })

  it("every money-looking column is an integer", async () => {
    const found = await names(`select table_name||'.'||column_name||' ('||data_type||')' as name
      from information_schema.columns
      where table_schema='public' and column_name ~ '(amount|price|total|cost|paisa|fee|balance)'
        and data_type not in ('bigint','integer','smallint')
        and column_name !~ '(_at|_id|_type|_kind|_name|_text|_note|_label|_status|_code|_mode|_method)$'`)
    expect(found).toEqual([])
  })

  it("every timestamp keeps its time zone (stored as UTC, shown as Asia/Dhaka)", async () => {
    const found = await names(`select table_name||'.'||column_name as name from information_schema.columns
      where table_schema='public' and data_type='timestamp without time zone'`)
    expect(found).toEqual([])
  })
})

describe("structure", () => {
  it("every table has a primary key", async () => {
    const found = await names(`select c.relname as name from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'
        and not exists (select 1 from pg_index i where i.indrelid=c.oid and i.indisprimary)`)
    expect(found).toEqual([])
  })

  it("the tables the shop stands on exist", async () => {
    const present = await names("select table_name as name from information_schema.tables where table_schema='public'")
    for (const table of ["orders", "products", "variants", "carts", "stock_movements", "staff_users", "sessions"]) {
      expect(present, table).toContain(table)
    }
  })
})
