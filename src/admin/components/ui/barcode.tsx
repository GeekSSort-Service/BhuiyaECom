// A Code 128 barcode as a drawing, sharp at any print size, with the text under it.

import { code128 } from "@/admin/logic/code128"

export function Barcode({ text, height = 46, module = 1.8 }: { text: string; height?: number; module?: number }) {
  const { bars, modules } = code128(text)
  // ten modules of white each side, so a scanner finds the edges
  const quiet = 10
  const width = (modules + quiet * 2) * module
  return (
    <figure className="barcode m-0 inline-block text-center">
      <svg width={width} height={height} viewBox={`0 0 ${modules + quiet * 2} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Barcode ${text}`}>
        <rect width={modules + quiet * 2} height={height} fill="#fff" />
        {bars.map((bar, i) => (
          <rect key={i} x={bar.x + quiet} width={bar.width} height={height} fill="#000" />
        ))}
      </svg>
      <figcaption className="font-mono text-[11px] tracking-[0.2em]">{text}</figcaption>
    </figure>
  )
}

/** What is printed under the barcode, and what the Orders search understands. */
export const orderCode = (number: number) => `ORD${number}`
