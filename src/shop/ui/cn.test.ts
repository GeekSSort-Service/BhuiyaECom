import { describe, expect, it } from "vitest"
import { cn } from "./cn"

describe("cn", () => {
  it("joins class names and drops empty ones", () => {
    expect(cn("a", false, null, undefined, "b")).toBe("a b")
  })

  it("lets a caller's class win over the component's for the same thing", () => {
    expect(cn("bg-brand px-5", "bg-card")).toBe("px-5 bg-card")
  })

  it("knows the shop's own theme names (the pill radius, the warm shadows), not only Tailwind's", () => {
    expect(cn("rounded-pill", "rounded-lg")).toBe("rounded-lg")
    expect(cn("shadow-card", "shadow-raised")).toBe("shadow-raised")
  })

  it("keeps a text colour and a text size apart (both start with text-)", () => {
    expect(cn("text-ink", "text-sm")).toBe("text-ink text-sm")
  })
})
