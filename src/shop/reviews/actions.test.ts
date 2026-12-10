import { beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({ calls: [] as unknown[][], reply: (async () => ({})) as () => Promise<unknown> }))
vi.mock("@/shop/api/client", () => ({ storePost: async (...a: unknown[]) => { api.calls.push(a); return api.reply() } }))
vi.mock("@/shop/api/address", () => ({ shopperAddress: async () => "203.0.113.9" }))

import { StoreApiError } from "@/shop/api/errors"
import { helpfulAction, writeReviewAction } from "./actions"

const good = { productId: "prod_" + "ab".repeat(8), name: "Ana K", phone: "7000 1234", rating: 5, title: "Lovely", body: "Cooks well and tastes good." }

describe("writeReviewAction (it takes what a browser sends, so it trusts nothing)", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.reply = async () => ({ published: false })
  })

  it("sends a good review with the phone in its one stored form, and says it waits for the owner", async () => {
    expect(await writeReviewAction(good)).toEqual({ ok: true, published: false })
    expect(api.calls[0][0]).toBe("/store/reviews")
    expect(api.calls[0][1]).toEqual({ product_id: good.productId, name: "Ana K", phone: "+67570001234", rating: 5, title: "Lovely", body: "Cooks well and tastes good." })
    expect(api.calls[0][2]).toEqual({ clientIp: "203.0.113.9" })
  })

  it("leaves the title out when it is empty", async () => {
    await writeReviewAction({ ...good, title: "   " })
    expect(api.calls[0][1]).not.toHaveProperty("title")
  })

  it("says which fields are wrong, in words, and never calls the API", async () => {
    const bad = await writeReviewAction({ productId: "x", name: "A", phone: "123", rating: 9, title: "t".repeat(121), body: "short" })
    expect(bad).toMatchObject({ ok: false, error: "invalid" })
    if (!bad.ok) expect(Object.keys(bad.fields ?? {}).sort()).toEqual(["body", "name", "phone", "rating", "title"])
    expect(api.calls).toEqual([])
  })

  it("refuses things that are not text or numbers at all", async () => {
    expect(await writeReviewAction({ ...good, name: {} as never })).toMatchObject({ ok: false, error: "invalid" })
    expect(await writeReviewAction(null as never)).toMatchObject({ ok: false, error: "invalid" })
    expect(api.calls).toEqual([])
  })

  it("passes the server's refusal on as words the shopper can read", async () => {
    api.reply = async () => { throw new StoreApiError(400, { message: "You've already reviewed this product" }) }
    expect(await writeReviewAction(good)).toEqual({ ok: false, error: "invalid", message: "You've already reviewed this product" })
  })

  it("says to try again later when the server is down or the limit is reached, never the raw error", async () => {
    api.reply = async () => { throw new StoreApiError(429, null) }
    expect(await writeReviewAction(good)).toMatchObject({ ok: false, error: "rate_limited" })
    api.reply = async () => { throw new StoreApiError(503, null) }
    expect(await writeReviewAction(good)).toMatchObject({ ok: false, error: "unavailable" })
  })
})

describe("helpfulAction", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.reply = async () => ({ helpful: 4 })
  })

  it("counts a vote and gives the new count", async () => {
    expect(await helpfulAction("rev_" + "ab".repeat(8))).toEqual({ ok: true, helpful: 4 })
    expect(api.calls[0][0]).toBe("/store/reviews/rev_" + "ab".repeat(8) + "/helpful")
  })

  it("refuses an id that is not a review id", async () => {
    expect(await helpfulAction("../x")).toMatchObject({ ok: false, error: "invalid" })
    expect(api.calls).toEqual([])
  })

  it("says so when the vote did not go through", async () => {
    api.reply = async () => { throw new StoreApiError(429, null) }
    expect(await helpfulAction("rev_" + "ab".repeat(8))).toMatchObject({ ok: false, error: "rate_limited" })
  })
})
