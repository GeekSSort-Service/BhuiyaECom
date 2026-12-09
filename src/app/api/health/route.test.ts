// Liveness: the process answers, and it touches nothing else (no database, no Redis).
import { describe, expect, it } from "vitest"
import { GET } from "./route"

describe("GET /api/health", () => {
  it("answers 200 {status: ok} with no environment at all", async () => {
    const answer = GET()
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({ status: "ok" })
  })
})
