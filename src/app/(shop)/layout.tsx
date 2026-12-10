import type { Metadata } from "next"
import type { ReactNode } from "react"
import { addBundleAction, addToBagAction, applyPromoAction, removeLineAction, removePromoAction, setQuantityAction } from "@/shop/bag/actions"
import { BagRoot } from "@/shop/bag/BagRoot"
import { pageBag } from "@/shop/bag/page-bag"
import { t } from "@/shop/i18n/t"
import { legalPagesForFooter } from "@/shop/pages/legal"
import { SkipLink } from "@/shop/layout/SkipLink"
import { SiteFooter } from "@/shop/layout/SiteFooter"
import { TopBar } from "@/shop/shell/TopBar"
import { SiteHeader } from "@/shop/layout/SiteHeader"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: t("shop.name"), template: `%s · ${t("shop.name")}` },
  description: "Online store",
}

// Every Bhuiya store is in Port Moresby today (the group profile, 2026); the owner confirms the delivery areas (docs/brand-brief.md).
const DELIVERY_AREA = "Port Moresby"

const bagActions = { add: addToBagAction, addBundle: addBundleAction, setQuantity: setQuantityAction, remove: removeLineAction, applyPromo: applyPromoAction, removePromo: removePromoAction }

// The header reads the category menu at request time (it is the owner's data, never baked into the build); the pages do the same.
// The shopper's bag is read here once for every page (pageBag never throws: a bag that cannot be read shows empty) and kept live
// in the browser by BagRoot; its changes go through the Server Actions.
export default async function ShopLayout({ children }: { children: ReactNode }) {
  // the footer links the owner's legal pages that are published; a failed read shows none and never breaks the page
  const [bag, legalPages] = await Promise.all([pageBag(), legalPagesForFooter().catch(() => [])])
  return (
    <html lang="en">
      <body>
        <BagRoot initial={bag} actions={bagActions}>
          {/* the first thing the keyboard reaches, before the top bar and the header */}
          <SkipLink />
          <TopBar deliveryArea={DELIVERY_AREA} />
          <SiteHeader />
          <main className="site-main">{children}</main>
          <SiteFooter legalPages={legalPages} />
        </BagRoot>
      </body>
    </html>
  )
}
