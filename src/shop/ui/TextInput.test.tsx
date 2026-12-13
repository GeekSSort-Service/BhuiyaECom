// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { TextInput } from "./TextInput"

describe("TextInput", () => {
  it("is a text field that passes the phone hints through (keypad, autofill, the Enter key's label)", () => {
    render(<TextInput aria-label="Phone" inputMode="tel" autoComplete="tel" enterKeyHint="next" type="tel" />)
    const input = screen.getByRole("textbox", { name: "Phone" })
    expect(input).toHaveAttribute("type", "tel")
    expect(input).toHaveAttribute("inputmode", "tel")
    expect(input).toHaveAttribute("autocomplete", "tel")
    expect(input).toHaveAttribute("enterkeyhint", "next")
  })

  it("is plain text unless told otherwise", () => {
    render(<TextInput aria-label="Name" />)
    expect(screen.getByRole("textbox")).toHaveAttribute("type", "text")
  })

  it("says it is invalid only when it is", () => {
    const { rerender } = render(<TextInput aria-label="Name" />)
    expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid")
    rerender(<TextInput aria-label="Name" invalid />)
    expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true")
  })

  it("is at least 16 px so a phone does not zoom in, and 44 px tall", () => {
    render(<TextInput aria-label="Name" />)
    expect(screen.getByRole("textbox").className).toMatch(/\btext-base\b/)
    expect(screen.getByRole("textbox").className).toMatch(/\bmin-h-11\b/)
  })

  it("can be typed into, and not when read-only or disabled", async () => {
    const { rerender } = render(<TextInput aria-label="Name" />)
    await userEvent.type(screen.getByRole("textbox"), "Mere")
    expect(screen.getByRole("textbox")).toHaveValue("Mere")
    rerender(<TextInput aria-label="Name" readOnly value="Kila" />)
    await userEvent.type(screen.getByRole("textbox"), "x")
    expect(screen.getByRole("textbox")).toHaveValue("Kila")
    rerender(<TextInput aria-label="Name" disabled />)
    expect(screen.getByRole("textbox")).toBeDisabled()
  })
})
