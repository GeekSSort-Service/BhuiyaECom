"use server"

import { bagService } from "./service"
import type { BagResult } from "./types"

// Server Actions are public endpoints: a browser can send anything. Every argument is checked here before the service sees it.

const VARIANT_ID = /^variant_[0-9A-Za-z]{1,64}$/
const BUNDLE_ID = /^bnd_[0-9A-Za-z]{1,64}$/
const PROMO_CODE = /^[A-Za-z0-9_-]{1,40}$/
const LINE_ID = /^[A-Za-z0-9_-]{1,80}$/ // the server's line ids are plain tokens

const invalid = (): BagResult => ({ ok: false, error: "invalid", message: "That request was not understood." })
const wholeNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max

export async function addToBagAction(variantId: string, quantity: number): Promise<BagResult> {
  if (typeof variantId !== "string" || !VARIANT_ID.test(variantId) || !wholeNumber(quantity, 1, 100)) return invalid()
  return (await bagService()).add(variantId, quantity)
}

export async function addBundleAction(bundleId: string): Promise<BagResult> {
  if (typeof bundleId !== "string" || !BUNDLE_ID.test(bundleId)) return invalid()
  return (await bagService()).addBundle(bundleId)
}

export async function applyPromoAction(code: string): Promise<BagResult> {
  if (typeof code !== "string" || !PROMO_CODE.test(code)) return { ok: false, error: "invalid", message: "That code was not understood." }
  return (await bagService()).applyPromo(code)
}

export async function removePromoAction(): Promise<BagResult> {
  return (await bagService()).removePromo()
}

export async function setQuantityAction(lineId: string, quantity: number): Promise<BagResult> {
  if (typeof lineId !== "string" || !LINE_ID.test(lineId) || !wholeNumber(quantity, 0, 100)) return invalid()
  return (await bagService()).setQuantity(lineId, quantity)
}

export async function removeLineAction(lineId: string): Promise<BagResult> {
  if (typeof lineId !== "string" || !LINE_ID.test(lineId)) return invalid()
  return (await bagService()).remove(lineId)
}
