// In Bangla mode a shop owner may type ১২ for 12. The boxes read Western digits, so a number, money or phone box turns
// Bangla digits into Western ones as they are typed (one place, for every screen).

const BANGLA = "০১২৩৪৫৬৭৮৯"

export const westernDigits = (text: string) => text.replace(/[০-৯]/g, (digit) => String(BANGLA.indexOf(digit)))

/** A box where people type numbers: count, money or phone. */
export function numberBox(element: EventTarget | null): element is HTMLInputElement {
  const box = element as HTMLInputElement | null
  if (!box || box.tagName !== "INPUT") return false
  const mode = box.getAttribute("inputmode")
  return mode === "numeric" || mode === "decimal" || box.type === "tel" || box.type === "number"
}

/** Listens on the whole page before the screens do, so they only ever see Western digits. */
export function acceptBanglaDigits() {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  document.addEventListener(
    "input",
    (event) => {
      const box = event.target
      if (!numberBox(box) || !setter || !/[০-৯]/.test(box.value)) return
      const at = box.selectionStart
      setter.call(box, westernDigits(box.value))
      // the same number of characters: the cursor stays where it was
      if (at !== null && box.type !== "number") box.setSelectionRange(at, at)
    },
    true,
  )
}
