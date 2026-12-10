"use server"

import { shopperAddress } from "@/shop/api/address"
import { storePost } from "@/shop/api/client"
import { StoreApiError, type ErrorKind } from "@/shop/api/errors"
import { pngPhoneRules, toE164 } from "@/shop/checkout/phone"
import { t } from "@/shop/i18n/t"

// Server Actions are public endpoints: a browser can send anything. Every argument is checked here before the API sees it, with
// the same limits the API enforces (so a typing mistake is answered here, in words, and does not use up the address's turns).

const PRODUCT_ID = /^prod_[0-9A-Za-z]{1,64}$/
const REVIEW_ID = /^rev_[0-9A-Za-z]{1,64}$/

export type ReviewInput = { productId: string; name: string; phone: string; rating: number; title: string; body: string }
export type ReviewField = "rating" | "name" | "phone" | "title" | "body"
export type WriteResult =
  | { ok: true; /** True when it is already on the page; false when the owner reads it first. */ published: boolean }
  | { ok: false; error: ErrorKind; message: string; fields?: Partial<Record<ReviewField, string>> }
export type HelpfulResult = { ok: true; helpful: number } | { ok: false; error: ErrorKind; message: string }

const length = (text: string) => [...text].length
const failure = (error: unknown): { ok: false; error: ErrorKind; message: string } => {
  if (!(error instanceof StoreApiError)) throw error
  // only a plain "no" from the server is safe to show as it is; the rest are our own words
  const own = error.kind === "rate_limited" || error.kind === "not_found" ? error.kind : "unavailable"
  return { ok: false, error: error.kind, message: error.kind === "invalid" ? error.message : t(`reviews.error.${own}`) }
}

export async function writeReviewAction(input: ReviewInput): Promise<WriteResult> {
  const sent = input && typeof input === "object" ? input : null
  const text = (value: unknown) => (typeof value === "string" ? value : null)
  const name = text(sent?.name)?.trim() ?? null
  const phoneText = text(sent?.phone) ?? null
  const title = text(sent?.title)?.trim() ?? null
  const body = text(sent?.body)?.trim() ?? null
  const productId = text(sent?.productId)
  const rating = sent?.rating
  const phone = phoneText === null ? null : toE164(phoneText, pngPhoneRules)

  const fields: Partial<Record<ReviewField, string>> = {}
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) fields.rating = t("reviews.error.rating")
  if (name === null || length(name) < 2 || length(name) > 60) fields.name = t("reviews.error.name")
  if (phone === null) fields.phone = t("reviews.error.phone", { example: pngPhoneRules.example })
  if (title === null || length(title) > 120) fields.title = t("reviews.error.title")
  if (body === null || length(body) < 10 || length(body) > 2000) fields.body = t("reviews.error.body")
  if (productId === null || !PRODUCT_ID.test(productId)) return { ok: false, error: "invalid", message: t("reviews.error.invalid"), fields }
  if (Object.keys(fields).length > 0) return { ok: false, error: "invalid", message: t("reviews.error.invalid"), fields }

  try {
    const answer = await storePost<{ published?: boolean }>(
      "/store/reviews",
      { product_id: productId, name, phone, rating, ...(title ? { title } : {}), body },
      { clientIp: await shopperAddress() },
    )
    return { ok: true, published: answer.published === true }
  } catch (error) {
    return failure(error)
  }
}

export async function helpfulAction(reviewId: string): Promise<HelpfulResult> {
  if (typeof reviewId !== "string" || !REVIEW_ID.test(reviewId)) return { ok: false, error: "invalid", message: t("reviews.error.invalid") }
  try {
    const answer = await storePost<{ helpful: number }>(`/store/reviews/${reviewId}/helpful`, {}, { clientIp: await shopperAddress() })
    return { ok: true, helpful: answer.helpful }
  } catch (error) {
    return failure(error)
  }
}
