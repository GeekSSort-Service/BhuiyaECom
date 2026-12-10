"use client"
// The bag around the whole shop: the providers (announcer, bag, drawer state) and the bag UI that is mounted once (the drawer,
// the phone bar, the wide-screen tab). The layout passes the first bag it read, the remembered delivery area, the owner's
// delivery charges and the Server Actions as props. With `checkout` (the checkout's load and place actions) the checkout popup
// is mounted too, after the drawer, so the drawer closes before the popup opens (one dialog at a time).
import type { ReactNode } from "react"
import { CheckoutDialog } from "@/shop/checkout/CheckoutDialog"
import type { CheckoutLoad, CheckoutValues, PlaceResult } from "@/shop/checkout/types"
import type { LegalSlug } from "@/shop/pages/legal"
import type { DeliveryFees } from "@/shop/info/delivery"
import type { DeliveryArea } from "./area"
import { BagBar } from "./BagBar"
import { BagDrawer } from "./BagDrawer"
import { BagFloat } from "./BagFloat"
import type { BagActions } from "./BagProvider"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

type Checkout = {
  load: () => Promise<CheckoutLoad>
  place: (values: CheckoutValues, seenTotalMinor: number) => Promise<PlaceResult>
  legal?: LegalSlug[]
}
type Props = { initial: Bag; actions: BagActions; area: DeliveryArea | null; fees: DeliveryFees | null; checkout?: Checkout; children: ReactNode }

export function BagRoot({ initial, actions, area, fees, checkout, children }: Props) {
  return (
    <BagProviders initial={initial} actions={actions} area={area} fees={fees} checkout={Boolean(checkout)}>
      {children}
      <BagBar />
      <BagFloat />
      <BagDrawer />
      {checkout ? <CheckoutDialog load={checkout.load} place={checkout.place} legal={checkout.legal} /> : null}
    </BagProviders>
  )
}
