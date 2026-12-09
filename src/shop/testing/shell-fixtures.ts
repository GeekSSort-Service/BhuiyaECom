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

export type SampleBrand = { name: string; imageUrl: string | null; href: string }

/** A drawn sample logo, 8:5: a coloured mark and the name. For the gallery and tests only, never a real brand. */
function sampleLogo(name: string, color: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" fill="#fff"/>` +
    `<circle cx="160" cy="62" r="40" fill="${color}"/><text x="160" y="160" font-family="sans-serif" font-size="46" font-weight="800" ` +
    `text-anchor="middle" fill="#241811">${name}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export const shellBrands: SampleBrand[] = [
  ["Sample Mills", "#E8D2A6"],
  ["Sample Dairy", "#9CC8F0"],
  ["Sample Farms", "#6CC04A"],
  ["Sample Tea Co", "#C99A5B"],
  ["Sample Bakery", "#FFBE3D"],
  ["Sample Clean", "#9CC8F0"],
  ["Sample Baby", "#F9C6DA"],
  ["Sample Spice", "#F7791F"],
].map(([name, color]) => ({ name, imageUrl: sampleLogo(name.replace("Sample ", ""), color), href: `/search?q=${encodeURIComponent(name)}` }))

/** Brands with no logo yet: they show their name. */
export const shellBrandsNoLogo: SampleBrand[] = shellBrands.slice(0, 6).map((b) => ({ ...b, imageUrl: null }))

const goods: [string, string][] = [
  ["Rice", "#E8D2A6"], ["Banana", "#FFD23F"], ["Milk", "#9CC8F0"], ["Bread", "#C99A5B"], ["Tea", "#2E7D32"], ["Eggs", "#FFE0C6"],
  ["Oil", "#FFBE3D"], ["Flour", "#F1DFCD"], ["Tuna", "#9CC8F0"], ["Noodles", "#FFBE3D"], ["Soap", "#F9C6DA"], ["Coffee", "#86325E"],
]

/** Pictured sample products; `offset` picks a different slice so the tabs differ. */
export function shellProducts(count: number, offset = 0, over: Partial<CardData> = {}): CardData[] {
  return Array.from({ length: count }, (_, i) => {
    const [label, color] = goods[(i + offset) % goods.length] as [string, string]
    const n = i + offset + 1
    return card(n, { id: `prod_s${n}`, handle: `${label.toLowerCase()}-sample-${n}`, title: `${label} sample`, imageUrl: sampleImage(label, color), priceMinor: 450 + n * 125, ...over })
  })
}
