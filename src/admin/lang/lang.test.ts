import { readdirSync } from "node:fs"
import { afterEach, describe, expect, it } from "vitest"
import { takaPrinted, takaShown } from "../logic/money"
import { dictionaries, digits, fill, getLang, known, num, setLang, t, untranslated, when, words } from "."

// every source file of the admin, as text, to see that each English key is really used somewhere
const sources = import.meta.glob<string>(["../**/*.{ts,tsx}", "!./bn/**", "!../**/*.test.ts", "!../api-types.ts"], { query: "?raw", import: "default", eager: true })
const everything = Object.values(sources).join("\n")
const quoted = (key: string) => [`"${key}"`, `'${key}'`, `\`${key}\``].some((form) => everything.includes(form))

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => setLang("en"))

describe("the files of words", () => {
  const areas = dictionaries()

  it("are all listed in bn/index.ts", () => {
    const onDisk = readdirSync(new URL("./bn", import.meta.url))
      .filter((f) => f.endsWith(".ts") && f !== "index.ts" && !f.endsWith(".test.ts"))
      .map((f) => f.slice(0, -3))
      .sort()
    expect(Object.keys(areas).sort()).toEqual(onDisk)
  })

  it("are found on their own, common among them", () => {
    expect(Object.keys(areas)).toContain("common")
    expect(Object.keys(areas).length).toBeGreaterThan(1)
  })

  for (const [area, dict] of Object.entries(areas)) {
    it(`${area}: every Bangla is a string with the same placeholders as its English`, () => {
      for (const [english, bangla] of Object.entries(dict)) {
        expect(typeof bangla, english).toBe("string")
        expect(bangla.trim(), english).not.toBe("")
        expect(english.trim(), `${area}: a key with spaces around it`).toBe(english)
        expect(placeholders(bangla), `${area}: "${english}"`).toEqual(placeholders(english))
      }
    })

    // the server's messages are not in these sources
    if (area !== "server")
      it(`${area}: every English text is used somewhere in the screens`, () => {
        const unused = Object.keys(dict).filter((english) => !quoted(english))
        expect(unused, `${area}: no screen says these any more`).toEqual([])
      })
  }
})

describe("t", () => {
  it("is English as written, with the placeholders filled", () => {
    expect(getLang()).toBe("en")
    expect(t("Orders")).toBe("Orders")
    expect(t("{n} orders waiting", { n: 3 })).toBe("3 orders waiting")
    expect(t.count(1, "{n} order", "{n} orders")).toBe("1 order")
    expect(t.count(5, "{n} order", "{n} orders")).toBe("5 orders")
  })

  it("speaks Bangla when the shop chose it, with Bangla digits", () => {
    setLang("bn")
    expect(t("Orders")).toBe("অর্ডার")
    expect(t("Sign out")).toBe(dictionaries().common?.["Sign out"])
    expect(num(2026)).toBe("২০২৬")
    expect(digits("3–5 days")).toBe("৩–৫ days")
    expect(fill("{n} of {all}", { n: 3, all: "#1024" })).toBe("৩ of #1024")
  })

  it("falls back to English for a text with no Bangla, and remembers it", () => {
    setLang("bn")
    expect(t("A sentence nobody has translated, {n}", { n: 7 })).toBe("A sentence nobody has translated, ৭")
    expect(untranslated()).toContain("A sentence nobody has translated, {n}")
    // a whole message from the server: Bangla when known, else as it came, and not counted
    expect(known("Nobody wrote this down")).toBe("Nobody wrote this down")
    expect(untranslated()).not.toContain("Nobody wrote this down")
  })

  it("leaves a placeholder that has no value", () => {
    expect(t("{n} orders waiting")).toBe("{n} orders waiting")
  })

  it("lets a screen's own file win over common, and finds common words from any screen", () => {
    setLang("bn")
    const own = Object.entries(dictionaries()).find(([area, dict]) => area !== "common" && Object.keys(dict).some((k) => dictionaries().common?.[k] !== undefined && dictionaries().common?.[k] !== dict[k]))
    if (own) {
      const [area, dict] = own
      const english = Object.keys(dict).find((k) => dictionaries().common?.[k] !== undefined && dictionaries().common?.[k] !== dict[k]) ?? ""
      expect(words(area)(english)).toBe(dict[english])
      expect(t(english)).toBe(dictionaries().common?.[english])
    }
    expect(words("a-screen-with-no-file")("Sign out")).toBe(dictionaries().common?.["Sign out"])
  })

  it("puts pieces of the page into a sentence", () => {
    const pieces = t.node("Signed in until {time}, Dhaka time.", { time: "X" }) as { props: { children: unknown } }[]
    expect(pieces.map((piece) => piece.props.children)).toEqual(["Signed in until ", "X", ", Dhaka time."])
  })
})

describe("money and dates", () => {
  it("shows amounts in the screen's digits, and printouts always in Western ones", () => {
    expect(takaShown(10_264_000)).toBe("৳1,02,640")
    setLang("bn")
    expect(takaShown(10_264_000)).toBe("৳১,০২,৬৪০")
    expect(takaShown(-1_999)).toBe("-৳১৯.৯৯")
    expect(takaPrinted(10_264_000)).toBe("৳1,02,640")
  })

  it("names the month in Bangla", () => {
    const at = "2026-11-30T06:00:00Z"
    expect(when(at, { day: "numeric", month: "long" })).toContain("November")
    setLang("bn")
    const bangla = when(at, { day: "numeric", month: "long" })
    expect(bangla).toContain("নভেম্বর")
    expect(bangla).toContain("৩০")
  })
})
