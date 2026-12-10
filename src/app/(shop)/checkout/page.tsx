import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { placeOrderAction } from "@/shop/checkout/actions"
import { CheckoutClient } from "@/shop/checkout/CheckoutClient"
import { checkoutService } from "@/shop/checkout/service"
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"

export const metadata: Metadata = { title: t("checkout.title"), robots: { index: false, follow: false } }

// Per shopper and always fresh: the bag, its prices and the delivery options come from the server at request time.
export default async function CheckoutPage() {
  await connection()
  const loaded = await (await checkoutService()).load()
  if (!loaded) redirect("/cart")
  return (
    <>
      <PageTitle>{t("checkout.title")}</PageTitle>
      <CheckoutClient summary={loaded.summary} options={loaded.options} place={placeOrderAction} />
    </>
  )
}
