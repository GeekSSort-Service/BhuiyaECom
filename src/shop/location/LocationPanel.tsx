// What the delivery-area panel holds: "Use my location", what came of it, and the choice by hand (the bag panel's own
// picker, so the two cannot differ). Props only; DeliveryLocation holds the state.
import type { DeliveryArea } from "@/shop/bag/area"
import { DeliveryAreaPicker } from "@/shop/bag/DeliveryAreaPicker"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import type { Located } from "./locate"

export type LocationStatus = Located | "locating" | null

type Props = {
  area: DeliveryArea | null
  status: LocationStatus
  onUseLocation: () => void
  onChoose: (area: DeliveryArea) => void
  prices: Record<DeliveryArea, number | null>
  currencyCode: string
}

function message(status: LocationStatus): string {
  if (status === null || status === "locating") return ""
  if (status === "pom" || status === "png") return t("location.found", { area: t(`bag.area.${status}`) })
  return t(`location.${status}`)
}

export function LocationPanel({ area, status, onUseLocation, onChoose, prices, currencyCode }: Props) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Button variant="secondary" full pending={status === "locating"} onClick={onUseLocation}>
          {t("location.use")}
        </Button>
        <p className="text-[0.8125rem] text-muted text-pretty">{t("location.privacy")}</p>
      </div>
      {/* always in the page, so a screen reader hears what is put into it */}
      <div role="status" className="font-semibold text-pretty empty:hidden">
        {message(status)}
      </div>
      <DeliveryAreaPicker value={area} onChange={onChoose} prices={prices} currencyCode={currencyCode} />
    </div>
  )
}
