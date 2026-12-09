// All shop text, English only for now (RULES 1b). Keys, not sentences, are used in components so a language can be added later.
export const en = {
  "error.cart_gone": "Your bag has changed. Please try again.",
  "error.out_of_stock": "Sorry, an item in your bag is out of stock.",
  "error.rate_limited": "Too many tries. Please wait a few minutes and try again.",
  "error.not_found": "We could not find that.",
  "error.invalid": "Please check your details and try again.",
  "error.unavailable": "The shop is having trouble right now. Please try again in a moment.",
  "bag.added": "Added {name} to your bag",
} as const

export type TextKey = keyof typeof en
