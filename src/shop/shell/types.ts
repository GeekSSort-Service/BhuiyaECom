// The category tree the shell's menus take. Any depth; the API's CategoryNode (catalogue/categories.ts: two levels) fits it
// as it is, so the header can pass what it already reads. Kept here, not imported from categories.ts, which is server-only.
export type MenuCategory = { id: string; name: string; handle: string; children?: MenuCategory[] }

export const categoryHref = (c: { handle: string }) => `/category/${c.handle}`

export const childrenOf = (c: MenuCategory): MenuCategory[] => c.children ?? []
