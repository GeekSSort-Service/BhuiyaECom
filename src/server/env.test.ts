// Settings are read when used, never when the file is loaded: `next build` in the image has no .env.
import { afterEach, describe, expect, it, vi } from "vitest"
import { env } from "./env"

afterEach(() => vi.unstubAllEnvs())

describe("env", () => {
  it("loading the module needs no variables", () => {
    expect(env).toBeDefined()
  })

  it("reads REDIS_URL when asked", () => {
    vi.stubEnv("REDIS_URL", "redis://localhost:6390")
    expect(env.redisUrl).toBe("redis://localhost:6390")
  })

  it("names the missing variable and the fix", () => {
    vi.stubEnv("REDIS_URL", "")
    expect(() => env.redisUrl).toThrow(/REDIS_URL is not set.*\.env\.example/)
  })
})
