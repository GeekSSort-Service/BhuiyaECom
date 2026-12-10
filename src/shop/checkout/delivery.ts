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

/**
 * The server's totals with the picked option's price in place of whatever delivery the cart holds now (none, or the other zone
 * after a province change). Option prices are the server's own for this cart (GET /store/shipping-options); delivery is not taxed.
 */
export function withDelivery(totals: SummaryTotals, option: DeliveryOption | undefined): SummaryTotals {
  if (!option || option.priceMinor === null || option.priceMinor === totals.deliveryMinor) return totals
  return { ...totals, deliveryMinor: option.priceMinor, totalMinor: totals.totalMinor - (totals.deliveryMinor ?? 0) + option.priceMinor }
}
