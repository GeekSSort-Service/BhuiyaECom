// The storefront home as a shopper sees it, desktop (1568 px) and phone (390 px). The products are made through the admin API
// and removed afterwards; the prices are checked as digits only, so nothing here depends on a country or currency.
import AxeBuilder from "@axe-core/playwright"
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test"
import { createProduct, removeProduct, staffHeaders, uniqueName } from "../api/helpers"

let api: APIRequestContext
let staff: Record<string, string>
const made: string[] = []
const bought = { title: uniqueName("rice"), pricePaisa: 12_550 }
const gone = { title: uniqueName("sold out"), pricePaisa: 3_000 }

test.beforeAll(async () => {
  const headers = staffHeaders()
  test.skip(!headers, "no staff login configured: the products for these tests cannot be made")
  staff = headers as Record<string, string>
  api = await playwrightRequest.newContext({ baseURL: process.env.API_URL ?? "http://127.0.0.1:9100" })
  made.push((await createProduct(api, staff, { title: bought.title, pricePaisa: bought.pricePaisa, stock: 9 })).id)
  made.push((await createProduct(api, staff, { title: gone.title, pricePaisa: gone.pricePaisa, stock: 0 })).id)
})

test.afterAll(async () => {
  if (!api) return
  for (const id of made) await removeProduct(api, staff, id)
  await api.dispose()
})

const card = (page: import("@playwright/test").Page, title: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name: title }) })

test.describe("the home page", () => {
  test("lists a product with its price, and its title links to the product page", async ({ page }) => {
    await page.goto("/")
    const rice = card(page, bought.title)
    await expect(rice).toBeVisible()
    await expect(rice).toContainText("125.50")
    await expect(rice.getByRole("link", { name: bought.title })).toHaveAttribute("href", /^\/product\/apitest-rice/)
    await expect(rice).not.toContainText(/sold out/i)
  })

  test("says 'Sold out' on a product with no stock", async ({ page }) => {
    await page.goto("/")
    await expect(card(page, gone.title)).toContainText("Sold out")
  })

  test("has one h1, a search, and the landmarks", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1)
    await expect(page.getByRole("search")).toBeVisible()
    await expect(page.getByRole("banner")).toBeVisible()
    await expect(page.getByRole("main")).toBeVisible()
    await expect(page.getByRole("contentinfo")).toBeVisible()
  })

  test("never scrolls sideways", async ({ page }) => {
    await page.goto("/")
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test("fits more cards in a row on a wide screen than on a phone, never fewer than two", async ({ page }, testInfo) => {
    await page.goto("/")
    await expect(card(page, bought.title)).toBeVisible()
    const tops = await page.locator(".product-grid > li").evaluateAll((items) => items.map((li) => Math.round(li.getBoundingClientRect().top)))
    const firstRow = tops.filter((top) => top === tops[0]).length
    expect(firstRow).toBeGreaterThanOrEqual(2)
    if (testInfo.project.name === "desktop") expect(firstRow).toBeGreaterThanOrEqual(4)
  })

  test("the cards are not squeezed: each is at least 140 px wide", async ({ page }) => {
    await page.goto("/")
    const widths = await page.locator(".product-grid > li").evaluateAll((items) => items.map((li) => li.getBoundingClientRect().width))
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(140)
  })

  test("the links in the header are at least 44 px tall (a thumb can hit them)", async ({ page }) => {
    await page.goto("/")
    for (const link of await page.locator("header a:visible").all()) {
      if (await link.evaluate((a) => a.classList.contains("skip-link"))) continue
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    }
  })

  test("the keyboard reaches a skip link first; using it moves focus to the page title", async ({ page }) => {
    await page.goto("/")
    await page.keyboard.press("Tab")
    const skip = page.getByRole("link", { name: "Skip to content" })
    await expect(skip).toBeFocused()
    await expect(skip).toBeInViewport()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
  })

  test("the keyboard focus is visible on a card", async ({ page }) => {
    await page.goto("/")
    const link = card(page, bought.title).getByRole("link")
    await link.focus()
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Tab")
    await expect(link).toBeFocused()
    const outline = await card(page, bought.title).evaluate((el) => getComputedStyle(el).outlineStyle)
    expect(outline).not.toBe("none")
  })

  test("has no WCAG A/AA violations with products on it", async ({ page }) => {
    await page.goto("/")
    await expect(card(page, bought.title)).toBeVisible()
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
    expect(result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes[0]?.target}`)).toEqual([])
  })
})

test.describe("the offer row under the search", () => {
  test("holds the offer pages, not the departments, is visible on every screen and marks the page the shopper is on", async ({ page }) => {
    await page.goto("/")
    const offers = page.getByRole("navigation", { name: "Offers" })
    await expect(offers.getByRole("link", { name: "Deals" })).toBeVisible()
    await offers.getByRole("link", { name: "New arrivals" }).click()
    await expect(page).toHaveURL(/\/new$/)
    await expect(page.getByRole("heading", { level: 1, name: "New arrivals" })).toBeVisible()
    await expect(page.getByRole("navigation", { name: "Offers" }).getByRole("link", { name: "New arrivals" })).toHaveAttribute("aria-current", "page")
    await expect(card(page, bought.title)).toBeVisible() // made just now, so among the newest
  })
})
