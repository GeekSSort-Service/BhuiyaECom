/** The categories whose name has every word typed (any part, capitals ignored). Ticked ones always stay, so they can be unticked. */
export function categoriesFound<T extends { id: string; name: string }>(all: T[], typed: string, ticked: string[] = []): T[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return all
  return all.filter((category) => ticked.includes(category.id) || words.every((word) => category.name.toLowerCase().includes(word)))
}
