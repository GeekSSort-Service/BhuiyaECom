import { describe, expect, it } from "vitest"
import { addColumn, addRow, preset, removeColumn, removeRow, setCell, stillNeeded, tidy } from "./sizeGuide"

describe("a size guide being typed", () => {
  it("starts clothes with its columns and sizes, and no measurements made up", () => {
    const clothes = preset("clothes")
    expect(clothes.columns).toEqual(["Size", "Chest (in)", "Length (in)"])
    expect(clothes.rows[0]).toEqual(["S", "", ""])
    expect(preset("rings").rows.flat().join("")).toBe("")
  })

  it("keeps every row as wide as the headings", () => {
    let table = addColumn(preset("rings"))
    expect(table.columns).toHaveLength(3)
    expect(table.rows.every((row) => row.length === 3)).toBe(true)
    table = removeColumn(table, 2)
    expect(table.rows.every((row) => row.length === 2)).toBe(true)
    // never fewer than two columns or one row
    expect(removeColumn(table, 1).columns).toHaveLength(2)
    expect(removeRow({ ...table, rows: [["a", "b"]] }, 0).rows).toHaveLength(1)
    expect(addRow(table).rows).toHaveLength(table.rows.length + 1)
  })

  it("drops rows left wholly empty when saving", () => {
    const table = setCell(preset("rings"), 1, 0, " 7 ")
    expect(tidy(table).rows).toEqual([["7", ""]])
  })

  it("says the one thing still needed", () => {
    const rings = preset("rings")
    expect(stillNeeded({ ...rings, title: "" })).toBe("Give it a name")
    expect(stillNeeded({ ...rings, title: "Rings", columns: ["Size", " "] })).toBe("Name every column")
    expect(stillNeeded({ ...rings, title: "Rings" })).toBe("Fill in at least one row")
    expect(stillNeeded(setCell({ ...rings, title: "Rings" }, 0, 0, "7"))).toBeNull()
  })
})
