// Sample data for the shop shell (menus, drawer, tabs, brand rail) in tests and the gallery: a three-level category tree with eight
// top categories, made-up brands and products. Sample names only: no real business's brand or product (RULES 3.12).
import type { CardData } from "@/shop/catalogue/card"
import type { MenuCategory } from "@/shop/shell/types"
import { card, sampleImage } from "./fixtures"

const slug = (name: string) => name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

/** A category; children are given as names, or as [name, grandchildren] pairs. */
function node(name: string, children: (string | [string, string[]])[] = []): MenuCategory {
  return {
    id: `pcat_${slug(name)}`,
    name,
    handle: slug(name),
    children: children.map((c) => (typeof c === "string" ? node(c) : node(c[0], c[1]))),
  }
}

export const shellTree: MenuCategory[] = [
  node("Fruit & Vegetables", [["Fresh fruit", ["Bananas", "Citrus", "Pawpaw & pineapple"]], ["Fresh vegetables", ["Greens", "Kaukau & roots", "Tomatoes & onions"]], "Herbs & spices", "Cut & ready"]),
  node("Meat & Fish", [["Fresh fish", ["Reef fish", "Tuna"]], "Chicken", ["Tinned fish & meat", ["Tinned fish", "Corned beef"]]]),
  node("Dairy & Eggs", [["Milk", ["Long-life milk", "Powdered milk"]], "Eggs", "Cheese & butter", "Yoghurt"]),
  node("Bakery", ["Bread", "Biscuits & crackers", "Cakes & buns"]),
  node("Rice & Pantry", [["Rice", ["White rice", "Brown rice"]], ["Flour & sugar", ["Flour", "Sugar"]], "Noodles", "Oil & spreads", "Sauces"]),
  node("Drinks", [["Tea & coffee", ["Tea", "Coffee"]], "Soft drinks", "Water", "Juice"]),
  node("Baby care", ["Nappies", "Baby food", "Baby wipes"]),
  node("Household & cleaning", [["Laundry", ["Powder", "Liquid"]], "Dishwashing", "Paper & tissue"]),
]

/** The shop's own 12 departments and their sub-categories (scripts/seed-categories.mjs), for the menus at their real length. */
export const departmentTree: MenuCategory[] = [
  node("Rice, Noodles & Tinned Food", ["Rice", "Noodles & Pasta", "Tinned Fish", "Tinned Meat", "Baked Beans, Spaghetti & Soups"]),
  node("Cooking & Baking", ["Cooking Oil", "Sauces, Pickles & Dressings", "Spices, Herbs & Stock Cubes", "Flour & Baking", "Sugar & Salt", "Dhal, Dried Beans, Nuts & Seeds"]),
  node("Breakfast, Tea & Coffee", ["Cereal", "Jam, Spreads & Honey", "Milk & Milo", "Coffee", "Tea"]),
  node("Drinks", ["Soft Drinks", "Water", "Juice & Cordial", "Energy, Iced Tea & Iced Coffee"]),
  node("Biscuits & Snacks", ["Sweet Biscuits & Cookies", "Cream Biscuits", "Crackers & Savoury Biscuits", "Wafers", "Packet Cakes & Indian Sweets", "Chips & Savoury Snacks", "Peanuts, Peas & Snack Mixes"]),
  node("Lollies & Chocolate", ["Lollies & Chewy Sweets", "Lollipops", "Bubble Gum & Chewing Gum", "Chocolate", "Gummies, Jelly & Dried Fruit Snacks"]),
  node("Frozen, Meat & Dairy", ["Chicken", "Sausages & Saveloys", "Lamb, Seafood & Other Meat", "Frozen Chips & Vegetables", "Eggs, Butter & Cheese", "Ice Cream & Ice Blocks"]),
  node("Bakery & Fresh Food", ["Bread & Rolls", "Scones, Buns & Cakes", "Fruit & Vegetables", "Hot Food (Kai Bar)"]),
  node("Health, Beauty & Baby", ["Nappies, Wipes & Baby Care", "Baby Food & Formula", "Soap, Body Wash & Hand Wash", "Hair Care", "Toothpaste & Toothbrushes", "Deodorant, Perfume & Body Spray", "Pads & Liners", "Skin, Shaving & First Aid"]),
  node("Cleaning, Laundry & Tissue", ["Laundry Powder & Soap", "Bleach & Fabric Softener", "Dishwashing", "Floor, Toilet & Surface Cleaners", "Scourers, Sponges & Brooms", "Toilet Paper & Tissues", "Insect Killer & Air Freshener"]),
  node("Kitchen & Home", ["Cups, Glasses & Bottles", "Plates, Bowls & Cutlery", "Pots, Pans & Kitchen Tools", "Containers, Buckets & Baskets", "Foil, Wrap, Bags & Disposables", "Appliances & Electronics", "Torches, Batteries, Candles & Lighters", "Hardware, Gas & Animal Feed"]),
  node("Clothing, School & Toys", ["Clothing", "Footwear", "Bags, Towels & Bedding", "School & Office Supplies", "Toys & Games", "Party & Gift Supplies"]),
]

export type SampleBrand ={ name: string; imageUrl: string | null; href: string }

/** A drawn sample logo, 8:5: a coloured mark and the name. For the gallery and tests only, never a real brand. */
function sampleLogo(name: string, color: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" fill="#fff"/>` +
    `<circle cx="160" cy="62" r="40" fill="${color}"/><text x="160" y="160" font-family="sans-serif" font-size="46" font-weight="800" ` +
    `text-anchor="middle" fill="#1D1D1F">${name}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export const shellBrands: SampleBrand[] = [
  ["Sample Mills", "#E8D2A6"],
  ["Sample Dairy", "#9CC8F0"],
  ["Sample Farms", "#6CC04A"],
  ["Sample Tea Co", "#C99A5B"],
  ["Sample Bakery", "#FFD97A"],
  ["Sample Clean", "#9CC8F0"],
  ["Sample Baby", "#F9C6DA"],
  ["Sample Spice", "#F4B63B"],
].map(([name, color]) => ({ name, imageUrl: sampleLogo(name.replace("Sample ", ""), color), href: `/search?q=${encodeURIComponent(name)}` }))

/** Brands with no logo yet: they show their name. */
export const shellBrandsNoLogo: SampleBrand[] = shellBrands.slice(0, 6).map((b) => ({ ...b, imageUrl: null }))

const goods: [string, string][] = [
  ["Rice", "#E8D2A6"], ["Banana", "#FFD23F"], ["Milk", "#9CC8F0"], ["Bread", "#C99A5B"], ["Tea", "#2E7D4F"], ["Eggs", "#F8E3A6"],
  ["Oil", "#FFD97A"], ["Flour", "#EDE8DA"], ["Tuna", "#9CC8F0"], ["Noodles", "#FFD97A"], ["Soap", "#F9C6DA"], ["Coffee", "#86325E"],
]

/** Pictured sample products; `offset` picks a different slice so the tabs differ. */
export function shellProducts(count: number, offset = 0, over: Partial<CardData> = {}): CardData[] {
  return Array.from({ length: count }, (_, i) => {
    const [label, color] = goods[(i + offset) % goods.length] as [string, string]
    const n = i + offset + 1
    return card(n, { id: `prod_s${n}`, handle: `${label.toLowerCase()}-sample-${n}`, title: `${label} sample`, imageUrl: sampleImage(label, color), priceMinor: 450 + n * 125, ...over })
  })
}
