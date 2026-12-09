"use client"
// The bag around the whole shop: the providers (announcer, bag, drawer state) and the bag UI that is mounted once (the drawer,
// the phone bar, the wide-screen tab). The layout passes the first bag it read and the Server Actions as props.
import type { ReactNode } from "react"
import { BagBar } from "./BagBar"
import { BagDrawer } from "./BagDrawer"
import { BagFloat } from "./BagFloat"
import type { BagActions } from "./BagProvider"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

export function BagRoot({ initial, actions, children }: { initial: Bag; actions: BagActions; children: ReactNode }) {
  return (
    <BagProviders initial={initial} actions={actions}>
      {children}
      <BagBar />
      <BagFloat />
      <BagDrawer />
    </BagProviders>
  )
}
