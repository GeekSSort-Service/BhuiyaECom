import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { AREA_COOKIE, parseArea } from "@/shop/bag/area"
import { placeOrderAction } from "@/shop/checkout/actions"
import { CheckoutClient } from "@/shop/checkout/CheckoutClient"
import { checkoutService } from "@/shop/checkout/service"
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"
import { legalPagesForFooter } from "@/shop/pages/legal"

export const metadata: Metadata = { title: t("checkout.title"), robots: { index: false, follow: false } }

// Per shopper and always fresh: the bag, its prices and the delivery options come from the server at request time. The area the
// bag panel remembered starts the address; the published terms and privacy pages are linked beside the button.
export default async function CheckoutPage() {
  await connection()
  const [loaded, jar, legal] = await Promise.all([checkoutService().then((service) => service.load()), cookies(), legalPagesForFooter().catch(() => [])])
  if (!loaded) redirect("/cart")
  return (
    <>
      <PageTitle>{t("checkout.title")}</PageTitle>
      <CheckoutClient summary={loaded.summary} options={loaded.options} place={placeOrderAction} area={parseArea(jar.get(AREA_COOKIE)?.value)} legal={legal} />
    </>
  )
}
