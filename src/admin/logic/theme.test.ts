import { describe, expect, it } from "vitest"
import { readTheme } from "./theme"

describe("the saved light or dark choice", () => {
  it("is one of three, and anything else means following the device", () => {
    expect(readTheme("light")).toBe("light")
    expect(readTheme("dark")).toBe("dark")
    expect(readTheme("system")).toBe("system")
    expect(readTheme(null)).toBe("system")
    expect(readTheme("purple")).toBe("system")
  })
})
