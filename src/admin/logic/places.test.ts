import { describe, expect, it } from "vitest"
import { ELSEWHERE, PAGE, PLACES, isGone, pictureHint, spotOf, type Place } from "./places"

describe("the places a banner can go", () => {
  it("draws every place that shows exactly once, and the old names at their spot", () => {
    const drawn = PAGE.flatMap((item) => ("spot" in item ? [item.spot] : []))
    expect(new Set(drawn).size).toBe(drawn.length)
    const all = Object.keys(PLACES) as Place[]
    // the server's whole list (19 places), each either drawn, elsewhere, another name of a drawn one, or gone
    expect(all).toHaveLength(19)
    for (const place of all) {
      const placed = drawn.includes(place) || ELSEWHERE.includes(place) || isGone(place) || drawn.includes(spotOf(place))
      expect(placed, place).toBe(true)
    }
    expect(spotOf("after_trending")).toBe("after_best_sellers")
    expect(isGone("after_reviews")).toBe(true)
    expect(isGone("after_hero")).toBe(false)
  })

  it("says what size of picture fits, and offers a phone picture only where one shows", () => {
    expect(pictureHint("after_hero")).toBe("A wide picture works best: make it about 1600 wide and 400 tall.")
    expect(pictureHint("deals")).toBe("A square picture works best: make it about 800 wide and 800 tall.")
    expect(pictureHint("pill")).toBe("")
    expect((Object.keys(PLACES) as Place[]).filter((p) => PLACES[p].phone).sort()).toEqual(
      ["after_best_sellers", "after_blog", "after_categories", "after_faq", "after_hero", "after_new_arrivals", "after_shelves", "after_trending", "after_why", "brands"],
    )
  })
})
