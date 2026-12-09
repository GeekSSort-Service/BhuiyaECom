import { describe, expect, it } from "vitest"
import { banglaShare, blogChecks, dhakaInput, fromDhakaInput, listKind, looksLikeHeading, otherLanguage, postState, rankHeadings, readingMinutes, realLink, styleMarks, topics, wordCount } from "./blog"

describe("a post's state", () => {
  const now = new Date("2026-11-30T10:00:00Z")
  it("is a draft until published", () => {
    expect(postState("draft", null, now)).toBe("draft")
    expect(postState("draft", "2026-01-01T00:00:00Z", now)).toBe("draft")
  })
  it("is scheduled while its date is still to come, then live", () => {
    expect(postState("published", "2026-12-01T00:00:00Z", now)).toBe("scheduled")
    expect(postState("published", "2026-11-30T09:59:00Z", now)).toBe("live")
    expect(postState("published", null, now)).toBe("live")
  })
})

describe("dates in Dhaka time", () => {
  it("shows the server's time six hours on", () => {
    expect(dhakaInput("2026-11-30T18:30:00Z")).toBe("2026-12-01T00:30")
  })
  it("sends what was typed as Dhaka time", () => {
    expect(fromDhakaInput("2026-12-01T00:30")).toBe("2026-11-30T18:30:00.000Z")
    expect(fromDhakaInput("")).toBeNull()
    expect(fromDhakaInput("tomorrow")).toBeNull()
  })
})

describe("topics and words", () => {
  it("keeps each topic once, lower case", () => {
    expect(topics(" Skin, winter ,,skin, শীত")).toEqual(["skin", "winter", "শীত"])
  })
  it("counts words and minutes as the server does", () => {
    expect(wordCount("  two   words\nthree ")).toBe(3)
    expect(readingMinutes(0)).toBe(1)
    expect(readingMinutes(299)).toBe(1)
    expect(readingMinutes(300)).toBe(2)
  })

  it("tells when the text is in the other language", () => {
    const bangla = "আমাদের দোকানে শীতের জন্য নতুন সাবান এসেছে। ".repeat(5)
    const english = "Our shop has new soap for the winter months, made by hand. ".repeat(3)
    expect(banglaShare("abc")).toBe(0)
    expect(banglaShare("আমি")).toBe(100)
    expect(banglaShare("")).toBe(0)
    expect(otherLanguage(bangla, "en")).toBe("bn")
    expect(otherLanguage(bangla, "bn")).toBeNull()
    expect(otherLanguage(english, "bn")).toBe("en")
    expect(otherLanguage(english, "en")).toBeNull()
    // too short to tell
    expect(otherLanguage("আমি ভালো আছি", "en")).toBeNull()
  })

  it("counts what is ready before publishing", () => {
    const empty = { words: 0, headings: 0, longestParagraph: 0, pictures: 0, undescribed: 0 }
    const none = blogChecks({ title: "", excerpt: "", cover: "", tags: 0, lang: "en", text: "" }, empty)
    expect(none).toHaveLength(9)
    // nothing written yet: only "pictures described" and "the language matches" hold
    expect(none.filter((c) => c.ok).map((c) => c.key)).toEqual(["pictures", "language"])

    const text = "word ".repeat(320)
    const ready = blogChecks(
      { title: "How to keep skin soft in winter", excerpt: "x".repeat(120), cover: "/uploads/a.jpg", tags: 3, lang: "en", text },
      { words: 320, headings: 2, longestParagraph: 90, pictures: 1, undescribed: 0 },
    )
    expect(ready.every((c) => c.ok)).toBe(true)

    const weak = blogChecks(
      { title: "Winter skin", excerpt: "x".repeat(60), cover: "", tags: 1, lang: "en", text },
      { words: 320, headings: 1, longestParagraph: 140, pictures: 2, undescribed: 1 },
    )
    expect(weak.filter((c) => !c.ok).map((c) => c.key)).toEqual(["cover", "excerpt", "headings", "paragraphs", "pictures", "topics"])
  })

  it("reads bold and italic from pasted styles", () => {
    expect(styleMarks("font-weight:700;color:#000")).toEqual({ bold: true, italic: false, notBold: false })
    expect(styleMarks("font-weight: bold; font-style: italic")).toEqual({ bold: true, italic: true, notBold: false })
    // Google Docs' wrapper around the whole paste
    expect(styleMarks("font-weight:normal;")).toEqual({ bold: false, italic: false, notBold: true })
    expect(styleMarks("font-weight:400")).toEqual({ bold: false, italic: false, notBold: true })
    expect(styleMarks("")).toEqual({ bold: false, italic: false, notBold: false })
  })

  it("ranks pasted headings onto heading and sub-heading", () => {
    expect([...rankHeadings([1, 2, 2, 3])]).toEqual([
      [1, 2],
      [2, 3],
      [3, 3],
    ])
    expect([...rankHeadings([3, 2])]).toEqual([
      [2, 2],
      [3, 3],
    ])
    expect(rankHeadings([]).size).toBe(0)
  })

  it("makes a short bold line a heading, never a sentence", () => {
    expect(looksLikeHeading("Why winter dries the skin", true)).toBe(true)
    expect(looksLikeHeading("Why winter dries the skin", false)).toBe(false)
    expect(looksLikeHeading("This is a sentence.", true)).toBe(false)
    expect(looksLikeHeading("শীতে ত্বক কেন শুকায়", true)).toBe(true)
    expect(looksLikeHeading("x".repeat(81), true)).toBe(false)
  })

  it("keeps the real address of a pasted link", () => {
    expect(realLink("https://www.google.com/url?q=https://example.test/a&sa=D&ust=1")).toBe("https://example.test/a")
    expect(realLink("/products/soap")).toBe("/products/soap")
    expect(realLink("mailto:shop@example.test")).toBe("mailto:shop@example.test")
    expect(realLink("javascript:alert(1)")).toBeNull()
    expect(realLink("//elsewhere.test")).toBeNull()
    expect(realLink("file:///C:/doc.html")).toBeNull()
  })

  it("sees Word's lists written as lines", () => {
    expect(listKind("·  Milk")).toBe("ul")
    expect(listKind("• Milk")).toBe("ul")
    expect(listKind("1. Milk")).toBe("ol")
    expect(listKind("১. দুধ")).toBe("ol")
    expect(listKind("2026 was a good year")).toBeNull()
    expect(listKind("Milk")).toBeNull()
  })
})
