"use client"
// The bag's on-screen state that is not the bag itself: whether the drawer is open (the header button, the phone bar and the
// wide-screen tab all open the same one), whether the checkout popup is open (it takes the drawer's place: one dialog at a
// time), and which control made the last change (so a refusal is shown beside that control only, not beside every "Add to
// bag" on the page; the announcer already speaks it once). `checkout` says the page has the popup; without it (a test, a
// story) openCheckout is null and the Checkout link simply goes to the page.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"

type BagUi = {
  drawerOpen: boolean
  openDrawer: () => void
  closeDrawer: () => void
  checkoutOpen: boolean
  /** Opens the checkout popup and closes the drawer; null where the page has no popup. */
  openCheckout: (() => void) | null
  closeCheckout: () => void
  /** A control is about to change the bag: it now owns the next refusal. */
  claim: (id: string) => void
  owns: (id: string) => boolean
  /** The control that made the last change, or null. */
  actor: string | null
}

const Context = createContext<BagUi | null>(null)

export function BagUiProvider({ checkout = false, children }: { checkout?: boolean; children: ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [actor, setActor] = useState<string | null>(null)
  const openDrawer = useCallback(() => setDrawerOpen(true), [])
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])
  const openCheckout = useCallback(() => {
    setDrawerOpen(false)
    setCheckoutOpen(true)
  }, [])
  const closeCheckout = useCallback(() => setCheckoutOpen(false), [])
  const owns = useCallback((id: string) => actor === id, [actor])
  const value = useMemo(
    () => ({ drawerOpen, openDrawer, closeDrawer, checkoutOpen, openCheckout: checkout ? openCheckout : null, closeCheckout, claim: setActor, owns, actor }),
    [drawerOpen, openDrawer, closeDrawer, checkoutOpen, checkout, openCheckout, closeCheckout, owns, actor],
  )
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useBagUi(): BagUi {
  const context = useContext(Context)
  if (!context) throw new Error("useBagUi needs a <BagUiProvider> around it")
  return context
}

/** The bag's on-screen state, or null outside a <BagUiProvider>. */
export function useBagUiIfAny(): BagUi | null {
  return useContext(Context)
}
