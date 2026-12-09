import { describe, expect, it } from "vitest"
import { latestOnly } from "./saver"

/** A save that finishes only when told to. */
function held() {
  const sent: string[] = []
  const waiting: ((fail?: string) => void)[] = []
  const save = (value: string) =>
    new Promise<void>((done, refuse) => {
      sent.push(value)
      waiting.push((fail) => (fail ? refuse(new Error(fail)) : done()))
    })
  const finish = async (fail?: string) => {
    waiting.shift()?.(fail)
    await new Promise((r) => setTimeout(r, 0))
  }
  return { sent, save, finish }
}

describe("saving a box that is pressed faster than the server answers", () => {
  it("sends the first, then only the newest of what came meanwhile", async () => {
    const server = held()
    const push = latestOnly(server.save, () => {})
    push("41")
    push("42")
    push("43")
    expect(server.sent).toEqual(["41"])
    expect(push.busy()).toBe(true)
    await server.finish()
    expect(server.sent).toEqual(["41", "43"])
    await server.finish()
    expect(push.busy()).toBe(false)
  })

  it("does not send the same value again", async () => {
    const server = held()
    const push = latestOnly(server.save, () => {})
    push("5")
    push("5")
    await server.finish()
    expect(server.sent).toEqual(["5"])
  })

  it("tells what was refused and drops what waited behind it", async () => {
    const server = held()
    const refused: string[] = []
    const push = latestOnly(server.save, (problem) => refused.push(problem.message))
    push("1")
    push("0")
    await server.finish("held for orders")
    expect(refused).toEqual(["held for orders"])
    expect(server.sent).toEqual(["1"])
    expect(push.busy()).toBe(false)
  })
})
