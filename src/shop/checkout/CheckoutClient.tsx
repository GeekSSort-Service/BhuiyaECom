"use client"
// The checkout page's browser half: the form with Papua New Guinea's provinces, the delivery option that goes with the province, and
// the move to the order page once the order is placed. The Server Action comes in as a prop (a test passes a fake). Once placed, the
// bag on screen is emptied at once: the server has already forgotten it.
import { useRouter } from "next/navigation"
import { useBagIfAny } from "@/shop/bag/BagProvider"
import { CheckoutForm } from "./CheckoutForm"
import { deliveryForProvince } from "./mapper"
import { pngAddressChoices } from "./png"
import { pngPhoneRules } from "./phone"
import type { CheckoutSummary, CheckoutValues, DeliveryOption, PlaceResult } from "./types"

type Props = { summary: CheckoutSummary; options: DeliveryOption[]; place: (values: CheckoutValues) => Promise<PlaceResult> }

export function CheckoutClient({ summary, options, place }: Props) {
  const router = useRouter()
  const bag = useBagIfAny()
  const onSubmit = async (values: CheckoutValues): Promise<PlaceResult> => {
    const result = await place(values)
    if (result.ok) {
      bag?.clear()
      router.push(`/order/${result.orderId}`)
    }
    return result
  }
  return <CheckoutForm summary={summary} options={options} choices={pngAddressChoices()} rules={pngPhoneRules} deliveryFor={deliveryForProvince} onSubmit={onSubmit} />
}
