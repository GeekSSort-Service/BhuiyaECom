import { en, type TextKey } from "./en"

/** Text for a key, with `{name}` placeholders filled in. A placeholder with no value stays visible so a mistake shows up. */
export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  // a function as the replacement, so "$&" in a value is text and not a pattern
  return en[key].replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole))
}
