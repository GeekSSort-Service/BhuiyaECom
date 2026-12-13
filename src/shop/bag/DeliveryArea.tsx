"use client"
// The delivery area the shopper chose in the bag panel, and the owner's delivery charges, for every bag control on the page.
// The layout reads both on the server (the cookie and GET /store/kc/delivery), so the first paint is already right; a choice is
// kept in a cookie for a year, so the checkout page (a server render) can pre-select the province from it.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"
import type { DeliveryFees } from "@/shop/info/delivery"
import { AREA_COOKIE, type DeliveryArea } from "./area"

type AreaContext = {
  area: DeliveryArea | null
  /** The owner's charges, or null when they could not be read (the panel then says delivery is worked out at checkout). */
  fees: DeliveryFees | null
  choose: (area: DeliveryArea) => void
}

const YEAR = 60 * 60 * 24 * 365
const Context = createContext<AreaContext | null>(null)

function remember(area: DeliveryArea) {
  const secure = window.location.protocol === "https:" ? "; secure" : ""
  document.cookie = `${AREA_COOKIE}=${area}; path=/; max-age=${YEAR}; samesite=lax${secure}`
}

export function DeliveryAreaProvider({ initial, fees, children }: { initial: DeliveryArea | null; fees: DeliveryFees | null; children: ReactNode }) {
  const [area, setArea] = useState(initial)
  const choose = useCallback((next: DeliveryArea) => {
    setArea(next)
    remember(next)
  }, [])
  const value = useMemo(() => ({ area, fees, choose }), [area, fees, choose])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

const NONE: AreaContext = { area: null, fees: null, choose: () => {} }

/** The area and charges; outside a provider (a lone component in a test) no area and no charges. */
export function useDeliveryArea(): AreaContext {
  return useContext(Context) ?? NONE
}
