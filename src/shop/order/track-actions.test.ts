import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
const track = vi.hoisted(() => vi.fn(async () => ({ kind: "notFound" })))
vi.mock("./track-service", () => ({ createTrackService: () => ({ track }) }))

import { trackOrderAction } from "./track-actions"

describe("trackOrderAction", () => {
  beforeEach(() => track.mockClear())

  it("passes a well-formed search on, trimmed", async () => {
    await trackOrderAction({ orderNumber: " 1042 ", phone: "7000 0000" })
    expect(track).toHaveBeenCalledWith({ orderNumber: "1042", phone: "7000 0000" })
  })

  it("refuses anything that is not two short texts, without calling the service", async () => {
    for (const bad of [null, "x", {}, { orderNumber: 1, phone: "7" }, { orderNumber: "1", phone: "9".repeat(100) }, { orderNumber: "1".repeat(50), phone: "7" }]) {
      expect(await trackOrderAction(bad)).toEqual({ kind: "error" })
    }
    expect(track).not.toHaveBeenCalled()
  })
})
