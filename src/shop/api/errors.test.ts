import { describe, expect, it } from "vitest"
import { classifyApiError } from "./errors"

// The one place that reads the server's message text, so the day the API changes this is the only file to change.
describe("classifyApiError", () => {
  it("treats a server error or no answer at all as 'unavailable', never as a missing bag", () => {
    expect(classifyApiError(500, { type: "unknown_error", message: "An unknown error occurred." })).toBe("unavailable")
    expect(classifyApiError(503, null)).toBe("unavailable")
    expect(classifyApiError(0, null)).toBe("unavailable")
  })

  it("reads 429 as 'rate_limited'", () => {
    expect(classifyApiError(429, { type: "not_allowed", message: "Too many requests" })).toBe("rate_limited")
  })

  it("reads a missing or completed cart as 'cart_gone' so the shop can start a new bag", () => {
    expect(classifyApiError(404, { type: "not_found", message: "Cart not found" })).toBe("cart_gone")
    expect(classifyApiError(400, { type: "invalid_data", message: "Cart is already completed." })).toBe("cart_gone")
  })

  it("reads the stock refusals as 'out_of_stock'", () => {
    expect(classifyApiError(400, { type: "not_allowed", message: "Some variant does not have the required inventory" })).toBe("out_of_stock")
    expect(classifyApiError(400, { type: "invalid_data", message: "An item in your bag is no longer available" })).toBe("out_of_stock")
  })

  it("reads any other 404 as 'not_found' and any other 4xx as 'invalid'", () => {
    expect(classifyApiError(404, { type: "not_found", message: "Product not found" })).toBe("not_found")
    expect(classifyApiError(400, { type: "invalid_data", message: "Please enter a valid mobile number" })).toBe("invalid")
  })

  it("treats a refused publishable key as our own setup problem, not the shopper's", () => {
    expect(classifyApiError(400, { type: "not_allowed", message: "A valid publishable key is required to proceed with the request" })).toBe("unavailable")
  })

  it("copes with an answer that is not the usual shape", () => {
    expect(classifyApiError(400, "<html>")).toBe("invalid")
    expect(classifyApiError(404, undefined)).toBe("not_found")
  })
})
