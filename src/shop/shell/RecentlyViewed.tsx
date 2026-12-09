"use client"
// "Recently viewed": the products this browser opened (recent.ts), as a product rail, newest first. Client only (the list
// lives in this browser), so the server renders nothing and it appears after hydration; with nothing to show it stays
// empty, so the page never has a hole. RecordView is the island a product page mounts to add its product.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"
import type { CardData } from "@/shop/catalogue/card"
import { ProductCard } from "@/shop/catalogue/ProductCard"
import { RailControls } from "@/shop/home/ScrollControls"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { RECENT_EVENT, RECENT_KEY, clearRecent, parseRecent, readRaw, recordRecent, toRecent, type RecentItem } from "./recent"

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === RECENT_KEY || event.key === null) onChange()
  }
  window.addEventListener(RECENT_EVENT, onChange)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener(RECENT_EVENT, onChange)
    window.removeEventListener("storage", onStorage)
  }
}

/** The stored list, kept in step with other islands and other tabs. Empty on the server. */
export function useRecent(): RecentItem[] {
  const raw = useSyncExternalStore(subscribe, () => readRaw(), () => "")
  return useMemo(() => parseRecent(raw), [raw])
}

/** Adds the product to the list when the page shows it. */
export function useRecordView(product: RecentItem) {
  const { handle, title, imageUrl, priceMinor, wasMinor, currencyCode, fromPrice } = product
  useEffect(() => {
    recordRecent({ handle, title, imageUrl, priceMinor, wasMinor, currencyCode, fromPrice })
  }, [handle, title, imageUrl, priceMinor, wasMinor, currencyCode, fromPrice])
}

/** The island for a product page: records the product, shows nothing. */
export function RecordView({ product }: { product: RecentItem }) {
  useRecordView(toRecent(product))
  return null
}

// no variant is stored (stock and options may have changed since): the card sends the shopper to the product page to choose
const toCard = (item: RecentItem): CardData => ({ ...item, id: `recent-${item.handle}`, soldOut: false, variantId: null, hasChoice: true })

type RailProps = { items: RecentItem[]; onClear?: () => void; id?: string }

/** The rail itself, from a given list (the gallery and tests use it directly). Nothing when the list is empty. */
export function RecentRail({ items, onClear, id = "recent" }: RailProps) {
  if (items.length === 0) return null
  const titleId = `rail-${id}-title`
  const trackId = `rail-${id}-track`
  return (
    <section className="home-section rail" data-variant="plain">
      <div className="rail-panel">
        <div className="section-head">
          <h2 id={titleId} className="section-title">
            {t("shell.recent.title")}
          </h2>
          {onClear ? (
            <Button variant="quiet" size="sm" onClick={onClear} aria-label={t("shell.recent.clearName")}>
              {t("shell.recent.clear")}
            </Button>
          ) : null}
        </div>
        <div className="rail-body">
          <RailControls trackId={trackId} />
          <ul id={trackId} className="rail-track" role="list" aria-labelledby={titleId}>
            {items.map((item) => (
              <li key={item.handle}>
                <ProductCard product={toCard(item)} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

/** The connected rail: this browser's list, without the product the shopper is reading (`exclude`, its handle). */
export function RecentlyViewed({ exclude }: { exclude?: string }) {
  const all = useRecent()
  const items = exclude ? all.filter((i) => i.handle !== exclude) : all
  const clear = useCallback(() => clearRecent(), [])
  return <RecentRail items={items} onClear={clear} />
}
