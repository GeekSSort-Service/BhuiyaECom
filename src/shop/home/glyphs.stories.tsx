import preview from "../../../.storybook/preview"
import { CategoryGlyph } from "./glyphs"

// One category name per drawing, matched by the words the shop's categories use; a name that matches none gets its first letter.
const names = ["Baby care", "Fruit", "Vegetables", "Fish & Meat", "Eggs", "Dairy & Milk", "Bakery", "Rice & Oil", "Drinks", "Cleaning", "Beauty & Health", "Snacks"]

const meta = preview.meta({
  title: "Home/CategoryGlyph",
  component: CategoryGlyph,
  args: { name: "Fruit" },
  decorators: [
    (Story) => (
      <div className="size-12 text-[#923B06]">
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
    <ul className="grid grid-cols-3 gap-4 text-[#923B06]" role="list">
      {names.map((name) => (
        <li key={name} className="flex items-center gap-2">
          <span className="size-8">
            <CategoryGlyph name={name} />
          </span>
          <span className="text-sm text-[#241811]">{name}</span>
        </li>
      ))}
    </ul>
  ),
})
