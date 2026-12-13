// Which categories a category page or rail asks the server for. The server matches a product's own category only, and the
// shop keeps its products in the sub-categories, so a department asks for itself and every sub-category at once.

/** The category's id alone when it has no sub-categories, else its id and theirs. */
export const withSubcategories = (c: { id: string; children: { id: string }[] }): string | string[] =>
  c.children.length === 0 ? c.id : [c.id, ...c.children.map((k) => k.id)]
