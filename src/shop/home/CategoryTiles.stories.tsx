import preview from "../../../.storybook/preview"
import { sampleImage } from "@/shop/testing/fixtures"
import { CategoryTiles } from "./CategoryTiles"

const tiles = ["Fruit", "Vegetables", "Fish & Meat", "Eggs", "Dairy & Milk", "Bakery"].map((name, i) => ({ id: `t${i}`, name, handle: name.toLowerCase(), imageUrl: null }))

const meta = preview.meta({
  title: "Home/CategoryTiles",
  component: CategoryTiles,
  parameters: { layout: "fullscreen" },
  args: { categories: tiles },
})

/** Drawn tiles for categories with no picture. */
export const Drawn = meta.story()
export const WithPictures = meta.story({ args: { categories: tiles.map((c, i) => ({ ...c, imageUrl: sampleImage(c.name, ["#FFD97A", "#9CC8F0", "#E8D2A6"][i % 3], 240) })) } })
/** A name no drawing fits gets its first letter. */
export const NoMatchingDrawing = meta.story({ args: { categories: [{ id: "x", name: "Zebra goods", handle: "zebra", imageUrl: null }, ...tiles.slice(0, 3)] } })
export const CustomTitle = meta.story({ args: { title: "Shop by aisle" } })
/** A sideways row on a phone. */
export const OnPhone = meta.story({
  globals: { viewport: { value: "phone", isRotated: false } },
  parameters: { viewport: { options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" } } } },
})
/** No categories: renders nothing at all. */
export const Empty = meta.story({ args: { categories: [] } })
