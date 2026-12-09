import { describe, expect, it } from "vitest"
import { byBox, formLine, hasBox, problemId } from "./fields"

const twoBoxes = [
  { field: "name", message: "Fill this in" },
  { field: "items[1].quantity", message: "Each line is 1 to 100,000 pieces" },
]

describe("a refused form's problems, box by box", () => {
  it("keeps the first problem for each box", () => {
    expect(byBox([...twoBoxes, { field: "name", message: "Up to 60 letters" }])).toEqual({
      name: "Fill this in",
      "items[1].quantity": "Each line is 1 to 100,000 pieces",
    })
  })

  it("knows a row's box by its pattern", () => {
    const boxes = ["name", /^items\[\d+\]\.quantity$/]
    expect(hasBox(boxes, "items[12].quantity")).toBe(true)
    expect(hasBox(boxes, "items[1].cost_paisa")).toBe(false)
    expect(hasBox(boxes, "nam")).toBe(false)
  })

  it("keeps the whole message when the server named no box", () => {
    expect(formLine("Nothing to change", [], ["name"])).toBe("Nothing to change")
  })

  it("only points to the boxes when every one is on the screen", () => {
    expect(formLine("Invalid request: ...", twoBoxes, ["name", /^items\[\d+\]\.quantity$/])).toBe("2 boxes need fixing: see the words under each.")
    expect(formLine("Invalid request: ...", twoBoxes.slice(0, 1), ["name"])).toBe("One box needs fixing: see the words under it.")
  })

  it("keeps the whole message when a named box is not on this screen, so nothing is lost", () => {
    expect(formLine("Invalid request: name, quantity", twoBoxes, ["name"])).toBe("Invalid request: name, quantity")
  })

  it("makes ids that are safe to point at", () => {
    expect(problemId("«r1»", "items[2].quantity")).toBe("-r1-problem-items-2-quantity")
  })
})
