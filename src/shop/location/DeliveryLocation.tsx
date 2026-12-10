"use client"
// The top bar's delivery area: a button that says where orders go and opens a panel to change it. The area is the bag's own
// (bag/DeliveryArea), so the header, the bag panel and checkout agree. The location is read only on "Use my location", or
// quietly on arrival when the permission was given before and no area is saved.
import { useEffect, useRef, useState } from "react"
import { areaDelivery, type DeliveryArea } from "@/shop/bag/area"
import { useBag } from "@/shop/bag/BagProvider"
import { useDeliveryArea } from "@/shop/bag/DeliveryArea"
import { t } from "@/shop/i18n/t"
import { SHOP_CURRENCY } from "@/shop/money/money"
import { ShellIcon } from "@/shop/shell/ShellIcon"
import { Button } from "@/shop/ui/Button"
import { Icon } from "@/shop/ui/Icon"
import { Sheet } from "@/shop/ui/Sheet"
import { alreadyAllowed, locate } from "./locate"
import { LocationPanel, type LocationStatus } from "./LocationPanel"

const trigger =
  "relative inline-flex min-h-11 min-w-0 cursor-pointer touch-manipulation items-center gap-1.5 rounded-sm px-1 text-night-text " +
  "transition-colors duration-120 hover:text-brand focus-visible:outline-brand md:min-h-9 md:after:absolute md:after:inset-x-0 md:after:-inset-y-1"

export function DeliveryLocation() {
  const { area, fees, choose } = useDeliveryArea()
  const { bag } = useBag()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<LocationStatus>(null)
  // the area as it is now: a choice made while the browser was still answering (here or in the bag panel) must stand
  const current = useRef(area)
  useEffect(() => {
    current.current = area
  }, [area])

  const chooseByHand = (next: DeliveryArea) => {
    setStatus(null)
    choose(next)
  }

  const look = async () => {
    const before = current.current
    setStatus("locating")
    const found = await locate()
    if (current.current !== before) return setStatus(null)
    setStatus(found)
    if (found === "pom" || found === "png") choose(found)
  }

  const arrivedWithout = useRef(area === null)
  useEffect(() => {
    if (!arrivedWithout.current) return
    let live = true
    void alreadyAllowed().then(async (allowed) => {
      if (!allowed || !live || current.current !== null) return
      const found = await locate()
      if (live && current.current === null && (found === "pom" || found === "png")) choose(found)
    })
    return () => {
      live = false
    }
  }, [choose])

  const prices = { pom: areaDelivery(bag, fees, "pom").deliveryMinor, png: areaDelivery(bag, fees, "png").deliveryMinor }

  return (
    <>
      <button type="button" aria-haspopup="dialog" className={trigger} onClick={() => setOpen(true)}>
        <ShellIcon name="pin" size={16} className="text-brand" />
        <span className="truncate">
          {area ? (
            <>
              {t("shell.top.deliverTo")} <strong className="font-bold text-white">{t(`bag.area.${area}`)}</strong>
            </>
          ) : (
            <strong className="font-bold text-white">{t("location.choose")}</strong>
          )}
        </span>
        <Icon name="chevron-down" size={16} />
      </button>
      <Sheet
        open={open}
        onClose={() => {
          setOpen(false)
          setStatus(null)
        }}
        side="center"
        title={t("location.title")}
        // the dialog would otherwise take the top bar's small print
        className="text-base"
        footer={
          <Button full onClick={() => setOpen(false)}>
            {t("location.done")}
          </Button>
        }
      >
        <LocationPanel area={area} status={status} onUseLocation={() => void look()} onChoose={chooseByHand} prices={prices} currencyCode={bag.currencyCode || SHOP_CURRENCY} />
      </Sheet>
    </>
  )
}
