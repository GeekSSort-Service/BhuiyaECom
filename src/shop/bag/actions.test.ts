import { beforeEach, describe, expect, it, vi } from "vitest"

const svc = vi.hoisted(() => ({ calls: [] as unknown[][] }))
vi.mock("./service", () => ({
  bagService: () => ({
    add: async (...a: unknown[]) => { svc.calls.push(["add", ...a]); return { ok: true, bag: { count: 1 } } },
    addBundle: async (...a: unknown[]) => { svc.calls.push(["addBundle", ...a]); return { ok: true, bag: { count: 3 } } },
    setQuantity: async (...a: unknown[]) => { svc.calls.push(["setQuantity", ...a]); return { ok: true, bag: { count: 1 } } },
    remove: async (...a: unknown[]) => { svc.calls.push(["remove", ...a]); return { ok: true, bag: { count: 0 } } },
  }),
}))

import { addBundleAction, addToBagAction, removeLineAction, setQuantityAction } from "./actions"

const VARIANT = "variant_" + "ab".repeat(16)

describe("bag actions (they take what a browser sends, so they trust nothing)", () => {
  beforeEach(() => { svc.calls.length = 0 })

  it("add: passes a good variant id and quantity on", async () => {
    expect(await addToBagAction(VARIANT, 2)).toMatchObject({ ok: true })
    expect(svc.calls).toEqual([["add", VARIANT, 2]])
  })

  it("add: refuses a bad variant id, or a quantity that is not a whole number from 1 to 100, without calling the service", async () => {
    for (const [variant, qty] of [["nope", 1], [VARIANT, 0], [VARIANT, 101], [VARIANT, 1.5], [VARIANT, Number.NaN], [VARIANT, "2"], [{}, 1], [null, 1]] as unknown[][]) {
      expect(await addToBagAction(variant as never, qty as never)).toMatchObject({ ok: false, error: "invalid" })
    }
    expect(svc.calls).toEqual([])
  })

  it("add bundle: passes a good bundle id on, and refuses anything else without calling the service", async () => {
    expect(await addBundleAction("bnd_" + "ab".repeat(8))).toMatchObject({ ok: true })
    expect(svc.calls).toEqual([["addBundle", "bnd_" + "ab".repeat(8)]])
    svc.calls.length = 0
    for (const bad of ["", "nope", "bnd_", "bnd_../x", "variant_ab", {}, null, 5] as unknown[]) {
      expect(await addBundleAction(bad as never)).toMatchObject({ ok: false, error: "invalid" })
    }
    expect(svc.calls).toEqual([])
  })

  it("set quantity: allows 0 to 100 on a line id, and refuses the rest", async () => {
    expect(await setQuantityAction("line_01abc", 0)).toMatchObject({ ok: true })
    expect(await setQuantityAction("line_01abc", 100)).toMatchObject({ ok: true })
    expect(await setQuantityAction("line_01abc", 101)).toMatchObject({ ok: false, error: "invalid" })
    expect(await setQuantityAction("../x", 1)).toMatchObject({ ok: false, error: "invalid" })
    expect(svc.calls).toHaveLength(2)
  })

  it("remove: needs a line id", async () => {
    expect(await removeLineAction("line_01abc")).toMatchObject({ ok: true })
    expect(await removeLineAction("")).toMatchObject({ ok: false, error: "invalid" })
    expect(svc.calls).toEqual([["remove", "line_01abc"]])
  })
})
