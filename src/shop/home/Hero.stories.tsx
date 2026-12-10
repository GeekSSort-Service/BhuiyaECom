import preview from "../../../.storybook/preview"
import { banner, sampleImage } from "@/shop/testing/fixtures"
import { departmentTree } from "@/shop/testing/shell-fixtures"
import { expect } from "storybook/test"
import { Hero } from "./Hero"

const tiles = ["Fruit", "Vegetables", "Fish & Meat", "Eggs", "Dairy & Milk", "Bakery"].map((name, i) => ({ id: `t${i}`, name, handle: name.toLowerCase(), imageUrl: null }))
const dairy = banner({ id: "banner_2", title: "Dairy week", image: sampleImage("Dairy week", "#9CC8F0", 800) })

// A 390 px phone, as the gallery's phone check.
const phone = {
  globals: { viewport: { value: "phone", isRotated: false } },
  parameters: { viewport: { options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" as const } } } },
}

const meta = preview.meta({
  title: "Home/Hero",
  component: Hero,
  parameters: { layout: "fullscreen" },
  args: { banners: [] },
})

/** Shown when the owner has no slides yet: the shop's own brand panel, so the first screen is never empty. */
export const BrandPanel = meta.story({ args: { banners: [], categories: tiles } })
export const BrandPanelAsPageTitle = meta.story({ args: { banners: [], titleAs: "h1" } })
/** Banners without a picture (menu words) are left out, so this is the brand panel too. */
export const PictureLessBannersLeftOut = meta.story({ args: { banners: [banner({ image: "" })] } })
export const SingleSlide = meta.story({ args: { banners: [banner()] } })
export const SlideWithoutLink = meta.story({ args: { banners: [banner({ link: null })] } })
export const SlideWithButtonWords = meta.story({ args: { banners: [banner({ button_label: "See the sale" })] } })
/** Two slides: buttons, dots, no autoplay. The controls move the marker at once and wrap round. */
export const Slides = meta.story({
  args: { banners: [banner(), dairy] },
  play: async ({ canvas, userEvent }) => {
    const dot = (n: number) => canvas.getByRole("button", { name: `Go to slide ${n}` })
    await expect(dot(1)).toHaveAttribute("aria-current", "true")
    await userEvent.click(canvas.getByRole("button", { name: "Next slide" }))
    await expect(dot(2)).toHaveAttribute("aria-current", "true")
    await userEvent.click(dot(1))
    await expect(dot(1)).toHaveAttribute("aria-current", "true")
    // previous from the first slide goes round to the last
    await userEvent.click(canvas.getByRole("button", { name: "Previous slide" }))
    await expect(dot(2)).toHaveAttribute("aria-current", "true")
  },
})
export const SlidesWithAisles = meta.story({ args: { banners: [banner(), dairy], categories: tiles } })
/** The shop's 12 departments beside the slides on a wide screen, each with its fly-out of sub-categories. */
export const SlidesWithDepartments = meta.story({
  args: { banners: [banner(), dairy], categories: departmentTree.map((d) => ({ ...d, imageUrl: null })) },
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("button", { name: /: sub-categories$/ })).toHaveLength(12)
  },
})
export const PhonePictures = meta.story({
  args: { banners: [banner({ image_mobile: sampleImage("Fruit week (phone)", "#FFD97A", 800) }), dairy] },
  ...phone,
})
export const BrandPanelOnPhone = meta.story({ args: { banners: [] }, ...phone })
