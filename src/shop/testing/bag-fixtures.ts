// Sample bags for tests and the component gallery. Currency-neutral on purpose (RULES 1b): the gallery uses "pgk" only to look real.
import { EMPTY_BAG } from "@/shop/bag/mapper"
import type { Bag, BagLine, BagResult } from "@/shop/bag/types"
import type { BagActions } from "@/shop/bag/BagProvider"

export function bagLine(n = 1, over: Partial<BagLine> = {}): BagLine {
  return {
    lineId: `line_${n}`, variantId: `variant_${n}`, productId: `prod_${n}`, handle: `product-${n}`, title: `Product ${n}`, variantTitle: "1 kg",
    imageUrl: null, unitMinor: 1000, wasUnitMinor: null, quantity: 1, lineMinor: 1000, maxQuantity: 100, bundle: null,
    ...over,
  }
}

/** A bag made of these lines, its sums worked out the way the server does (no discount, no delivery unless given). */
export function bagOf(lines: BagLine[], over: Partial<Bag> = {}): Bag {
  const itemsMinor = lines.reduce((sum, l) => sum + l.lineMinor, 0)
  const discountMinor = over.discountMinor ?? 0
  return {
    ...EMPTY_BAG, id: "cart_test", currencyCode: "pgk", lines, count: lines.reduce((sum, l) => sum + l.quantity, 0),
    itemsMinor, discountMinor, totalMinor: itemsMinor - discountMinor,
    ...over,
  }
}

/** Actions that change a bag held in memory, like the server would: for tests and for playing with the gallery. */
export function memoryActions(start: Bag, options: { delayMs?: number; fail?: BagResult & { ok: false } } = {}): BagActions {
  let bag = start
  const wait = () => new Promise((done) => setTimeout(done, options.delayMs ?? 0))
  const answer = async (next: () => Bag): Promise<BagResult> => {
    await wait()
    if (options.fail) return { ...options.fail, bag }
    bag = next()
    return { ok: true, bag }
  }
  const withLines = (lines: BagLine[]) => bagOf(lines, { currencyCode: bag.currencyCode || "pgk" })
  return {
    add: (variantId, quantity) =>
      answer(() => {
        const found = bag.lines.find((l) => l.variantId === variantId)
        if (found) return withLines(bag.lines.map((l) => (l === found ? { ...l, quantity: l.quantity + quantity, lineMinor: l.unitMinor * (l.quantity + quantity) } : l)))
        const n = Number(variantId.replace(/\D/g, "")) || bag.lines.length + 1
        return withLines([bagLine(n, { variantId, quantity, lineMinor: 1000 * quantity }), ...bag.lines])
      }),
    // a bundle: two parts, bought whole (no stepper), as the server marks them
    addBundle: (bundleId) =>
      answer(() => {
        const mark = { id: bundleId, title: "Bundle" }
        const n = bag.lines.length + 1
        return withLines([bagLine(n, { bundle: mark }), bagLine(n + 1, { bundle: mark }), ...bag.lines])
      }),
    setQuantity: (lineId, quantity) =>
      answer(() =>
        withLines(quantity === 0 ? bag.lines.filter((l) => l.lineId !== lineId) : bag.lines.map((l) => (l.lineId === lineId ? { ...l, quantity, lineMinor: l.unitMinor * quantity } : l))),
      ),
    remove: (lineId) => answer(() => withLines(bag.lines.filter((l) => l.lineId !== lineId))),
    // the sample code takes 10% off the items; any other code is refused as the server words it
    applyPromo: async (code) => {
      await wait()
      if (options.fail) return { ...options.fail, bag }
      if (code !== "WELCOME") return { ok: false, error: "invalid", message: `The promotion code ${code} is invalid`, bag }
      const discountMinor = Math.round(bag.itemsMinor / 10)
      bag = { ...bag, promoCode: code, discountMinor, totalMinor: bag.itemsMinor - discountMinor }
      return { ok: true, bag }
    },
    removePromo: () => answer(() => ({ ...bag, promoCode: null, discountMinor: 0, totalMinor: bag.itemsMinor })),
  }
}
