// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { Checkbox } from "./Checkbox"

describe("Checkbox", () => {
  it("is a real checkbox named by its label, with the hint as its description", () => {
    render(<Checkbox name="sms" label="Send me order updates by SMS" hint="One message when it leaves the shop." />)
    const box = screen.getByRole("checkbox", { name: "Send me order updates by SMS" })
    expect(box).toHaveAttribute("name", "sms")
    expect(box).toHaveAccessibleDescription("One message when it leaves the shop.")
  })

  it("ticks with a click on the words or a space on the box", async () => {
    render(<Checkbox label="Leave at the door" />)
    const box = screen.getByRole("checkbox")
    await userEvent.click(screen.getByText("Leave at the door"))
    expect(box).toBeChecked()
    box.focus()
    await userEvent.keyboard(" ")
    expect(box).not.toBeChecked()
  })

  it("draws the tick (hidden from screen readers) so the state is a shape, not only a colour", () => {
    const { container } = render(<Checkbox label="Leave at the door" defaultChecked />)
    expect(screen.getByRole("checkbox")).toBeChecked()
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("shows an error in words, marks the box invalid and reads the error", () => {
    render(<Checkbox label="I agree to the delivery terms" error="Tick this box to go on" required />)
    const box = screen.getByRole("checkbox", { name: "I agree to the delivery terms" })
    expect(box).toHaveAttribute("aria-invalid", "true")
    expect(box).toBeRequired()
    expect(box).toHaveAccessibleDescription("Error: Tick this box to go on")
  })

  it("can be switched off", () => {
    render(<Checkbox label="Gift wrap" disabled />)
    expect(screen.getByRole("checkbox", { name: "Gift wrap" })).toBeDisabled()
  })
})
