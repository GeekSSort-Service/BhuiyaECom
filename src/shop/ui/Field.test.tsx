// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Field } from "./Field"
import { TextInput } from "./TextInput"

describe("Field", () => {
  it("names its control by the label (a click on the words reaches the field)", () => {
    render(<Field label="Phone number">{(field) => <TextInput {...field} name="phone" />}</Field>)
    const input = screen.getByRole("textbox", { name: "Phone number" })
    expect(input).toHaveAttribute("name", "phone")
    expect(input).not.toHaveAccessibleDescription()
    expect(input).not.toHaveAttribute("aria-invalid")
  })

  it("ties the hint to the control as its description", () => {
    render(<Field label="Phone number" hint="We call this number before we deliver.">{(field) => <TextInput {...field} />}</Field>)
    expect(screen.getByRole("textbox", { name: "Phone number" })).toHaveAccessibleDescription("We call this number before we deliver.")
  })

  it("shows an error in words with an icon, marks the control invalid and reads the error after the hint", () => {
    render(
      <Field label="Phone number" hint="We call this number before we deliver." error="Enter a phone number">
        {(field) => <TextInput {...field} />}
      </Field>,
    )
    const input = screen.getByRole("textbox", { name: "Phone number" })
    expect(input).toHaveAttribute("aria-invalid", "true")
    expect(input).toHaveAccessibleDescription("We call this number before we deliver. Error: Enter a phone number")
    const message = screen.getByText("Enter a phone number").closest("[aria-live]")
    expect(message?.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("keeps the error box on the page while it is empty, so a new error is read out when it appears", () => {
    const { container, rerender } = render(<Field label="Name">{(field) => <TextInput {...field} />}</Field>)
    const box = container.querySelector('[aria-live="polite"]')
    expect(box).toBeEmptyDOMElement()
    rerender(<Field label="Name" error="Enter your name">{(field) => <TextInput {...field} />}</Field>)
    expect(container.querySelector('[aria-live="polite"]')).toBe(box)
    expect(box).toHaveTextContent("Enter your name")
  })

  it("marks a required field in words (hidden from screen readers, which say 'required' from the attribute)", () => {
    render(<Field label="Name" required>{(field) => <TextInput {...field} />}</Field>)
    const input = screen.getByRole("textbox", { name: "Name" })
    expect(input).toBeRequired()
    expect(screen.getByText("Required")).toHaveAttribute("aria-hidden", "true")
  })

  it("says 'optional' as part of the label for an optional field", () => {
    render(<Field label="Landmark" optional>{(field) => <TextInput {...field} />}</Field>)
    const input = screen.getByRole("textbox", { name: "Landmark (optional)" })
    expect(input).not.toBeRequired()
  })

  it("uses the id it is given, so a page can link to the field", () => {
    render(<Field label="Name" id="checkout-name">{(field) => <TextInput {...field} />}</Field>)
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveAttribute("id", "checkout-name")
  })
})
