import { describe, expect, it, vi } from "vitest"
import { optional } from "./optional"

describe("optional", () => {
  it("gives the value when the read works", async () => {
    expect(await optional("banners", async () => [1], [])).toEqual([1])
  })

  it("gives the fallback and logs the reason when the read fails: a decoration must not take the page down", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await optional("banners", async () => { throw new Error("down") }, ["none"])).toEqual(["none"])
    expect(log).toHaveBeenCalledWith(expect.stringContaining("banners"), expect.any(Error))
    log.mockRestore()
  })
})
