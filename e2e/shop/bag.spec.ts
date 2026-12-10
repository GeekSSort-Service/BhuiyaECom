// The bag as a shopper uses it, desktop (1568 px) and phone (390 px): add from the grid, see the count, open the drawer, change
// the quantity, remove, the empty bag, and a reload that keeps the bag (the bx_bag cookie). The product is made through the
// admin API and removed afterwards; prices are checked as digits only, so nothing here depends on a country or currency.
// Each test has its own browser context, so its own cookie and its own bag.
import AxeBuilder from "@axe-core/playwright"
import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from "@playwright/test"
import { createProduct, removeProduct, staffHeaders, uniqueName } from "../api/helpers"

let api: APIRequestContext
let staff: Record<string, string>
const made: string[] = []
const tea = { title: uniqueName("bag tea"), pricePaisa: 4_250 }

test.beforeAll(async () => {
  const headers = staffHeaders()
  test.skip(!headers, "no staff login configured: the product for these tests cannot be made")
  staff = headers as Record<string, string>
  api = await playwrightRequest.newContext({ baseURL: process.env.API_URL ?? "http://127.0.0.1:9100" })
  made.push((await createProduct(api, staff, { title: tea.title, pricePaisa: tea.pricePaisa, stock: 9 })).id)
})

test.afterAll(async () => {
  if (!api) return
  for (const id of made) await removeProduct(api, staff, id)
  await api.dispose()
})

// first(): the same product can also sit in a rail above the grid; both cards show the same bag line
const card = (page: Page) => page.getByRole("article").filter({ has: page.getByRole("heading", { name: tea.title }) }).first()
const headerBag = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^your bag/i })
const drawer = (page: Page) => page.getByRole("dialog", { name: /^your bag/i })

async function addFromGrid(page: Page) {
  await page.goto("/")
  await card(page).getByRole("button", { name: `Add to bag: ${tea.title}` }).click()
  await expect(card(page).getByRole("textbox", { name: `Quantity of ${tea.title}` })).toHaveValue("1")
  await expect(headerBag(page)).toHaveAccessibleName(/1 item, .*42\.50/)
}

test.describe("the bag", () => {
  test("adds a product from the grid: the card becomes a stepper and the header counts 1", async ({ page }) => {
    await addFromGrid(page)
    await expect(page.getByRole("status").filter({ hasText: `Added ${tea.title} to your bag` })).toHaveCount(1)
  })

  test("opens the drawer from the header, changes the quantity, removes the line and shows the empty bag", async ({ page }) => {
    await addFromGrid(page)
    await headerBag(page).click()
    const bag = drawer(page)
    await expect(bag).toBeVisible()
    await expect(bag).toHaveAccessibleName("Your bag (1)")
    await expect(bag.getByRole("link", { name: tea.title })).toBeVisible()
    // one button that names the next step: the delivery area first (docs/checkout-flow.md)
    await expect(bag.getByRole("button", { name: "Choose delivery area" })).toBeVisible()

    await bag.getByRole("button", { name: `One more ${tea.title}` }).click()
    await expect(bag.getByRole("textbox", { name: `Quantity of ${tea.title}` })).toHaveValue("2")
    await expect(bag).toHaveAccessibleName("Your bag (2)")
    await expect(bag).toContainText("85.00")

    await bag.getByRole("button", { name: `Remove ${tea.title} from your bag` }).first().click()
    await expect(bag.getByText("Your bag is empty")).toBeVisible()
    await expect(bag).toHaveAccessibleName("Your bag (0)")
    await page.keyboard.press("Escape")
    await expect(bag).toBeHidden()
    await expect(headerBag(page)).toHaveAccessibleName("Your bag")
  })

  test("Checkout in the drawer opens the checkout popup in its place, over the same page (one dialog at a time)", async ({ page }) => {
    await addFromGrid(page)
    await headerBag(page).click()
    const bag = drawer(page)
    await bag.getByRole("radio", { name: /Port Moresby/ }).check()
    const opener = bag.getByRole("link", { name: /^Checkout · / })
    await expect(opener).toHaveAttribute("href", "/checkout")
    await opener.click()
    await expect(page.getByRole("dialog", { name: "Checkout" })).toBeVisible()
    await expect(bag).toBeHidden()
    await expect(page).toHaveURL(/\/$/)
    await page.getByRole("dialog", { name: "Checkout" }).getByRole("button", { name: "Close" }).click()
    await expect(page.getByRole("dialog", { name: "Checkout" })).toBeHidden()
  })

  test("keeps the bag after a reload (the cookie remembers the cart)", async ({ page }) => {
    await addFromGrid(page)
    await page.reload()
    await expect(headerBag(page)).toHaveAccessibleName(/1 item/)
    await expect(card(page).getByRole("textbox", { name: `Quantity of ${tea.title}` })).toHaveValue("1")
  })

  test("on a phone the bottom bar shows the bag and opens the drawer; on a wide screen the side tab does", async ({ page }, testInfo) => {
    await addFromGrid(page)
    const opener = testInfo.project.name === "phone" ? page.locator("[data-bag-bar]") : page.locator(".bag-float")
    await expect(opener).toBeVisible()
    await expect(opener).toHaveAccessibleName(/view bag.*1 item.*42\.50/i)
    await opener.click()
    await expect(drawer(page)).toBeVisible()
  })

  test("has no WCAG A/AA violations with the drawer open", async ({ page }) => {
    await addFromGrid(page)
    await headerBag(page).click()
    await expect(drawer(page)).toBeVisible()
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
    expect(result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes[0]?.target}`)).toEqual([])
  })
})
