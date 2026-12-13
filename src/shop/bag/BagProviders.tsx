"use client"
// Everything a bag control needs around it, in one place: the announcer (with its one live region), the bag, and the bag's
// on-screen state. The shop's layout uses it through BagRoot; tests and the gallery use it with fake actions.
import type { ReactNode } from "react"
import type { DeliveryFees } from "@/shop/info/delivery"
import { Announcer, AnnouncerProvider } from "@/shop/ui/Announcer"
import type { DeliveryArea } from "./area"
import { BagProvider, type BagActions } from "./BagProvider"
import { BagUiProvider } from "./BagUi"
import { DeliveryAreaProvider } from "./DeliveryArea"
import type { Bag } from "./types"

type Props = {
  initial: Bag
  actions: BagActions
  /** The remembered delivery area (the cookie), or none yet. */
  area?: DeliveryArea | null
  /** The owner's delivery charges, or null when they could not be read. */
  fees?: DeliveryFees | null
  /** The page has the checkout popup (BagUi). */
  checkout?: boolean
  children: ReactNode
}

export function BagProviders({ initial, actions, area = null, fees = null, checkout = false, children }: Props) {
  return (
    <AnnouncerProvider>
      <BagProvider initial={initial} actions={actions}>
        <DeliveryAreaProvider initial={area} fees={fees}>
          <BagUiProvider checkout={checkout}>{children}</BagUiProvider>
        </DeliveryAreaProvider>
      </BagProvider>
      <Announcer />
    </AnnouncerProvider>
  )
}
