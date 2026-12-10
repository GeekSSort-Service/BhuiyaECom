// One "Full name" field (the forms guide: one name input, autocomplete="name", any alphabet), split here for the store API,
// which wants first_name and last_name. The first word is the first name; the rest, as typed, is the last name.

export function splitName(full: string): { first: string; last: string } {
  const words = full.trim().split(/\s+/).filter(Boolean)
  return { first: words[0] ?? "", last: words.slice(1).join(" ") }
}
