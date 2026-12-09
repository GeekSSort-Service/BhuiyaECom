// Accessibility (WCAG 2.1 A and AA) with axe-core on the pages that exist. Add each new page here as it is built.
import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

const pages = [
  { name: "storefront home", path: "/", ready: "h1" },
  { name: "admin sign-in", path: "/admin", ready: "form" },
]

for (const { name, path, ready } of pages) {
  test(`${name} has no WCAG A/AA violations`, async ({ page }) => {
    await page.goto(path)
    await page.locator(ready).first().waitFor()
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()
    const found = result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} place(s), e.g. ${v.nodes[0]?.target}`)
    expect(found).toEqual([])
  })
}
