// A shopper buys: add to the bag, open /cart, check out as a guest with cash on delivery, land on the thank-you page, and the shop
// sees the order. Desktop (1568 px) and phone (390 px). The product is made through the admin API and the order cancelled after.
// Each test has its own browser context, so its own bag. Money is checked as digits only (nothing here depends on the currency).
import AxeBuilder from "@axe-core/playwright"
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test"
import { cancelOrder, createProduct, removeProduct, staffHeaders, uniqueName } from "../api/helpers"

let api: APIRequestContext
let staff: Record<string, string>
let productId = ""
const rice = { title: uniqueName("checkout rice"), pricePaisa: 2_500 }

test.beforeAll(async () => {
  const headers = staffHeaders()
  test.skip(!headers, "no staff login configured: the product for these tests cannot be made")
  staff = headers as Record<string, string>
  api = await playwrightRequest.newContext({ baseURL: process.env.API_URL ?? "http://127.0.0.1:9100" })
  productId = (await createProduct(api, staff, { title: rice.title, pricePaisa: rice.pricePaisa, stock: 20 })).id
})

test.afterAll(async () => {
  if (!api) return
  const found = await (await api.get(`/admin/orders?q=${encodeURIComponent("Checkout Tester")}&limit=50`, { headers: staff })).json()
  for (const order of found.orders ?? []) await cancelOrder(api, staff, order.id)
  await removeProduct(api, staff, productId)
  await api.dispose()
})

test.describe("buying", () => {
  test("from the grid to the thank-you page, as a guest paying cash on delivery", async ({ page }) => {
    await page.goto("/")
    await page.getByRole("article").filter({ has: page.getByRole("heading", { name: rice.title }) }).first().getByRole("button", { name: `Add to bag: ${rice.title}` }).click()
    await expect(page.getByRole("banner").getByRole("link", { name: /^your bag/i })).toHaveAccessibleName(/1 item/)

    await page.goto("/cart")
    await expect(page.getByRole("heading", { level: 1, name: "Your bag (1)" })).toBeVisible()
    await page.getByRole("link", { name: "Checkout" }).last().click()
    await expect(page).toHaveURL(/\/checkout$/)
    await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible()

    // placing with nothing filled in says what is missing and sends nothing
    await page.getByRole("button", { name: /Place order/ }).click()
    // (the framework's route announcer is a second alert on the page: pick ours by its words)
    await expect(page.getByRole("alert").filter({ hasText: /Check \d+ details/ })).toBeVisible()
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations).toEqual([])

    await page.getByRole("textbox", { name: "Full name" }).fill("Checkout Tester")
    await page.getByRole("textbox", { name: "Mobile number" }).fill("7000 1234")
    await page.getByRole("textbox", { name: "House, lot or street, or village" }).fill("Lot 5, Section 12")
    await page.getByRole("textbox", { name: "Town or district" }).fill("Port Moresby")
    await page.getByRole("combobox", { name: "Province" }).selectOption("National Capital District")
    await expect(page.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()
    await page.getByRole("button", { name: /Place order/ }).click()

    await expect(page).toHaveURL(/\/order\/order_[0-9a-f]{32}$/)
    await expect(page.getByRole("heading", { level: 1, name: "Thank you, Checkout" })).toBeVisible()
    await expect(page.getByText(rice.title)).toBeVisible()
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations).toEqual([])

    // the bag is empty now, and the shop has the order
    await expect(page.getByRole("banner").getByRole("link", { name: /^your bag/i })).not.toHaveAccessibleName(/1 item/)
    const found = await (await api.get("/admin/orders?limit=20", { headers: staff })).json()
    expect(found.orders.map((o: { first_name: string }) => o.first_name)).toContain("Checkout Tester")
  })

  test("sends a shopper with an empty bag from the checkout back to the bag", async ({ page }) => {
    await page.goto("/checkout")
    await expect(page).toHaveURL(/\/cart$/)
    await expect(page.getByRole("link", { name: "Start shopping" })).toBeVisible()
  })

  test("another browser is told nothing about an order it did not place", async ({ page }) => {
    await page.goto("/order/order_" + "0".repeat(32))
    await expect(page.getByRole("heading", { level: 1, name: "Your order" })).toBeVisible()
    await expect(page.getByRole("link", { name: "Track this order" })).toBeVisible()
  })
})
