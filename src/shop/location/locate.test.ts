// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { alreadyAllowed, locate } from "./locate"

const stubSecure = (secure: boolean) => vi.stubGlobal("isSecureContext", secure)
const stubNavigator = (value: object) => vi.stubGlobal("navigator", value)
const answers = (coords: { latitude: number; longitude: number; accuracy: number }) => ({
  getCurrentPosition: vi.fn((ok: PositionCallback) => ok({ coords } as GeolocationPosition)),
})
const fails = (code: number) => ({
  getCurrentPosition: vi.fn((_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code } as GeolocationPositionError)),
})

afterEach(() => vi.unstubAllGlobals())

describe("locate", () => {
  it("turns the position into an area, with a time limit on the browser", async () => {
    stubSecure(true)
    const geolocation = answers({ latitude: -9.47, longitude: 147.15, accuracy: 30 })
    stubNavigator({ geolocation })
    await expect(locate()).resolves.toBe("pom")
    expect(geolocation.getCurrentPosition.mock.calls[0]).toHaveLength(3)
    expect((geolocation.getCurrentPosition.mock.calls[0] as unknown[])[2]).toMatchObject({ timeout: expect.any(Number) })
  })

  it.each([
    [1, "denied"],
    [2, "unavailable"],
    [3, "timeout"],
  ])("names the browser's error %i as %s", async (code, answer) => {
    stubSecure(true)
    stubNavigator({ geolocation: fails(code) })
    await expect(locate()).resolves.toBe(answer)
  })

  it("does not ask on an insecure page", async () => {
    stubSecure(false)
    const geolocation = answers({ latitude: -9.47, longitude: 147.15, accuracy: 30 })
    stubNavigator({ geolocation })
    await expect(locate()).resolves.toBe("insecure")
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled()
  })

  it("is unavailable in a browser without geolocation", async () => {
    stubSecure(true)
    stubNavigator({})
    await expect(locate()).resolves.toBe("unavailable")
  })

  it("is unavailable when the browser throws instead of answering", async () => {
    stubSecure(true)
    stubNavigator({
      geolocation: {
        getCurrentPosition: () => {
          throw new Error("blocked")
        },
      },
    })
    await expect(locate()).resolves.toBe("unavailable")
  })
})

describe("alreadyAllowed", () => {
  it.each([
    ["granted", true],
    ["prompt", false],
    ["denied", false],
  ])("a permission that is %s gives %s", async (state, answer) => {
    stubNavigator({ permissions: { query: async () => ({ state }) } })
    await expect(alreadyAllowed()).resolves.toBe(answer)
  })

  it("is no when the browser cannot say", async () => {
    stubNavigator({})
    await expect(alreadyAllowed()).resolves.toBe(false)
    stubNavigator({ permissions: { query: async () => Promise.reject(new TypeError("unknown name")) } })
    await expect(alreadyAllowed()).resolves.toBe(false)
  })
})
