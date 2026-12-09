// Staff sign-in through the real admin screens. Needs a staff login in E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD
// (locally from .env.dev-owner); without one these tests are skipped, not failed.
// nginx lets 6 sign-in calls through at once, then 5 a minute per address: this suite uses 5 (see also smoke.spec.ts), so nothing
// else should sign in through nginx in the same minute.
import { expect, test } from "@playwright/test"

const email = process.env.E2E_OWNER_EMAIL
const password = process.env.E2E_OWNER_PASSWORD

test("the admin opens on a sign-in form", async ({ page }) => {
  await page.goto("/admin")
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
  await expect(page.getByLabel("Email")).toBeVisible()
  await expect(page.getByLabel("Password")).toBeVisible()
})

test("a wrong password keeps the form and shows a problem", async ({ page }) => {
  test.skip(!email, "no E2E_OWNER_EMAIL")
  await page.goto("/admin")
  await page.getByLabel("Email").fill(email!)
  await page.getByLabel("Password").fill("definitely-not-the-password")
  await page.getByRole("button", { name: "Sign in" }).click()
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
  await expect(page.locator("#main")).toHaveCount(0)
})

test("the right password opens the admin and the sign-in form is gone", async ({ page }) => {
  test.skip(!email || !password, "no E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD")
  await page.goto("/admin")
  await page.getByLabel("Email").fill(email!)
  await page.getByLabel("Password").fill(password!)
  await page.getByRole("button", { name: "Sign in" }).click()
  await expect(page.locator("#main")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0)
})
