// Barcode labels (screens/Labels.tsx): the sizes, the one remembered, and the sheet of labels to print.

export const SIZES = ["38x25", "50x30"] as const
export type Size = (typeof SIZES)[number]
export const REMEMBERED = "shop-admin-label-size"
/** The most labels on one sheet. */
export const MOST_LABELS = 500

export type LabelAsk = { variant: string; count: number }

export function rememberedSize(): Size {
  try {
    const kept = localStorage.getItem(REMEMBERED)
    return SIZES.find((size) => size === kept) ?? SIZES[0]
  } catch {
    return SIZES[0]
  }
}

/** Each product's labels, repeated `count` times, in the order asked, never more than `MOST_LABELS` in all. */
export function sheet<T extends { variant_id: string }>(asked: LabelAsk[], found: T[]): T[] {
  const out: T[] = []
  for (const one of asked) {
    const label = found.find((item) => item.variant_id === one.variant)
    if (!label) continue
    for (let i = 0; i < Math.max(0, Math.floor(one.count)) && out.length < MOST_LABELS; i++) out.push(label)
  }
  return out
}

