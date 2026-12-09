// A size guide while it is typed: a small table. No measurement is ever filled in for the owner.

export type Table = { title: string; columns: string[]; rows: string[][]; note: string }
export type Kind = "clothes" | "rings" | "bangles" | "empty"

const MOST_COLUMNS = 8
const MOST_ROWS = 40

const START: Record<Kind, { title: string; columns: string[]; first: string[] }> = {
  clothes: { title: "Clothes", columns: ["Size", "Chest (in)", "Length (in)"], first: ["S", "M", "L", "XL"] },
  rings: { title: "Rings", columns: ["Size", "Inside diameter (mm)"], first: ["", "", ""] },
  bangles: { title: "Bangles", columns: ["Size", "Inside diameter (in)"], first: ["", "", ""] },
  empty: { title: "", columns: ["Size", ""], first: [""] },
}

export function preset(kind: Kind): Table {
  const { title, columns, first } = START[kind]
  return { title, columns: [...columns], rows: first.map((label) => columns.map((_, i) => (i === 0 ? label : ""))), note: "" }
}

export const setCell = (table: Table, row: number, column: number, value: string): Table => ({
  ...table,
  rows: table.rows.map((cells, r) => (r === row ? cells.map((cell, c) => (c === column ? value : cell)) : cells)),
})

export const setColumn = (table: Table, column: number, value: string): Table => ({ ...table, columns: table.columns.map((name, c) => (c === column ? value : name)) })

export const addColumn = (table: Table): Table =>
  table.columns.length >= MOST_COLUMNS ? table : { ...table, columns: [...table.columns, ""], rows: table.rows.map((cells) => [...cells, ""]) }

export const removeColumn = (table: Table, column: number): Table =>
  table.columns.length <= 2 ? table : { ...table, columns: table.columns.filter((_, c) => c !== column), rows: table.rows.map((cells) => cells.filter((_, c) => c !== column)) }

export const addRow = (table: Table): Table => (table.rows.length >= MOST_ROWS ? table : { ...table, rows: [...table.rows, table.columns.map(() => "")] })

export const removeRow = (table: Table, row: number): Table => (table.rows.length <= 1 ? table : { ...table, rows: table.rows.filter((_, r) => r !== row) })

/** What is sent: without the rows nothing was typed in. */
export const tidy = (table: Table): Table => ({
  ...table,
  title: table.title.trim(),
  columns: table.columns.map((name) => name.trim()),
  rows: table.rows.map((cells) => cells.map((cell) => cell.trim())).filter((cells) => cells.some(Boolean)),
  note: table.note.trim(),
})

export function stillNeeded(table: Table) {
  const ready = tidy(table)
  if (!ready.title) return "Give it a name"
  if (ready.columns.some((name) => !name)) return "Name every column"
  if (ready.rows.length === 0) return "Fill in at least one row"
  return null
}
