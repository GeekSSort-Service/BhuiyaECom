import type { Metadata } from "next"
import { BagPageView } from "@/shop/bag/BagPageView"
import { t } from "@/shop/i18n/t"

// The bag is the shopper's own: nothing for a search engine to list.
export const metadata: Metadata = { title: t("bag.name"), robots: { index: false, follow: false } }

export default function CartPage() {
  return <BagPageView />
}
