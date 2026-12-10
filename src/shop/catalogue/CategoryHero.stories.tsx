import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { glyphFor } from "@/shop/home/glyphs"
import { sampleImage } from "@/shop/testing/fixtures"
import { CategoryArt } from "./CategoryArt"
import { CategoryHero } from "./CategoryHero"

const DEPARTMENTS = ["Rice, Noodles & Tinned Food", "Cooking & Baking", "Breakfast, Tea & Coffee", "Drinks", "Biscuits & Snacks", "Lollies & Chocolate", "Frozen, Meat & Dairy", "Bakery & Fresh Food", "Health, Beauty & Baby", "Cleaning, Laundry & Tissue", "Kitchen & Home", "Clothing, School & Toys"]

const link = (name: string) => ({ id: `pcat_${name}`, name, handle: name.toLowerCase().replace(/[^a-z0-9]+/g, "-") })
const drinkKids = ["Soft Drinks", "Water", "Juice & Cordial", "Energy, Iced Tea & Iced Coffee"].map(link)
const drinks = { name: "Drinks", handle: "drinks", imageUrl: null, children: drinkKids, parent: null }
const water = { name: "Water", handle: "water", imageUrl: null, children: [], parent: { name: "Drinks", handle: "drinks", children: drinkKids } }
const riceKids = ["Rice", "Noodles & Pasta", "Tinned Fish", "Tinned Meat", "Baked Beans, Spaghetti & Soups"].map(link)
const phone = {
  globals: { viewport: { value: "phone", isRotated: false } },
  parameters: { viewport: { options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" as const } } } },
}

const meta = preview.meta({
  title: "Catalogue/CategoryHero",
  component: CategoryHero,
  tags: ["ai-generated"],
  args: { category: drinks, count: 24 },
})

/** A department: Home > Drinks, the count, its drawing, and "All" (the page itself) before its sub-categories. */
export const Department = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1, name: "Drinks" })).toHaveAttribute("id", "content")
    await expect(canvas.getByText("24 products")).toBeVisible()
    await expect(canvas.getByRole("link", { name: "All" })).toHaveAttribute("aria-current", "page")
  },
})
/** A sub-category: the department in the way back, its siblings as chips with this one marked, the department's tint. */
export const SubCategory = meta.story({
  args: { category: water, count: 1 },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole("link", { name: "Drinks" })).toHaveAttribute("href", "/category/drinks")
    await expect(canvas.getByRole("navigation", { name: "Sub-categories" }).querySelector('[aria-current="page"]')).toHaveTextContent("Water")
    await expect(canvas.getByText("1 product")).toBeVisible()
    await expect(canvasElement.querySelector(".cat-hero")).toHaveAttribute("data-tone", "bottle")
  },
})
/** The owner has set a picture for the category: it replaces the drawing, cropped round. */
export const WithPicture = meta.story({
  args: { category: { ...drinks, imageUrl: sampleImage("Drinks", "#9CC8F0", 320) } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector(".cat-hero-art img")).toHaveAttribute("alt", "")
  },
})
/** A long department name and a long sub-category row (sideways on a phone, wrapping on a wide screen). */
export const LongNames = meta.story({
  args: { category: { name: "Rice, Noodles & Tinned Food", handle: "rice-noodles-tinned-food", imageUrl: null, children: riceKids, parent: null }, count: 6 },
})
/** A department with no sub-categories yet and no count known: no chip row, no count. */
export const NoSubcategories = meta.story({
  args: { category: { ...drinks, children: [] }, count: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("navigation", { name: "Sub-categories" })).toBeNull()
    await expect(canvas.queryByText(/products?$/)).toBeNull()
  },
})
/** A department no drawing fits: its first letter on the plain shop tint. */
export const UnknownDepartment = meta.story({
  args: { category: { ...drinks, name: "Zebra Goods", handle: "zebra-goods" } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector(".cat-hero")).toHaveAttribute("data-tone", "plain")
    await expect(canvasElement.querySelector(".cat-art-letter")).toHaveTextContent("Z")
  },
})
/** Every department's tint and drawing side by side (the panel and picture only: one page has one h1). */
export const AllDepartments = meta.story({
  render: () => (
    <ul role="list" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(16rem, 1fr))", gap: "0.75rem", listStyle: "none", padding: 0 }}>
      {DEPARTMENTS.map((name) => (
        <li key={name} className="cat-hero" data-tone={glyphFor(name) ?? "plain"}>
          <p className="cat-hero-text" style={{ margin: 0, fontWeight: 700 }}>
            {name}
          </p>
          <CategoryArt department={name} />
        </li>
      ))}
    </ul>
  ),
})
/** On a phone: compact, the picture small beside the title, the chips one sideways row. */
export const OnPhone = meta.story({ ...phone, args: { category: water, count: 1 } })
