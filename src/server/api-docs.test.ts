// The API documentation helper: off unless asked for, and the spec it serves says the truth about who answers.
import { afterEach, describe, expect, it, vi } from "vitest"
import { adminSpec, docsEnabled, notFound } from "./api-docs"

afterEach(() => vi.unstubAllEnvs())

describe("docsEnabled", () => {
  it("is off when API_DOCS is not set", () => {
    vi.stubEnv("API_DOCS", "")
    expect(docsEnabled()).toBe(false)
  })

  it("is off for any value other than the word true", () => {
    for (const value of ["TRUE", "1", "yes", "on", "false"]) {
      vi.stubEnv("API_DOCS", value)
      expect(docsEnabled(), value).toBe(false)
    }
  })

  it("is on only for true", () => {
    vi.stubEnv("API_DOCS", "true")
    expect(docsEnabled()).toBe(true)
  })
})

describe("notFound", () => {
  it("answers 404 with a JSON message", async () => {
    const answer = notFound()
    expect(answer.status).toBe(404)
    expect(await answer.json()).toEqual({ message: "Not found" })
  })
})

describe("adminSpec", () => {
  it("describes the admin login and points at this app's /api", async () => {
    const spec = JSON.parse(await adminSpec())
    expect(spec.paths["/admin/login"].post).toBeDefined()
    expect(spec.servers).toEqual([{ url: "/api", description: "this app" }])
  })

  it("shows plain tag names, without the Rust module path", async () => {
    const spec = JSON.parse(await adminSpec())
    const tags = [
      ...(spec.tags ?? []).map((t: { name: string }) => t.name),
      ...Object.values<Record<string, { tags?: string[] }>>(spec.paths).flatMap((m) =>
        Object.values(m).flatMap((o) => o.tags ?? []),
      ),
    ]
    expect(tags.length).toBeGreaterThan(0)
    expect(tags.filter((t) => t.includes("::"))).toEqual([])
  })

  it("does not claim that unbuilt paths answer 501 (the Rust server answers them all)", async () => {
    const spec = JSON.parse(await adminSpec())
    expect(spec.info.description).not.toMatch(/501|not built yet/i)
    expect(spec.info.description).toMatch(/rust/i)
  })
})
