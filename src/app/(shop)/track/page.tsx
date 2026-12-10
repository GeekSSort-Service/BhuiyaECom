import type { Metadata } from "next"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"
import { trackOrderAction } from "@/shop/order/track-actions"
import { SHOP_TIME_ZONE } from "@/shop/order/time"
import { TrackOrderForm } from "@/shop/order/TrackOrderForm"

export const metadata: Metadata = { title: t("footer.track"), robots: { index: false, follow: false } }

// Nothing is read here: the search goes through the Server Action when the shopper asks, so the page itself is static.
export default function TrackPage() {
  return (
    <>
      <PageTitle>{t("footer.track")}</PageTitle>
      <TrackOrderForm rules={pngPhoneRules} timeZone={SHOP_TIME_ZONE} onSubmit={trackOrderAction} />
    </>
  )
}
