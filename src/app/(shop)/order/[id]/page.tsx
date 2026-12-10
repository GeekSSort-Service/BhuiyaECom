import type { Metadata } from "next"
import { connection } from "next/server"
import { checkoutService } from "@/shop/checkout/service"
import { t } from "@/shop/i18n/t"
import { OrderConfirmation, OrderUnavailable } from "@/shop/order/OrderConfirmation"
import { PageTitle } from "@/shop/layout/PageTitle"
import { SHOP_TIME_ZONE } from "@/shop/order/time"

export const metadata: Metadata = { title: t("order.title"), robots: { index: false, follow: false } }

// The thank-you page is for the browser that placed the order (it holds the access cookie). Any other visitor, and an order that does
// not exist, get the same answer: the page never says whether an order number is real.
export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const order = await (await checkoutService()).order((await params).id)
  if (order) return <OrderConfirmation order={order} timeZone={SHOP_TIME_ZONE} />
  return (
    <>
      <PageTitle>{t("order.title")}</PageTitle>
      <OrderUnavailable />
    </>
  )
}
