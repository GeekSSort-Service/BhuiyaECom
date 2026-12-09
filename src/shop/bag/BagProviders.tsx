"use client"
// Everything a bag control needs around it, in one place: the announcer (with its one live region), the bag, and the bag's
// on-screen state. The shop's layout uses it through BagRoot; tests and the gallery use it with fake actions.
import type { ReactNode } from "react"
import { Announcer, AnnouncerProvider } from "@/shop/ui/Announcer"
import { BagProvider, type BagActions } from "./BagProvider"
import { BagUiProvider } from "./BagUi"
import type { Bag } from "./types"

export function BagProviders({ initial, actions, children }: { initial: Bag; actions: BagActions; children: ReactNode }) {
  return (
    <AnnouncerProvider>
      <BagProvider initial={initial} actions={actions}>
        <BagUiProvider>{children}</BagUiProvider>
      </BagProvider>
      <Announcer />
    </AnnouncerProvider>
  )
}
