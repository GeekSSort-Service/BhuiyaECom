import { describe, expect, it } from "vitest"
import { newKey } from "./key"

describe("the key made for one press of a button", () => {
  it("looks like the id the server expects, and is new every time", () => {
    const keys = Array.from({ length: 200 }, newKey)
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
