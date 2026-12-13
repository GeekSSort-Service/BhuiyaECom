"use client"
// The product page's buy box: the price and stock of the chosen option, the options (VariantPicker, only when there is a
// choice) and Add to bag for that option. It starts on the first option that can be bought; choosing another changes the
// price, the stock words and what is added. The price row keeps the product page's look (.product-price in product-page.css).
import { useState } from "react"
import { AddToBagButton } from "@/shop/bag/AddToBagButton"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { StockNotice } from "@/shop/ui/StockNotice"
import type { ProductDetail } from "./detail"
import { Price } from "./Price"
import { BUY_BOX_ID } from "./StickyBuyBar"
import { VariantPicker } from "./VariantPicker"

/** At or below this many left, the stock words say how many ("Only 3 left"). */
const FEW_LEFT = 5

export function BuyBox({ product }: { product: ProductDetail }) {
  const first = product.variants.find((v) => !v.soldOut) ?? product.variants[0]
  const [chosenId, setChosenId] = useState(first?.id ?? "")
  const chosen = product.variants.find((v) => v.id === chosenId) ?? first
  if (!chosen) return null
  const soldOut = chosen.soldOut || product.soldOut
  return (
    <div id={BUY_BOX_ID} className="grid w-full gap-4">
      <div className="product-price">
        <Price minor={chosen.priceMinor} currencyCode={product.currencyCode} wasMinor={chosen.wasMinor} />
        {soldOut ? (
          <StockNotice state="out" />
        ) : chosen.maxQuantity <= FEW_LEFT ? (
          <StockNotice state="low" left={chosen.maxQuantity} />
        ) : (
          <StockNotice state="in" />
        )}
      </div>
      {chosen.wasMinor !== null && !soldOut ? (
        <p className="product-save">
          {t("product.save", { amount: formatMoney(chosen.wasMinor - chosen.priceMinor, product.currencyCode), percent: Math.round(((chosen.wasMinor - chosen.priceMinor) / chosen.wasMinor) * 100) })}
        </p>
      ) : null}
      <VariantPicker variants={product.variants} value={chosen.id} onChange={setChosenId} currencyCode={product.currencyCode} />
      <AddToBagButton
        key={chosen.id}
        variantId={chosen.id}
        title={product.title}
        max={chosen.maxQuantity}
        soldOut={soldOut}
        size="lg"
        className="w-full"
      />
    </div>
  )
}
