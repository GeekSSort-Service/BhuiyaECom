import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { StoreApiError } from "./errors"
import { storeGet, storePost } from "./client"

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

describe("the store client", () => {
  beforeEach(() => {
    vi.stubEnv("PUBLISHABLE_KEY", "pk_test_key")
    vi.stubEnv("API_INTERNAL_URL", "http://api.test:9000")
  })
  afterEach(() => vi.unstubAllEnvs())

  it("can be imported with no environment at all (next build has no .env)", async () => {
    vi.unstubAllEnvs()
    vi.stubEnv("PUBLISHABLE_KEY", "")
    vi.stubEnv("API_INTERNAL_URL", "")
    await expect(import("./client")).resolves.toBeDefined()
  })

  it("says what is missing when a call is made without the publishable key", async () => {
    vi.stubEnv("PUBLISHABLE_KEY", "")
    await expect(storeGet("/store/regions", { fetchImpl: vi.fn() })).rejects.toThrow(/PUBLISHABLE_KEY/)
  })

  it("sends the key, asks for JSON, never lets the answer be cached, and passes the shopper's address on", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ ok: true }))
    await storeGet("/store/regions", { fetchImpl, clientIp: "203.0.113.7" })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe("http://api.test:9000/store/regions")
    expect(init.method).toBe("GET")
    expect(init.cache).toBe("no-store")
    expect(init.headers["x-publishable-api-key"]).toBe("pk_test_key")
    expect(init.headers["x-forwarded-for"]).toBe("203.0.113.7")
    expect(init.headers.accept).toBe("application/json")
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it("sends no address header when it does not know one", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({}))
    await storeGet("/store/regions", { fetchImpl })
    expect(fetchImpl.mock.calls[0][1].headers).not.toHaveProperty("x-forwarded-for")
  })

  it("sends extra headers the caller asks for (the order's cart id), without letting them replace the key", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({}))
    await storeGet("/store/orders/order_1", { fetchImpl, headers: { "x-kc-order-cart": "cart_x", "x-publishable-api-key": "stolen" } })
    const { headers } = fetchImpl.mock.calls[0][1]
    expect(headers["x-kc-order-cart"]).toBe("cart_x")
    expect(headers["x-publishable-api-key"]).toBe("pk_test_key")
  })

  it("falls back to the local server port when no internal URL is set", async () => {
    vi.stubEnv("API_INTERNAL_URL", "")
    vi.stubEnv("API_PORT", "9123")
    const fetchImpl = vi.fn().mockResolvedValue(json({}))
    await storeGet("/store/regions", { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toBe("http://localhost:9123/store/regions")
  })

  it("posts a JSON body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ cart: { id: "cart_1" } }))
    const answer = await storePost<{ cart: { id: string } }>("/store/carts", { items: [] }, { fetchImpl })
    const [, init] = fetchImpl.mock.calls[0]
    expect(init.method).toBe("POST")
    expect(init.headers["content-type"]).toBe("application/json")
    expect(init.body).toBe(JSON.stringify({ items: [] }))
    expect(answer.cart.id).toBe("cart_1")
  })

  it("retries a read once when the server is briefly unavailable", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json({ message: "busy" }, 503)).mockResolvedValueOnce(json({ regions: [] }))
    await expect(storeGet("/store/regions", { fetchImpl })).resolves.toEqual({ regions: [] })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it("retries a read once when the connection fails, and gives up after the second try", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"))
    await expect(storeGet("/store/regions", { fetchImpl })).rejects.toMatchObject({ kind: "unavailable", status: 0 })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it("never retries a write: an order must not be placed twice", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ message: "busy" }, 503))
    await expect(storePost("/store/carts/c/complete", {}, { fetchImpl })).rejects.toMatchObject({ kind: "unavailable", status: 503 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("does not retry a refusal, and keeps what the server said", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ type: "invalid_data", message: "Please enter a valid mobile number" }, 400))
    const failure = await storePost("/store/carts/c", {}, { fetchImpl }).catch((e) => e)
    expect(failure).toBeInstanceOf(StoreApiError)
    expect(failure).toMatchObject({ kind: "invalid", status: 400, message: "Please enter a valid mobile number" })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("treats a good status with a body that is not JSON as unavailable", async () => {
    // a fresh Response each call: a body can only be read once, and a bad page is retried like any failed read
    const fetchImpl = vi.fn().mockImplementation(async () => new Response("<html>oops</html>", { status: 200 }))
    await expect(storeGet("/store/regions", { fetchImpl })).rejects.toMatchObject({ kind: "unavailable" })
  })
})
