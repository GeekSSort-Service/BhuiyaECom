"use client"
// The option picker with its choice held here, for the gallery. Sample data only; dev only.
import { useState } from "react"
import type { DetailVariant } from "@/shop/catalogue/detail"
import { VariantPicker } from "@/shop/catalogue/VariantPicker"

export function PickerDemo({ variants }: { variants: DetailVariant[] }) {
  const [value, setValue] = useState(variants[0]?.id ?? "")
  return <VariantPicker variants={variants} value={value} onChange={setValue} currencyCode="pgk" />
}
