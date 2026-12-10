// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Textarea } from "./Textarea"

describe("Textarea", () => {
  it("is a multi-line field that can be invalid", () => {
    render(<Textarea aria-label="Delivery note" invalid rows={4} />)
    const box = screen.getByRole("textbox", { name: "Delivery note" })
    expect(box.tagName).toBe("TEXTAREA")
    expect(box).toHaveAttribute("aria-invalid", "true")
    expect(box).toHaveAttribute("rows", "4")
  })
})
