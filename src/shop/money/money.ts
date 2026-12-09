// The store API sends amounts as decimals in whole units (12.5). The shop keeps integer minor units (1250) like the rest of
// the system (RULES 3.1: no floats in money) and only turns them back into text to show. One rounding function, here.
const MINOR_PER_UNIT = 100

export function toMinor(wholeUnits: number): number {
  if (!Number.isFinite(wholeUnits)) throw new Error(`not an amount: ${wholeUnits}`)
  // the epsilon keeps 1.005 (stored as 1.00499999...) rounding the way a person reads it
  return Math.round((wholeUnits + Math.sign(wholeUnits) * Number.EPSILON) * MINOR_PER_UNIT)
}

/** The currency comes from the shop's region (API), never from this file. */
export function formatMoney(minor: number, currencyCode: string, locale = "en"): string {
  const amount = minor / MINOR_PER_UNIT
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: currencyCode.toUpperCase() }).format(amount)
  } catch {
    // a code the browser does not know: still show the amount, with the code after it
    return `${amount.toFixed(2)} ${currencyCode.toUpperCase()}`
  }
}
