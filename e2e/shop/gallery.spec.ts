// The component gallery (dev only): every component in every state, with no real data. One accessibility check here covers all
// of them, at both widths.
import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

test.describe("the component gallery", () => {
  test("shows the components, and nothing scrolls sideways", async ({ page }) => {
    await page.goto("/design/components")
    await expect(page.getByRole("heading", { level: 1, name: "Component gallery" })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: "Product card" })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test("has no WCAG A/AA violations in any state", async ({ page }) => {
    await page.goto("/design/components")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()
    expect(result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes[0]?.target}`)).toEqual([])
  })
})
