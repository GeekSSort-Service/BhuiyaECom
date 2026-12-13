"use client"
// What the header bag, the phone bar and the wide-screen tab share: they are links to the bag page (they work before the script
// loads and open in a new tab with ctrl/cmd/middle click); a plain click opens the drawer instead. They step aside on the bag and
// checkout pages, which have their own way on.
import { usePathname } from "next/navigation"
import type { MouseEvent } from "react"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { useBag } from "./BagProvider"
import { useBagUi } from "./BagUi"

export const BAG_PAGE = "/cart"
const OWN_WAY_ON = /^\/(cart|checkout)(\/|$)/

export function useBagOpener() {
  const { bag } = useBag()
  const { openDrawer } = useBagUi()
  const path = usePathname() ?? ""
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    openDrawer()
  }
  return {
    count: bag.count,
    countText: bag.count === 1 ? t("bag.one") : t("bag.many", { n: bag.count }),
    totalText: formatMoney(bag.totalMinor, bag.currencyCode),
    onBagPage: OWN_WAY_ON.test(path),
    onClick,
  }
}
