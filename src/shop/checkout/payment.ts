// Ways to pay as data. Cash on delivery only at launch (D7, png plan C1); an online gateway arrives later as its own flow.
import { t } from "@/shop/i18n/t"
import type { PaymentMethod } from "./types"

export function cashOnDelivery(): PaymentMethod {
  return { id: "cod", label: t("checkout.pay.cod"), text: t("checkout.pay.cod.text") }
}
