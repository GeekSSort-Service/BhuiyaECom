// Phone rules as plain data (RULES 3.9: phone rules come from settings, never literals in a component); plain so a server page
// can hand them to the client checkout form. The shopper may type the number with or without the country code, with spaces,
// dashes, dots or brackets; we check the digits and keep what they typed.
// PNG mobiles are taken as 8 digits starting with 7: from general knowledge, not yet checked against the regulator
// (docs/png-conversion-plan.md, risk 2). Change `pngPhoneRules` only; no component knows the pattern.
import { t } from "@/shop/i18n/t"
import type { PhoneRules } from "./types"

type Spec = {
  /** Digits only, without "+": "675". */
  countryCode: string
  /** The national number, digits only, without the country code. */
  national: RegExp
  example: string
  maxLength?: number
}

export function makePhoneRules({ countryCode, national, example, maxLength = 20 }: Spec): PhoneRules {
  return { countryCode, prefix: `+${countryCode}`, national: national.source, example, maxLength }
}

const separators = /[\s\-.() ]/g

/** The national digits of what was typed, or null when it holds anything but digits, separators and one leading "+". */
function nationalDigits(text: string, countryCode: string): string | null {
  const compact = text.replace(separators, "")
  if (!/^\+?\d+$/.test(compact)) return null
  for (const lead of [`+${countryCode}`, `00${countryCode}`, countryCode]) {
    // only strip a bare country code when what is left is still long enough to be a whole number
    if (compact.startsWith(lead) && compact.length - lead.length >= 6) return compact.slice(lead.length)
  }
  return compact.startsWith("+") ? null : compact
}

/** The one stored form, "+67570000000", or null when the text is not a good number. */
export function toE164(text: string, rules: PhoneRules): string | null {
  const digits = nationalDigits(text, rules.countryCode)
  return digits !== null && new RegExp(rules.national).test(digits) ? `+${rules.countryCode}${digits}` : null
}

/** null when the text is a good number, else the words that say how to fix it. */
export function phoneError(text: string, rules: PhoneRules): string | null {
  if (text.trim() === "") return t("checkout.phone.missing")
  return toE164(text, rules) ? null : t("checkout.phone.invalid", { example: rules.example })
}

/** Papua New Guinea (RULES 1b): +675, mobile numbers 8 digits starting with 7. */
export const pngPhoneRules = makePhoneRules({ countryCode: "675", national: /^7\d{7}$/, example: "7000 0000" })
