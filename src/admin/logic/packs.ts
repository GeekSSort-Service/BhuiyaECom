// The pack sizes typed on Settings → Website words, as the server takes them (spec/07 §2.5 `packs`).

/** "1, 2, 3" → [1, 2, 3], sorted and each once; or what is wrong, in words. Empty is none (the website's 1, 2, 3). */
export function packsFrom(typed: string): number[] | string {
  const parts = typed.split(/[\s,]+/).filter(Boolean)
  if (parts.some((p) => !/^\d+$/.test(p) || Number(p) < 1 || Number(p) > 10)) return "A pack is a whole number from 1 to 10"
  const numbers = [...new Set(parts.map(Number))].sort((a, b) => a - b)
  if (numbers.length > 5) return "Offer 5 packs at most"
  return numbers
}
