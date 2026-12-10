"use client"
// "Add bundle to bag": one press puts every part in the bag at the bundle price. Once the bundle is in the bag (its lines carry
// the bundle's mark) it says so and cannot be pressed again: a bundle is bought whole, and the bag takes it out whole. Outside the
// shop's bag (a story, a test) it only shows.
import { useState } from "react"
import { useBagIfAny } from "@/shop/bag/BagProvider"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"

type Props = { bundleId: string; title: string; available: boolean }

export function AddBundleButton({ bundleId, title, available }: Props) {
  const bag = useBagIfAny()
  const [adding, setAdding] = useState(false)
  const inBag = bag?.bag.lines.some((line) => line.bundle?.id === bundleId) ?? false

  if (!available) return <Button disabled full>{t("bundle.out")}</Button>
  if (inBag) return <Button disabled full icon="check">{t("bundle.inBag")}</Button>
  return (
    <Button
      full
      icon="plus"
      pending={adding}
      onClick={async () => {
        if (!bag) return
        setAdding(true)
        try {
          await bag.addBundle(bundleId, title)
        } finally {
          setAdding(false)
        }
      }}
    >
      {adding ? t("bundle.adding") : t("bundle.add")}
    </Button>
  )
}
