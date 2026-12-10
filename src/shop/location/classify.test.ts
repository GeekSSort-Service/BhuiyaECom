import { describe, expect, it } from "vitest"
import { classifyPosition, MAX_ACCURACY_M, PORT_MORESBY } from "./classify"

const at = (latitude: number, longitude: number, accuracy = 50) => classifyPosition({ latitude, longitude, accuracy })
const { south, north, west, east } = PORT_MORESBY

describe("classifyPosition", () => {
  it.each([
    ["Town", -9.478, 147.15],
    ["Boroko", -9.466, 147.198],
    ["Waigani", -9.429, 147.18],
    ["Gerehu", -9.39, 147.125],
    ["Jacksons airport", -9.443, 147.22],
    ["9 Mile", -9.398, 147.245],
  ])("puts %s in Port Moresby", (_name, latitude, longitude) => {
    expect(at(latitude, longitude)).toBe("pom")
  })

  it("counts the edges and corners of the box as Port Moresby", () => {
    for (const latitude of [south, north]) for (const longitude of [west, east]) expect(at(latitude, longitude)).toBe("pom")
  })

  it("puts a point just past each edge in the rest of PNG", () => {
    const d = 0.001
    expect(at(south - d, 147.2)).toBe("png")
    expect(at(north + d, 147.2)).toBe("png")
    expect(at(-9.45, west - d)).toBe("png")
    expect(at(-9.45, east + d)).toBe("png")
  })

  it.each([
    ["Lae", -6.73, 147.0],
    ["Mount Hagen", -5.86, 144.23],
    ["Madang", -5.22, 145.79],
    ["Wewak", -3.55, 143.63],
    ["Vanimo", -2.68, 141.3],
    ["Tabubil", -5.28, 141.23],
    ["Daru", -9.08, 143.21],
    ["Alotau", -10.31, 150.45],
    ["Misima", -10.68, 152.8],
    ["Lorengau", -2.02, 147.27],
    ["Kavieng", -2.57, 150.8],
    ["Kokopo", -4.35, 152.27],
    ["Buka", -5.43, 154.67],
    ["Arawa", -6.23, 155.57],
    ["Sogeri, just outside the city", -9.42, 147.43],
  ])("puts %s in the rest of PNG", (_name, latitude, longitude) => {
    expect(at(latitude, longitude)).toBe("png")
  })

  it.each([
    ["Jayapura", -2.53, 140.7],
    ["Merauke", -8.49, 140.4],
    ["Thursday Island", -10.58, 142.22],
    ["Cairns", -16.92, 145.77],
    ["Gizo", -8.1, 156.84],
    ["Honiara", -9.43, 159.95],
    ["Dhaka", 23.8, 90.4],
    ["the same latitude north of the equator", 9.47, 147.15],
  ])("says %s is outside Papua New Guinea", (_name, latitude, longitude) => {
    expect(at(latitude, longitude)).toBe("outside")
  })

  it("will not guess from a position that is too rough, wherever it points", () => {
    expect(at(-9.47, 147.15, MAX_ACCURACY_M)).toBe("pom")
    expect(at(-9.47, 147.15, MAX_ACCURACY_M + 1)).toBe("inaccurate")
    expect(at(23.8, 90.4, 500_000)).toBe("inaccurate")
  })

  it("treats numbers that are not numbers as too rough", () => {
    expect(at(Number.NaN, 147.15)).toBe("inaccurate")
    expect(at(-9.47, 147.15, Number.NaN)).toBe("inaccurate")
  })
})
