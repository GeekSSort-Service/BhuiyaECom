import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readShopContact, readShopProfile } from "./contact"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const details = (over: Record<string, string> = {}) =>
  answer({ shop_details: { phone: "", alt_phone: "", whatsapp: "", email: "", address: "", area_en: "", area_bn: "বাংলা", map_url: "", hours_en: "", hours_bn: "বাংলা", facebook: "", instagram: "", ...over } })

describe("readShopContact", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks the store API for the shop details", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => details())
    await readShopContact({ fetchImpl })
    expect(String(fetchImpl.mock.calls[0][0])).toMatch(/\/store\/kc\/shop-details$/)
  })

  it("is null when the owner has set nothing (the Bangla keys are ignored)", async () => {
    expect(await readShopContact({ fetchImpl: async () => details() })).toBeNull()
    expect(await readShopContact({ fetchImpl: async () => details({ phone: "  ", email: "" }) })).toBeNull()
  })

  it("gives only what is set: the phone as a tel: link, hours, address with its area, a map link", async () => {
    const contact = await readShopContact({
      fetchImpl: async () => details({ phone: "+675 7000 0000", email: "help@shop.example", hours_en: "8 am to 6 pm", address: "Sample street", area_en: "Boroko", map_url: "https://maps.example/x" }),
    })
    expect(contact).toEqual({
      phone: { label: "+675 7000 0000", href: "tel:+67570000000" },
      email: "help@shop.example",
      hours: "8 am to 6 pm",
      address: "Sample street, Boroko",
      mapUrl: "https://maps.example/x",
    })
  })

  it("leaves out a part that is not set, and a map link that is not https", async () => {
    const contact = await readShopContact({ fetchImpl: async () => details({ hours_en: "Mon to Sat", map_url: "http://maps.example/x" }) })
    expect(contact).toEqual({ hours: "Mon to Sat" })
    expect(await readShopContact({ fetchImpl: async () => details({ map_url: "javascript:alert(1)" }) })).toBeNull()
  })

  it("leaves out a phone with no digits", async () => {
    expect(await readShopContact({ fetchImpl: async () => details({ phone: "call us" }) })).toBeNull()
  })

  it("is null, and never throws, when the API fails", async () => {
    expect(await readShopContact({ fetchImpl: async () => answer({ message: "boom" }, 500) })).toBeNull()
    expect(await readShopContact({ fetchImpl: async () => { throw new Error("down") } })).toBeNull()
    expect(await readShopContact({ fetchImpl: async () => answer({}) })).toBeNull()
  })
})

describe("readShopProfile", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("is empty when the owner has set nothing: no contact, no social links, no tagline", async () => {
    expect(await readShopProfile({ fetchImpl: async () => details() })).toEqual({ contact: null, socials: [], tagline: "" })
  })

  it("gives the contact, the owner's English tagline and the social links that are set, in a fixed order", async () => {
    const profile = await readShopProfile({
      fetchImpl: async () =>
        details({ email: "help@shop.example", tagline_en: "  Your shop, at your door. ", tiktok: "https://tiktok.example/@shop", facebook: "https://facebook.example/shop", youtube: "" }),
    })
    expect(profile.contact).toEqual({ email: "help@shop.example" })
    expect(profile.tagline).toBe("Your shop, at your door.")
    expect(profile.socials).toEqual([
      { network: "facebook", href: "https://facebook.example/shop" },
      { network: "tiktok", href: "https://tiktok.example/@shop" },
    ])
  })

  it("leaves out a social link that is not https", async () => {
    const profile = await readShopProfile({ fetchImpl: async () => details({ instagram: "http://instagram.example/shop", youtube: "javascript:alert(1)" }) })
    expect(profile.socials).toEqual([])
  })

  it("throws when the API fails, so a cache can tell a failure from a shop with nothing set", async () => {
    await expect(readShopProfile({ fetchImpl: async () => answer({ message: "boom" }, 500) })).rejects.toThrow()
  })
})
