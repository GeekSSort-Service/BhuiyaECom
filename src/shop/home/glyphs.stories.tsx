import preview from "../../../.storybook/preview"
import { CategoryGlyph } from "./glyphs"

// The shop's 12 departments first (each has its own drawing), then the other words a category name may use; a name that matches
// none gets its first letter.
const names = [
  "Rice, Noodles & Tinned Food", "Cooking & Baking", "Breakfast, Tea & Coffee", "Drinks", "Biscuits & Snacks", "Lollies & Chocolate",
  "Frozen, Meat & Dairy", "Bakery & Fresh Food", "Health, Beauty & Baby", "Cleaning, Laundry & Tissue", "Kitchen & Home", "Clothing, School & Toys",
  "Baby care", "Fruit", "Vegetables", "Fish & Meat", "Eggs", "Dairy & Milk",
]

const meta = preview.meta({
  title: "Home/CategoryGlyph",
  component: CategoryGlyph,
  args: { name: "Fruit" },
  decorators: [
    (Story) => (
      <div className="size-12 text-[#7A5200]">
        <Story />
      </div>
    ),
  ],
})

export const Fruit = meta.story()
/** No drawing fits: the first letter, uppercase. */
export const FirstLetter = meta.story({ args: { name: "zebra goods" } })
/** Every drawing, with the name that picks it. */
export const AllDrawings = meta.story({
  render: () => (
    <ul className="grid grid-cols-3 gap-4 text-[#7A5200]" role="list">
      {names.map((name) => (
        <li key={name} className="flex items-center gap-2">
          <span className="size-8">
            <CategoryGlyph name={name} />
          </span>
          <span className="text-sm text-[#1D1D1F]">{name}</span>
        </li>
      ))}
    </ul>
  ),
})
