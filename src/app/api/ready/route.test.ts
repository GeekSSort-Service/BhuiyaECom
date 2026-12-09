// Readiness: the Rust server (which owns the database) and Redis must both answer, each within two seconds;
// otherwise 503 and which one is down. This app has no database login of its own.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const ping = vi.fn()
const fetchMock = vi.fn()
vi.mock("@/server/redis", () => ({ getRedis: () => ({ ping }) }))

import { GET } from "./route"

beforeEach(() => {
  ping.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubEnv("API_INTERNAL_URL", "http://api.test:9000")
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const apiSays = (status: number) => fetchMock.mockResolvedValue(new Response("{}", { status }))

describe("GET /api/ready", () => {
  it("is 200 ready when the server and Redis answer", async () => {
    apiSays(200)
    ping.mockResolvedValue("PONG")
    const answer = await GET()
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({ status: "ready", postgres: "ok", redis: "ok" })
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test:9000/health/deep")
  })

  it("is 503 and names PostgreSQL when the server says the database is down", async () => {
    apiSays(503)
    ping.mockResolvedValue("PONG")
    const answer = await GET()
    expect(answer.status).toBe(503)
    expect(await answer.json()).toEqual({ status: "not ready", postgres: "down", redis: "ok" })
  })

  it("is 503 and names PostgreSQL when the server cannot be reached", async () => {
    fetchMock.mockRejectedValue(new Error("connection refused"))
    ping.mockResolvedValue("PONG")
    const answer = await GET()
    expect(answer.status).toBe(503)
    expect((await answer.json()).postgres).toBe("down")
  })

  it("is 503 and names Redis when only it is down", async () => {
    apiSays(200)
    ping.mockRejectedValue(new Error("no REDIS_URL"))
    const answer = await GET()
    expect(answer.status).toBe(503)
    expect(await answer.json()).toEqual({ status: "not ready", postgres: "ok", redis: "down" })
  })

  it("counts a check that takes longer than two seconds as down", async () => {
    vi.useFakeTimers()
    fetchMock.mockReturnValue(new Promise(() => {}))
    ping.mockResolvedValue("PONG")
    const pending = GET()
    await vi.advanceTimersByTimeAsync(2_001)
    const answer = await pending
    expect(answer.status).toBe(503)
    expect((await answer.json()).postgres).toBe("down")
  })
})
