"use client"
// The category tree for a phone: a sheet from the start edge (a modal <dialog>: Esc, back gesture and a tap outside close it,
// and the focus returns to the opener) holding the drill-down list. Each time it opens it starts again at the top.
import { useState } from "react"
import { t } from "@/shop/i18n/t"
import { Sheet } from "@/shop/ui/Sheet"
import { CategoryBrowser } from "./CategoryBrowser"
import type { MenuCategory } from "./types"

type Props = { open: boolean; onClose: () => void; categories: MenuCategory[] }

export function CategoryDrawer({ open, onClose, categories }: Props) {
  // a new key after each close throws the drilled state away
  const [round, setRound] = useState(0)
  return (
    <Sheet
      open={open}
      side="start"
      title={t("categories.button")}
      onClose={() => {
        setRound((n) => n + 1)
        onClose()
      }}
    >
      <CategoryBrowser key={round} categories={categories} />
    </Sheet>
  )
}
