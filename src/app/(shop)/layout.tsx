import type { Metadata } from "next"
import type { ReactNode } from "react"
import { addToBagAction, removeLineAction, setQuantityAction } from "@/shop/bag/actions"
import { BagRoot } from "@/shop/bag/BagRoot"
import { pageBag } from "@/shop/bag/page-bag"
import { t } from "@/shop/i18n/t"
import { SiteFooter } from "@/shop/layout/SiteFooter"
import { SiteHeader } from "@/shop/layout/SiteHeader"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: t("shop.name"), template: `%s · ${t("shop.name")}` },
  description: "Online store",
}

const bagActions = { add: addToBagAction, setQuantity: setQuantityAction, remove: removeLineAction }

// The header reads the category menu at request time (it is the owner's data, never baked into the build); the pages do the same.
// The shopper's bag is read here once for every page (pageBag never throws: a bag that cannot be read shows empty) and kept live
// in the browser by BagRoot; its changes go through the Server Actions.
export default async function ShopLayout({ children }: { children: ReactNode }) {
  const bag = await pageBag()
  return (
    <html lang="en">
      <body>
        <BagRoot initial={bag} actions={bagActions}>
          <SiteHeader />
          <main className="site-main">{children}</main>
          <SiteFooter />
        </BagRoot>
      </body>
    </html>
  )
}
