import { describe, expect, it } from "vitest"
import { splitName } from "./name"

describe("splitName (one Full name field; the API wants first_name and last_name)", () => {
  it("takes the first word as the first name and the rest as the last name", () => {
    expect(splitName("Mere Kila")).toEqual({ first: "Mere", last: "Kila" })
    expect(splitName("John Kapi Natto")).toEqual({ first: "John", last: "Kapi Natto" })
  })

  it("keeps a one-word name whole, with an empty last name", () => {
    expect(splitName("Kila")).toEqual({ first: "Kila", last: "" })
  })

  it("ignores extra spaces, tabs and line breaks", () => {
    expect(splitName("  Mere \t  Kila\n")).toEqual({ first: "Mere", last: "Kila" })
    expect(splitName("   ")).toEqual({ first: "", last: "" })
  })

  it("keeps letters from any alphabet and punctuation in names as typed", () => {
    expect(splitName("Siosaia Tu'ipulotu-Fifita")).toEqual({ first: "Siosaia", last: "Tu'ipulotu-Fifita" })
    expect(splitName("José Ñúñez")).toEqual({ first: "José", last: "Ñúñez" })
  })
})
