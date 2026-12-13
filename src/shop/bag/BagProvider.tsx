"use client"
// The shopper's bag on the page. The server renders the first bag and holds the truth; this keeps what the screen shows, runs the shopper's
// changes ONE AT A TIME in the order they were made (two quick taps must not cross on the way to the server), and says the result politely.
// The actions come in as props: the layout passes the Server Actions, a test passes fakes.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import type { TextKey } from "@/shop/i18n/en"
import { useAnnounce } from "@/shop/ui/Announcer"
import { EMPTY_BAG } from "./mapper"
import type { PromoAnswer } from "./PromoCodeField"
import type { Bag, BagResult } from "./types"

export type BagActions = {
  add: (variantId: string, quantity: number) => Promise<BagResult>
  addBundle: (bundleId: string) => Promise<BagResult>
  setQuantity: (lineId: string, quantity: number) => Promise<BagResult>
  remove: (lineId: string) => Promise<BagResult>
  applyPromo: (code: string) => Promise<BagResult>
  removePromo: () => Promise<BagResult>
}

type BagContext = {
  bag: Bag
  /** A change is on its way to the server. */
  busy: boolean
  /** The last refusal in plain words, or "" when the last change worked. */
  error: string
  /** `name` is the product's name, used in what is announced. */
  add: (variantId: string, quantity: number, name: string) => Promise<void>
  /** A whole bundle; `name` is the bundle's name, used in what is announced. */
  addBundle: (bundleId: string, name: string) => Promise<void>
  setQuantity: (lineId: string, quantity: number, name: string) => Promise<void>
  remove: (lineId: string, name: string) => Promise<void>
  /** A promo code. A refusal comes back in the server's own words (the code field shows it), not as the bag's polite error. */
  applyPromo: (code: string) => Promise<PromoAnswer>
  removePromo: () => Promise<void>
  /** The order was placed: show an empty bag at once (the server forgot it). */
  clear: () => void
}

const Context = createContext<BagContext | null>(null)

export function BagProvider({ initial, actions, children }: { initial: Bag; actions: BagActions; children: ReactNode }) {
  const announce = useAnnounce()
  const [bag, setBag] = useState(initial)
  const [error, setError] = useState("")
  const [open, setOpen] = useState(0)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const run = useCallback(
    (call: () => Promise<BagResult>, spoken: (bag: Bag) => string): Promise<void> => {
      setOpen((n) => n + 1)
      const job = queue.current.then(async () => {
        let result: BagResult
        try {
          result = await call()
        } catch {
          // the connection dropped: the bag on screen may still be right, so it stays
          result = { ok: false, error: "unavailable", message: "" }
        }
        if (result.ok) {
          setBag(result.bag)
          setError("")
          announce(spoken(result.bag))
        } else {
          if (result.bag) setBag(result.bag)
          const words = t(`error.${result.error}` as TextKey)
          setError(words)
          announce(words)
        }
        setOpen((n) => n - 1)
      })
      queue.current = job
      return job
    },
    [announce],
  )

  const add = useCallback<BagContext["add"]>((variantId, quantity, name) => run(() => actions.add(variantId, quantity), () => t("bag.added", { name })), [run, actions])
  const addBundle = useCallback<BagContext["addBundle"]>((bundleId, name) => run(() => actions.addBundle(bundleId), () => t("bag.added", { name })), [run, actions])
  const setQuantity = useCallback<BagContext["setQuantity"]>(
    (lineId, quantity, name) =>
      run(
        () => actions.setQuantity(lineId, quantity),
        () => (quantity === 0 ? t("bag.removed", { name }) : t("bag.updated", { name, n: quantity })),
      ),
    [run, actions],
  )
  const remove = useCallback<BagContext["remove"]>((lineId, name) => run(() => actions.remove(lineId), () => t("bag.removed", { name })), [run, actions])

  const applyPromo = useCallback<BagContext["applyPromo"]>(
    (code) => {
      let answer: PromoAnswer = { ok: true }
      const job = run(
        async () => {
          const result = await actions.applyPromo(code)
          if (!result.ok) answer = { ok: false, message: result.error === "invalid" && result.message ? result.message : t(`error.${result.error}` as TextKey) }
          return result.ok ? result : { ...result, error: "invalid", message: "" }
        },
        () => t("promo.applied", { code }),
      )
      return job.then(() => answer)
    },
    [run, actions],
  )
  const removePromo = useCallback<BagContext["removePromo"]>(() => run(() => actions.removePromo(), () => t("promo.removeShort")), [run, actions])
  const clear = useCallback(() => setBag(EMPTY_BAG), [])

  const value = useMemo(
    () => ({ bag, busy: open > 0, error, add, addBundle, setQuantity, remove, applyPromo, removePromo, clear }),
    [bag, open, error, add, addBundle, setQuantity, remove, applyPromo, removePromo, clear],
  )
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useBag(): BagContext {
  const context = useContext(Context)
  if (!context) throw new Error("useBag needs a <BagProvider> around it")
  return context
}

/** The bag, or null outside a <BagProvider> (a component test or gallery section that shows a card without the shop around it). */
export function useBagIfAny(): BagContext | null {
  return useContext(Context)
}
