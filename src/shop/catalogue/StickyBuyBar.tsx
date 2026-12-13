"use client"
// The phone's Add to bag that stays with the shopper: once the buy box has scrolled up out of the window, a bar at the bottom
// keeps the name, the price and the button in reach (the long page below it is the details and the reviews). It is only for
// phones (the buy box sticks beside the pictures from 48rem), and it floats above the bag pill when the bag has something in it.
// With a choice of options it says "From <lowest price>" and sends the shopper up to the buy box: which option is chosen lives
// there, and the bar must not guess it. Not drawn while the buy box is in view, nor before it has been reached.
import { useEffect, useState } from "react"
import { AddToBagButton } from "@/shop/bag/AddToBagButton"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import type { ProductDetail } from "./detail"

/** The id the buy box wears, which the bar watches and links to. */
export const BUY_BOX_ID = "product-buy"

export function StickyBuyBar({ product }: { product: ProductDetail }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const box = document.getElementById(BUY_BOX_ID)
    if (!box || typeof IntersectionObserver === "undefined") return
    // shown only when the box is out of view ABOVE the window (scrolled past), not below it (not reached yet)
    const watcher = new IntersectionObserver(([entry]) => setShown(!entry.isIntersecting && entry.boundingClientRect.top < 0))
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [])
  if (!shown) return null

  const buyable = product.variants.filter((v) => !v.soldOut)
  const lowest = Math.min(...(buyable.length > 0 ? buyable : product.variants).map((v) => v.priceMinor))
  const single = !product.hasChoice ? product.variants[0] : undefined
  const price = formatMoney(single?.priceMinor ?? lowest, product.currencyCode)
  return (
    <section aria-label={t("product.buy", { name: product.title })} className="sticky-buy">
      <div className="sticky-buy-words">
        <p className="sticky-buy-title">{product.title}</p>
        <p className="sticky-buy-price">{product.hasChoice ? t("product.fromPrice", { price }) : price}</p>
      </div>
      <AddToBagButton
        variantId={single && !single.soldOut ? single.id : null}
        title={product.title}
        max={single?.maxQuantity}
        soldOut={product.soldOut || (single?.soldOut ?? buyable.length === 0)}
        chooseHref={`#${BUY_BOX_ID}`}
        className="sticky-buy-button"
      />
    </section>
  )
}
