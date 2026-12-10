import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { shellBrands, shellBrandsNoLogo } from "@/shop/testing/shell-fixtures"
import { BrandRail } from "./BrandRail"

const meta = preview.meta({
  title: "Shell/BrandRail",
  component: BrandRail,
  args: { id: "story-brands", brands: shellBrands },
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "desktop", isRotated: false } },
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-(--page-max) px-(--gutter) py-6">
        <Story />
      </div>
    ),
  ],
})

/** Logo tiles; the alt text is the brand name, which is also the link's name. */
export const WithLogos = meta.story({
  args: { seeAllHref: "#brands" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Shop by brand" })).toBeVisible()
    await expect(canvas.getByRole("link", { name: "Sample Mills" })).toHaveAttribute("href", "/search?q=Sample%20Mills")
    await expect(canvas.getByRole("link", { name: "See all Shop by brand" })).toHaveAttribute("href", "#brands")
  },
})

/** Brands with no logo yet show their name in words on a tinted tile. */
export const WithoutLogos = meta.story({
  args: { id: "story-names", title: "Brands without a logo", brands: shellBrandsNoLogo },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Brands without a logo" })).toBeVisible()
    await expect(canvas.getByRole("link", { name: "Sample Mills" })).toBeVisible()
    await expect(canvas.queryByRole("img")).toBeNull()
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
