// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { Announcer, AnnouncerProvider } from "@/shop/ui/Announcer"
import { BagProvider, useBag, type BagActions } from "./BagProvider"
import { EMPTY_BAG } from "./mapper"
import type { Bag, BagResult } from "./types"

const bagOf = (count: number): Bag => ({ ...EMPTY_BAG, id: "cart_x", count, totalMinor: count * 500, currencyCode: "xyz" })
const ok = (count: number): BagResult => ({ ok: true, bag: bagOf(count) })

/** A recorder with answers queued, and a gate so a test can hold a call open. */
function actions(answers: Array<BagResult | Error>) {
  const calls: unknown[][] = []
  const gates: Array<() => void> = []
  const next = (name: string) => async (...args: unknown[]) => {
    calls.push([name, ...args])
    const answer = answers.shift() ?? ok(0)
    if (answer instanceof Error) throw answer
    return answer
  }
  const held = (name: string) => async (...args: unknown[]) => {
    calls.push([name, ...args])
    await new Promise<void>((release) => gates.push(release))
    const answer = answers.shift() ?? ok(0)
    if (answer instanceof Error) throw answer
    return answer
  }
  const api: BagActions = { add: next("add"), setQuantity: next("setQuantity"), remove: next("remove") }
  return { api, calls, gates, held }
}

function Probe({ name = "Rice" }: { name?: string }) {
  const { bag, busy, error, add, setQuantity, remove } = useBag()
  return (
    <div>
      <p data-testid="count">{bag.count}</p>
      <p data-testid="busy">{String(busy)}</p>
      <p role="alert">{error}</p>
      <button onClick={() => add("variant_1", 1, name)}>add</button>
      <button onClick={() => setQuantity("line_1", 3, name)}>set</button>
      <button onClick={() => remove("line_1", name)}>remove</button>
    </div>
  )
}
const view = (api: BagActions, initial = bagOf(1)) =>
  render(
    <AnnouncerProvider>
      <Announcer />
      <BagProvider initial={initial} actions={api}>
        <Probe />
      </BagProvider>
    </AnnouncerProvider>,
  )
const live = () => screen.getByRole("status")

describe("BagProvider", () => {
  it("starts from the bag the server rendered", () => {
    view(actions([]).api, bagOf(4))
    expect(screen.getByTestId("count")).toHaveTextContent("4")
  })

  it("adds, shows the new bag, and says so politely", async () => {
    const { api, calls } = actions([ok(2)])
    view(api)
    await userEvent.click(screen.getByText("add"))
    expect(calls).toEqual([["add", "variant_1", 1]])
    expect(screen.getByTestId("count")).toHaveTextContent("2")
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(live()).toHaveTextContent("Added Rice to your bag")
  })

  it("is busy while a call is open, and not afterwards", async () => {
    const h = actions([])
    const api: BagActions = { ...h.api, add: h.held("add") }
    view(api)
    await userEvent.click(screen.getByText("add"))
    expect(screen.getByTestId("busy")).toHaveTextContent("true")
    await act(async () => { h.gates[0]() })
    expect(screen.getByTestId("busy")).toHaveTextContent("false")
  })

  it("runs one change at a time, in the order they were made (so quick taps cannot cross)", async () => {
    const h = actions([ok(2), ok(3)])
    const order: string[] = []
    const api: BagActions = {
      ...h.api,
      add: async (...a) => { order.push("add start"); const r = await h.held("add")(...a); order.push("add end"); return r },
      setQuantity: async (...a) => { order.push("set start"); return h.api.setQuantity(...a) },
    }
    view(api)
    await userEvent.click(screen.getByText("add"))
    await userEvent.click(screen.getByText("set"))
    expect(order).toEqual(["add start"]) // the second waits
    await act(async () => { h.gates[0]() })
    expect(order).toEqual(["add start", "add end", "set start"])
    expect(screen.getByTestId("count")).toHaveTextContent("3")
  })

  it("shows the server's refusal in plain words, keeps the bag it was given back, and announces it", async () => {
    const { api } = actions([{ ok: false, error: "out_of_stock", message: "x", bag: bagOf(1) }])
    view(api)
    await userEvent.click(screen.getByText("add"))
    expect(screen.getByRole("alert")).toHaveTextContent("Sorry, an item in your bag is out of stock.")
    expect(screen.getByTestId("count")).toHaveTextContent("1")
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(live()).toHaveTextContent("out of stock")
  })

  it("treats a call that throws (the connection dropped) as 'the shop is having trouble', and keeps the bag", async () => {
    const { api } = actions([new Error("network")])
    view(api, bagOf(2))
    await userEvent.click(screen.getByText("add"))
    expect(screen.getByRole("alert")).toHaveTextContent("The shop is having trouble right now.")
    expect(screen.getByTestId("count")).toHaveTextContent("2")
    expect(screen.getByTestId("busy")).toHaveTextContent("false")
  })

  it("clears the old message when the next change works", async () => {
    const { api } = actions([{ ok: false, error: "unavailable", message: "x" }, ok(2)])
    view(api)
    await userEvent.click(screen.getByText("add"))
    expect(screen.getByRole("alert")).not.toBeEmptyDOMElement()
    await userEvent.click(screen.getByText("add"))
    expect(screen.getByRole("alert")).toBeEmptyDOMElement()
  })

  it("sets a quantity and removes a line", async () => {
    const { api, calls } = actions([ok(3), ok(0)])
    view(api)
    await userEvent.click(screen.getByText("set"))
    await userEvent.click(screen.getByText("remove"))
    expect(calls).toEqual([["setQuantity", "line_1", 3], ["remove", "line_1"]])
    expect(screen.getByTestId("count")).toHaveTextContent("0")
  })

  it("useBag outside a provider is a mistake that says so", () => {
    const spy = console.error
    console.error = () => {}
    expect(() => render(<Probe />)).toThrow(/BagProvider/)
    console.error = spy
  })
})
