import { describe, expect, it } from "vitest"
import { fitInside } from "./pictureSize"

describe("a photo is made small enough before it is sent", () => {
  it("keeps its shape and never grows", () => {
    expect(fitInside(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 })
    expect(fitInside(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 })
    expect(fitInside(800, 600, 1600)).toEqual({ width: 800, height: 600 })
    expect(fitInside(5000, 3, 1600)).toEqual({ width: 1600, height: 1 })
  })
})
