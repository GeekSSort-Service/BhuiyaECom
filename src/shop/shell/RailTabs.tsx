// A product rail with tabs ("Best sellers / New / Offers"): the same section, cards, scroll row and back/more buttons as
// ProductRail (its CSS classes and RailControls), with a tab per list. Server component: every tab's cards are server HTML,
// handed to the small TabSet island as panels. Tabs with no products are left out; with none at all it renders nothing.
import type { CardData } from "@/shop/catalogue/card"
import { ProductCard } from "@/shop/catalogue/ProductCard"
import { RailControls } from "@/shop/home/ScrollControls"
import { TabSet } from "./TabSet"

export type RailTab = { id: string; label: string; products: CardData[]; /** Where "See all" goes while this tab is chosen. */ seeAllHref?: string | null }

type Props = {
  /** Unique on the page, url-safe: makes the element ids. */
  id: string
  title: string
  tabs: RailTab[]
}

export function RailTabs({ id, title, tabs }: Props) {
  const shown = tabs.filter((tab) => tab.products.length > 0)
  if (shown.length === 0) return null
  const panels = shown.map((tab) => {
    const trackId = `rail-${id}-${tab.id}-track`
    return (
      <div className="rail-body" key={tab.id}>
        <RailControls trackId={trackId} />
        <ul id={trackId} className="rail-track" role="list" aria-label={tab.label}>
          {tab.products.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      </div>
    )
  })
  return (
    <section className="home-section rail" data-variant="plain">
      <div className="rail-panel">
        <TabSet title={title} tabs={shown.map(({ id: tabId, label, seeAllHref }) => ({ id: tabId, label, seeAllHref }))} panels={panels} />
      </div>
    </section>
  )
}
