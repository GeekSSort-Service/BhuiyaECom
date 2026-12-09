// Small rules for typing a product in fast: Enter moves on, a barcode's length, and where a photo goes in its square.
import { looksLikeBarcode } from "./till"

/** The box after `current`, or null after the last one (then the form is saved). */
export function nextBox<T>(boxes: T[], current: T): T | null {
  const at = boxes.indexOf(current)
  return at < 0 ? null : (boxes[at + 1] ?? null)
}

/** A barcode is empty, or 4 to 64 characters (the till's own rule). */
export function barcodeProblem(typed: string): boolean {
  const length = typed.trim().length
  return length > 0 && (length < 4 || length > 64)
}

/** Where a w × h photo goes inside a square: as large as fits inside a small margin, centred, never stretched, and a
 * small photo enlarged at most twice. */
export function placeInSquare(w: number, h: number, size: number, margin = 0.04) {
  const room = size * (1 - 2 * margin)
  const scale = Math.min(room / w, room / h, 2)
  const width = Math.round(w * scale)
  const height = Math.round(h * scale)
  return { x: Math.round((size - width) / 2), y: Math.round((size - height) / 2), w: width, h: height }
}

/** The barcode to offer as a new product when a search found nothing: only for what looks like a scanned code (8 to 14
 * digits), and only when no filter could be hiding the product that has it. */
export function offerNewProduct(searched: string, found: number, filtered: boolean): string | null {
  return found === 0 && !filtered && looksLikeBarcode(searched) ? searched.trim() : null
}
