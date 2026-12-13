import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { listBanners, shopLink } from "./banners"

describe("shopLink", () => {
  it("turns the API's old link shapes into this shop's addresses", () => {
    expect(shopLink("/categories/rice")).toBe("/category/rice")
    expect(shopLink("/products/basmati-rice")).toBe("/product/basmati-rice")
    expect(shopLink("/store")).toBe("/")
  })

  it("keeps other addresses of this shop and full https addresses", () => {
    expect(shopLink("/search?q=rice")).toBe("/search?q=rice")
    expect(shopLink("https://example.com/offer")).toBe("https://example.com/offer")
  })

  it("drops anything else: script addresses, protocol-relative addresses, empty or missing", () => {
    for (const bad of ["javascript:alert(1)", "//evil.example", "data:text/html,x", "mailto:a@b.c", "  ", "", null]) expect(shopLink(bad)).toBeNull()
  })
})

describe("listBanners", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())
  const banner = (over = {}) => ({ id: "b1", title: "Sale", image: "https://x/y.jpg", image_mobile: null, link: "/categories/rice", button_label: null, placement: "slide", ...over })

  it("reads the live banners and fixes their links", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ banners: [banner(), banner({ id: "b2", link: "javascript:x" })] })))
    const banners = await listBanners({ fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/banners")
    expect(banners.map((b) => b.link)).toEqual(["/category/rice", null])
  })

  it("fails when the banners cannot be read (the caller decides what to show)", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => new Response("{}", { status: 503 }))
    await expect(listBanners({ fetchImpl })).rejects.toMatchObject({ kind: "unavailable" })
  })
})
