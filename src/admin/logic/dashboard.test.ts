import { describe, expect, it } from "vitest"
import { buckets, calendar, change, habits, rates } from "./dashboard"

/** `count` days ending on 2026-11-29 (a Sunday), each with `orders(i)` orders, oldest first. */
const days = (count: number, orders: (i: number) => number) =>
  Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 29 - (count - 1 - i))).toISOString().slice(0, 10),
    orders: orders(i),
    sales_paisa: orders(i) * 100,
    pieces: orders(i),
    website_paisa: orders(i) * 60,
    counter_paisa: orders(i) * 40,
  }))

describe("the chart's buckets", () => {
  it("end today, and sit beside the same days just before", () => {
    const got = buckets(days(14, (i) => i), 7, 1, "orders")
    expect(got.current).toEqual([7, 8, 9, 10, 11, 12, 13])
    expect(got.previous).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(got.dates.at(-1)).toEqual({ from: "2026-11-29", to: "2026-11-29" })
  })

  it("add several days together", () => {
    const got = buckets(days(12, () => 1), 6, 3, "sales_paisa")
    expect(got.current).toEqual([300, 300])
    expect(got.previous).toEqual([300, 300])
    expect(got.dates[0]).toEqual({ from: "2026-11-24", to: "2026-11-26" })
  })
})

describe("the change against the period before", () => {
  it("is a percentage", () => {
    expect(change(150, 100)).toEqual({ up: true, text: "50.0%" })
    expect(change(50, 100)).toEqual({ up: false, text: "50.0%" })
    expect(change(100, 100)).toEqual({ up: true, text: "0.0%" })
  })

  it("says so when there is nothing to compare with", () => {
    expect(change(5, 0)).toEqual({ up: true, text: "new" })
    expect(change(0, 0)).toBeNull()
  })
})

describe("the calendar of the last weeks", () => {
  it("has a column per week from Sunday, and leaves the coming days empty", () => {
    const weeks = calendar(days(182, () => 2), 26)
    expect(weeks).toHaveLength(26)
    // 29 November 2026 is a Sunday: the last week has only its first day
    expect(weeks.at(-1)?.map((day) => day?.date ?? null)).toEqual(["2026-11-29", null, null, null, null, null, null])
    expect(weeks[0]?.[0]?.date).toBe("2026-06-07")
  })

  it("counts the streak back from today, the best day and the busiest weekday", () => {
    // orders on the last three days, and a big one ten days ago (Thursday 19 November)
    const got = habits(days(30, (i) => (i >= 27 ? 1 : i === 19 ? 9 : 0)))
    expect(got.streak).toBe(3)
    expect(got.best).toEqual({ date: "2026-11-19", orders: 9 })
    expect(got.weekday).toBe("Thursdays")
    expect(got.total).toBe(12)
  })

  it("has nothing to say about a shop with no orders", () => {
    expect(habits(days(30, () => 0))).toEqual({ streak: 0, best: null, weekday: null, total: 0 })
  })
})

describe("the order rates", () => {
  const none = { pending: 0, confirmed: 0, booked: 0, in_transit: 0, delivered: 0, returned: 0, cancelled: 0 }

  it("are not known before there is anything to divide by", () => {
    const got = rates(none)
    expect(got.confirmed.percent).toBeNull()
    expect(got.delivered.percent).toBeNull()
    expect(got.cancelled.percent).toBeNull()
    expect(got.delivered.alert || got.cancelled.alert).toBe(false)
  })

  it("count the answered calls, the finished trips and every order placed", () => {
    // 10 placed: 2 still waiting, 1 cancelled on the call, 1 brought back, 3 delivered, 3 on their way
    const got = rates({ ...none, pending: 2, cancelled: 1, returned: 1, delivered: 3, in_transit: 3 })
    expect(got.confirmed).toMatchObject({ percent: 88, part: 7, whole: 8 })
    expect(got.delivered).toMatchObject({ percent: 75, part: 3, whole: 4, alert: true })
    expect(got.cancelled).toMatchObject({ percent: 20, part: 2, whole: 10, alert: false })
  })

  it("turn red past the old limits", () => {
    expect(rates({ ...none, delivered: 4, returned: 1 }).delivered.alert).toBe(false)
    expect(rates({ ...none, delivered: 79, returned: 21 }).delivered.alert).toBe(true)
    expect(rates({ ...none, delivered: 79, cancelled: 21 }).cancelled.alert).toBe(true)
  })

  it("the chart can stack the website under the counter", () => {
    const got = buckets(days(4, () => 1), 2, 1, "website_paisa")
    expect(got.current).toEqual([60, 60])
  })
})
