import type { Metadata } from "next"
import { cookies } from "next/headers"
import type { ReactNode } from "react"
import { AREA_COOKIE, parseArea } from "@/shop/bag/area"
import { addBundleAction, addToBagAction, applyPromoAction, removeLineAction, removePromoAction, setQuantityAction } from "@/shop/bag/actions"
import { BagRoot } from "@/shop/bag/BagRoot"
import { pageBag } from "@/shop/bag/page-bag"
import { loadCheckoutAction, placeOrderAction } from "@/shop/checkout/actions"
import { t } from "@/shop/i18n/t"
import { deliveryFeesForPage } from "@/shop/info/delivery"
import { legalPagesForFooter } from "@/shop/pages/legal"
import { footerData } from "@/shop/layout/footer/data"
import { DeliveryLocation } from "@/shop/location/DeliveryLocation"
import { SkipLink } from "@/shop/layout/SkipLink"
import { SiteFooter } from "@/shop/layout/SiteFooter"
import { TopBar } from "@/shop/shell/TopBar"
import { SiteHeader } from "@/shop/layout/SiteHeader"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: t("shop.name"), template: `%s · ${t("shop.name")}` },
  description: "Online store",
}

const bagActions = { add: addToBagAction, addBundle: addBundleAction, setQuantity: setQuantityAction, remove: removeLineAction, applyPromo: applyPromoAction, removePromo: removePromoAction }

// The header reads the category menu at request time (it is the owner's data, never baked into the build); the pages do the same.
// The shopper's bag is read here once for every page (pageBag never throws: a bag that cannot be read shows empty) and kept live
// in the browser by BagRoot; its changes go through the Server Actions. The bag panel's delivery area (a cookie) and the owner's
// delivery charges (cached a minute, null when they cannot be read) are read here too, so the panel's first paint is right.
// The checkout popup gets the checkout's own Server Actions (it reads the checkout only when the shopper opens it).
export default async function ShopLayout({ children }: { children: ReactNode }) {
  // the footer's data (legal pages, top categories, the owner's contact) is cached for a minute; a failed read shows that part
  // empty and never breaks the page
  const [bag, legalPages, footer, fees, jar] = await Promise.all([
    pageBag(),
    legalPagesForFooter().catch(() => []),
    footerData().catch(() => ({ categories: [], profile: { contact: null, socials: [], tagline: "" } })),
    deliveryFeesForPage(),
    cookies(),
  ])
  return (
    <html lang="en">
      <body>
        <BagRoot
          initial={bag}
          actions={bagActions}
          area={parseArea(jar.get(AREA_COOKIE)?.value)}
          fees={fees}
          checkout={{ load: loadCheckoutAction, place: placeOrderAction, legal: legalPages }}
        >
          {/* the first thing the keyboard reaches, before the top bar and the header */}
          <SkipLink />
          <TopBar delivery={<DeliveryLocation />} />
          <SiteHeader />
          <main className="site-main">{children}</main>
          <SiteFooter
            legalPages={legalPages}
            categories={footer.categories}
            contact={footer.profile.contact}
            socials={footer.profile.socials}
            tagline={footer.profile.tagline}
          />
        </BagRoot>
      </body>
    </html>
  )
}
