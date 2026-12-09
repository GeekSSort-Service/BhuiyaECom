// The bag components for the gallery (src/shop/bag): every state, with sample bags and pretend actions (bag-demo.tsx). The
// buy-box parts (src/shop/catalogue) are in buy.tsx. Sample data only; dev only.
import type { ReactNode } from "react"
import { AddToBag } from "@/shop/bag/AddToBag"
import { AddToBagButton } from "@/shop/bag/AddToBagButton"
import { BagBar } from "@/shop/bag/BagBar"
import { BagButton } from "@/shop/bag/BagButton"
import { BagDrawer } from "@/shop/bag/BagDrawer"
import { BagFloat } from "@/shop/bag/BagFloat"
import { Totals } from "@/shop/bag/TotalsSummary"
import { bagLine, bagOf } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import { DemoBag, DrawerDemo, LineStates, PromoDemo } from "./bag-demo"
import type { GallerySection } from "./sections"

const pic = (label: string, color: string) => sampleImage(label, color, 160)
export const sampleLines = [
  bagLine(1, { title: "Basmati rice sample", variantTitle: "5 kg", imageUrl: pic("Rice", "#E8D2A6"), unitMinor: 2450, wasUnitMinor: 2900, quantity: 2, lineMinor: 4900, maxQuantity: 40 }),
  bagLine(2, { title: "Sweet bananas sample", variantTitle: "1 bunch", imageUrl: pic("Banana", "#FFD23F"), unitMinor: 650, quantity: 3, lineMinor: 1950, maxQuantity: 4 }),
  bagLine(3, { title: "Fresh milk sample with a long name that wraps onto two lines", variantTitle: "1 litre", unitMinor: 480, quantity: 1, lineMinor: 480 }),
]
const full = bagOf(sampleLines)

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-2 rounded-lg border border-line bg-card p-3">
      <p className="text-sm font-semibold text-muted">{label}</p>
      {children}
    </div>
  )
}
const grid = "grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,13rem),1fr))]"

export const bagSections: GallerySection[] = [
  {
    id: "add-to-bag",
    title: "Add to bag",
    note: "Each state, then a live one (pretend bag): add, then the stepper; the minus at 1 takes it out.",
    render: () => (
      <div className={grid}>
        <Labelled label="Ready"><AddToBag state="add" title="Rice" /></Labelled>
        <Labelled label="Adding"><AddToBag state="adding" title="Rice" /></Labelled>
        <Labelled label="In the bag"><AddToBag state="in-bag" title="Rice" quantity={2} max={40} /></Labelled>
        <Labelled label="At the limit"><AddToBag state="in-bag" title="Bananas" quantity={4} max={4} /></Labelled>
        <Labelled label="Saving"><AddToBag state="in-bag" title="Tea" quantity={3} saving /></Labelled>
        <Labelled label="Sold out"><AddToBag state="sold-out" title="Bread" /></Labelled>
        <Labelled label="Several options"><AddToBag state="choose" title="Milk" href="#add-to-bag" /></Labelled>
        <Labelled label="Refused"><AddToBag state="add" title="Eggs" error="Sorry, an item in your bag is out of stock." /></Labelled>
        <Labelled label="Live (pretend bag)">
          <DemoBag>
            <AddToBagButton variantId="variant_9" title="Live sample" />
          </DemoBag>
        </Labelled>
      </div>
    ),
  },
  {
    id: "bag-button",
    title: "Header bag",
    note: "On the tangerine bar: empty, then with items (the total shows from 48rem). Opens the drawer; a link to the bag page without script.",
    render: () => (
      <div className="flex flex-wrap items-center gap-4 rounded-lg bg-brand p-4">
        <DemoBag><BagButton /></DemoBag>
        <DemoBag bag={full}><BagButton /><BagDrawer /></DemoBag>
      </div>
    ),
  },
  {
    id: "bag-bar",
    title: "Bag bar (phone)",
    note: "Under 48rem only, once the bag holds something; floats over the bottom edge above the safe area. Shown here in a box.",
    render: () => (
      <div className="relative h-28 overflow-hidden rounded-lg border border-dashed border-line-strong bg-surface [transform:translateZ(0)]">
        <p className="p-3 text-sm text-muted md:hidden">The page bottom</p>
        <p className="hidden p-3 text-sm text-muted md:block">Hidden on this width (48rem and up): look at 390 px.</p>
        <DemoBag bag={full}><BagBar /></DemoBag>
      </div>
    ),
  },
  {
    id: "bag-float",
    title: "Bag tab (wide screen)",
    note: "From 64rem only, at the right edge, once the bag holds something. Shown here in a box.",
    render: () => (
      <div className="relative h-40 overflow-hidden rounded-lg border border-dashed border-line-strong bg-surface [transform:translateZ(0)]">
        <p className="p-3 text-sm text-muted lg:hidden">Hidden under 64rem: look at 1568 px.</p>
        <DemoBag bag={full}><BagFloat /></DemoBag>
      </div>
    ),
  },
  {
    id: "bag-drawer",
    title: "Bag drawer",
    note: "With lines (changes take 0.7 s, so the busy line shows), empty, and with the shop down (every change is refused on its line).",
    render: () => (
      <div className="flex flex-wrap gap-3">
        <DemoBag bag={full}><DrawerDemo label="Open: with lines" /></DemoBag>
        <DemoBag><DrawerDemo label="Open: empty" /></DemoBag>
        <DemoBag bag={full} down><DrawerDemo label="Open: shop down" /></DemoBag>
      </div>
    ),
  },
  {
    id: "bag-line",
    title: "Bag line",
    note: "On sale with a picture; few left; no picture and a long name; saving; refused; now sold out.",
    render: () => (
      <LineStates lines={sampleLines} />
    ),
  },
  {
    id: "totals",
    title: "Totals",
    note: "Delivery not known yet; a promo code and savings; delivery known; free delivery.",
    render: () => (
      <div className={grid}>
        <Labelled label="Bag"><Totals totals={{ itemsMinor: 7330, discountMinor: 0, deliveryMinor: null, totalMinor: 7330, currencyCode: "pgk", count: 6 }} /></Labelled>
        <Labelled label="Promo and savings"><Totals totals={{ itemsMinor: 7330, discountMinor: 733, deliveryMinor: null, totalMinor: 6597, savedMinor: 900, promoCode: "SAVE10", currencyCode: "pgk", count: 6 }} /></Labelled>
        <Labelled label="Delivery known"><Totals totals={{ itemsMinor: 7330, discountMinor: 0, deliveryMinor: 1500, totalMinor: 8830, currencyCode: "pgk", count: 6 }} /></Labelled>
        <Labelled label="Free delivery"><Totals totals={{ itemsMinor: 7330, discountMinor: 0, deliveryMinor: 0, totalMinor: 7330, currencyCode: "pgk", count: 6 }} /></Labelled>
      </div>
    ),
  },
  {
    id: "promo-code",
    title: "Promo code",
    note: "Try SAVE10 (works) or anything else (refused); Apply with nothing typed asks for a code. Then the applied state.",
    render: () => (
      <div className={grid}>
        <Labelled label="Ready"><PromoDemo /></Labelled>
        <Labelled label="Applied"><PromoDemo start="SAVE10" /></Labelled>
      </div>
    ),
  },
]
