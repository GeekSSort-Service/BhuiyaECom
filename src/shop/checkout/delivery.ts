// Delivery prices in words, and the summary once an option is picked. The server prices the order again when it is placed
// (RULES 3.2); this only lets the summary show the sum the shopper is about to agree to.
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import type { DeliveryOption, SummaryTotals } from "./types"

/** "Free" in words (never K0.00), the price, or that the shop says the price when it calls. */
export function deliveryPriceText(priceMinor: number | null, currencyCode: string): string {
  if (priceMinor === null) return t("checkout.delivery.later")
  return priceMinor === 0 ? t("checkout.delivery.free") : formatMoney(priceMinor, currencyCode)
}

/** The server's totals with the picked option's price added, only while the server has not priced delivery itself. */
export function withDelivery(totals: SummaryTotals, option: DeliveryOption | undefined): SummaryTotals {
  if (totals.deliveryMinor !== null || !option || option.priceMinor === null) return totals
  return { ...totals, deliveryMinor: option.priceMinor, totalMinor: totals.totalMinor + option.priceMinor }
}
