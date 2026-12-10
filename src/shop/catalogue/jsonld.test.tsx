// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { detail } from "@/shop/testing/fixtures"
import { breadcrumbJsonLd, JsonLd, productJsonLd } from "./jsonld"

const rice = detail({
  title: "Basmati rice", handle: "basmati", description: "Long grain rice.", currencyCode: "pgk", sku: "RC-5",
  images: [{ id: "i", url: "https://shop.example/rice.png" }],
  categories: [{ id: "c", name: "Rice & grains", handle: "rice" }],
  variants: [{ id: "v1", title: "one", priceMinor: 3290, wasMinor: 3650, soldOut: false, maxQuantity: 9 }],
})

describe("productJsonLd", () => {
  it("describes the product with one offer: the price as a decimal, the currency as a code, and whether it can be bought", () => {
    const data = productJsonLd(rice, { siteUrl: "https://shop.example" })
    expect(data).toMatchObject({
      "@context": "https://schema.org", "@type": "Product", name: "Basmati rice", sku: "RC-5", description: "Long grain rice.",
      image: ["https://shop.example/rice.png"],
      offers: { "@type": "Offer", price: "32.90", priceCurrency: "PGK", availability: "https://schema.org/InStock", url: "https://shop.example/product/basmati" },
    })
  })

  it("says the offer is out of stock when nothing can be bought", () => {
    const sold = detail({ ...rice, soldOut: true, variants: [{ id: "v1", title: "one", priceMinor: 3290, wasMinor: null, soldOut: true, maxQuantity: 0 }] })
    expect(productJsonLd(sold, {})).toMatchObject({ offers: { availability: "https://schema.org/OutOfStock" } })
  })

  it("with a choice of options gives the range of prices of the ones that can be bought, and how many there are", () => {
    const many = detail({
      ...rice, hasChoice: true,
      variants: [
        { id: "a", title: "1 kg", priceMinor: 650, wasMinor: null, soldOut: false, maxQuantity: 9 },
        { id: "b", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 9 },
        { id: "c", title: "10 kg", priceMinor: 100, wasMinor: null, soldOut: true, maxQuantity: 0 },
      ],
    })
    expect(productJsonLd(many, {}).offers).toEqual({ "@type": "AggregateOffer", lowPrice: "6.50", highPrice: "29.00", priceCurrency: "PGK", offerCount: 3, availability: "https://schema.org/InStock" })
  })

  it("adds the rating only when there are reviews, and leaves out what it does not have (no site address, no picture, no code)", () => {
    const bare = detail({ ...rice, images: [], sku: null, description: null })
    const none = productJsonLd(bare, {})
    expect(none).not.toHaveProperty("aggregateRating")
    expect(none).not.toHaveProperty("image")
    expect(none).not.toHaveProperty("sku")
    expect(none).not.toHaveProperty("description")
    expect((none.offers as { url?: string }).url).toBeUndefined()
    const rated = productJsonLd(rice, { rating: { average: 4.3, count: 12 } })
    expect(rated).toMatchObject({ aggregateRating: { "@type": "AggregateRating", ratingValue: "4.3", reviewCount: 12 } })
    expect(productJsonLd(rice, { rating: { average: 0, count: 0 } })).not.toHaveProperty("aggregateRating")
  })
})

describe("breadcrumbJsonLd", () => {
  it("lists home, the category and the product in order, from 1", () => {
    const data = breadcrumbJsonLd(rice, { siteUrl: "https://shop.example" })
    expect(data.itemListElement.map((i) => [i.position, i.name])).toEqual([[1, "Home"], [2, "Rice & grains"], [3, "Basmati rice"]])
    expect(data.itemListElement[1]!.item).toBe("https://shop.example/category/rice")
  })
})

describe("JsonLd", () => {
  it("is a script of type application/ld+json, and a closing tag in the data cannot break out of it", () => {
    const { container } = render(<JsonLd data={{ name: "</script><b>x</b>" }} />)
    const script = container.querySelector("script[type='application/ld+json']")!
    expect(script.innerHTML).not.toContain("</script")
    expect(JSON.parse(script.textContent!)).toEqual({ name: "</script><b>x</b>" })
  })
})
