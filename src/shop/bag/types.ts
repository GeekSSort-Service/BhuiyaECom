import type { ErrorKind } from "@/shop/api/errors"

/** One line of the bag as the shop shows it. Money is in integer minor units. */
export type BagLine = {
  lineId: string
  variantId: string
  productId: string
  handle: string
  title: string
  variantTitle: string
  imageUrl: string | null
  unitMinor: number
  /** The regular unit price, only when it is higher than the price now. */
  wasUnitMinor: number | null
  quantity: number
  lineMinor: number
  /** The most the shopper can have of this line: the free stock, at most 100. */
  maxQuantity: number
  /** The bundle this line is a part of (bought whole: it cannot change one by one), or null. */
  bundle: { id: string; title: string } | null
}

export type Bag = {
  /** The cart id, or null while there is no cart yet. */
  id: string | null
  currencyCode: string
  lines: BagLine[]
  /** The pieces in the bag (a line of 3 counts 3). */
  count: number
  itemsMinor: number
  discountMinor: number
  /** Items minus the discount plus delivery, as the server computes it. */
  totalMinor: number
  promoCode: string | null
  /** The cart already became an order. */
  completed: boolean
}

/** What a bag action answers. A refusal still carries the bag as it is, so the screen can show the truth next to the message. */
export type BagResult = { ok: true; bag: Bag } | { ok: false; error: ErrorKind; message: string; bag?: Bag }
