// A shopper buys (docs/checkout-flow.md): add to the bag, open the bag panel, choose the delivery area, check out as a guest with
// cash on delivery in the checkout popup over the page (the area has already picked the province), land on the thank-you page,
// and the shop sees the order. /checkout still works as a page (direct links, no JavaScript). Desktop (1568 px) and phone
// (390 px). The product is made through the admin API and the orders cancelled after.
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
  test("from the grid through the bag panel to the thank-you page, as a guest paying cash on delivery", async ({ page }) => {
    await page.goto("/")
    await page.getByRole("article").filter({ has: page.getByRole("heading", { name: rice.title }) }).first().getByRole("button", { name: `Add to bag: ${rice.title}` }).click()
    const headerBag = page.getByRole("banner").getByRole("link", { name: /^your bag/i })
    await expect(headerBag).toHaveAccessibleName(/1 item/)
    // adding never opens the panel; the shopper opens it
    await expect(page.getByRole("dialog", { name: /^your bag/i })).toBeHidden()

    await headerBag.click()
    const panel = page.getByRole("dialog", { name: "Your bag (1)" })
    await expect(panel).toBeVisible()
    await expect(panel.getByText("Choose your area")).toBeVisible()
    await panel.getByRole("button", { name: "Choose delivery area" }).click()
    await expect(panel.getByRole("radio", { name: /Port Moresby/ })).toBeFocused()
    await panel.getByRole("radio", { name: /Port Moresby/ }).check()
    await expect(panel.getByText("Delivery to Port Moresby")).toBeVisible()
    await panel.getByRole("link", { name: /^Checkout · / }).click()
    // the popup takes the panel's place, over the same page
    const checkout = page.getByRole("dialog", { name: "Checkout" })
    await expect(checkout).toBeVisible()
    await expect(panel).toBeHidden()
    await expect(page).not.toHaveURL(/\/checkout$/)
    // the area chosen in the panel starts the address and the delivery zone
    await expect(checkout.getByRole("combobox", { name: "Province" })).toHaveValue("National Capital District")
    await expect(checkout.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()

    // placing with nothing filled in says what is missing and sends nothing
    await checkout.getByRole("button", { name: /Place order/ }).click()
    await expect(checkout.getByRole("alert").filter({ hasText: /Check \d+ details/ })).toBeVisible()
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations).toEqual([])

    await checkout.getByRole("textbox", { name: "Full name" }).fill("Checkout Tester")
    await checkout.getByRole("textbox", { name: "Mobile number" }).fill("7000 1234")
    await checkout.getByRole("textbox", { name: "House, lot or street, or village" }).fill("Lot 5, Section 12")
    await checkout.getByRole("textbox", { name: "Town or district" }).fill("Port Moresby")
    // nothing is remembered on this browser unless the shopper ticks the box
    await expect(checkout.getByRole("checkbox", { name: "Remember my details on this device" })).not.toBeChecked()
    await checkout.getByRole("button", { name: /Place order/ }).click()

    await expect(page).toHaveURL(/\/order\/order_[0-9a-f]{32}$/)
    await expect(checkout).toBeHidden()
    expect(await page.evaluate(() => localStorage.getItem("bx_checkout_details"))).toBeNull()
    await expect(page.getByRole("heading", { level: 1, name: "Thank you, Checkout" })).toBeVisible()
    // in the page itself (the popup moves on without a reload, so the bag's live region may still hold "Added ... to your bag")
    await expect(page.getByRole("main").getByText(rice.title)).toBeVisible()
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations).toEqual([])

    // the bag is empty now, and the shop has the order
    await expect(page.getByRole("banner").getByRole("link", { name: /^your bag/i })).not.toHaveAccessibleName(/1 item/)
    const found = await (await api.get("/admin/orders?limit=20", { headers: staff })).json()
    expect(found.orders.map((o: { first_name: string }) => o.first_name)).toContain("Checkout Tester")
  })

  test("the popup keeps what was typed when it is closed and opened again; a click on the backdrop does not close it", async ({ page }) => {
    await page.goto("/")
    await page.getByRole("article").filter({ has: page.getByRole("heading", { name: rice.title }) }).first().getByRole("button", { name: `Add to bag: ${rice.title}` }).click()
    await expect(page.getByRole("banner").getByRole("link", { name: /^your bag/i })).toHaveAccessibleName(/1 item/)
    await page.goto("/cart")
    await page.getByRole("radio", { name: /Port Moresby/ }).check()
    const opener = page.getByRole("link", { name: /^Checkout · / })
    await expect(opener).toHaveAttribute("href", "/checkout")
    await opener.click()
    const checkout = page.getByRole("dialog", { name: "Checkout" })
    await checkout.getByRole("textbox", { name: "Full name" }).fill("Checkout Tester")
    await page.mouse.click(3, 3)
    await expect(checkout).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(checkout).toBeHidden()
    await expect(page).toHaveURL(/\/cart$/)
    await opener.click()
    await expect(checkout.getByRole("textbox", { name: "Full name" })).toHaveValue("Checkout Tester")
  })

  test("/checkout still works as a page: a direct link, the same form, the order placed", async ({ page }) => {
    await page.goto("/")
    await page.getByRole("article").filter({ has: page.getByRole("heading", { name: rice.title }) }).first().getByRole("button", { name: `Add to bag: ${rice.title}` }).click()
    await expect(page.getByRole("banner").getByRole("link", { name: /^your bag/i })).toHaveAccessibleName(/1 item/)
    await page.goto("/checkout")
    await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible()
    await page.getByRole("textbox", { name: "Full name" }).fill("Checkout Tester")
    await page.getByRole("textbox", { name: "Mobile number" }).fill("7000 1234")
    await page.getByRole("textbox", { name: "House, lot or street, or village" }).fill("Lot 5, Section 12")
    await page.getByRole("textbox", { name: "Town or district" }).fill("Port Moresby")
    await page.getByRole("combobox", { name: "Province" }).selectOption("National Capital District")
    await page.getByRole("button", { name: /Place order/ }).click()
    await expect(page).toHaveURL(/\/order\/order_[0-9a-f]{32}$/)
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
