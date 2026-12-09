// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { RadioGroup } from "./RadioGroup"

const options = [
  { value: "standard", label: "Standard delivery", hint: "Tomorrow, any time" },
  { value: "slot", label: "Choose a time" },
  { value: "pickup", label: "Pick up at the shop", disabled: true },
]

describe("RadioGroup", () => {
  it("is a named group of real radio buttons sharing one name", () => {
    render(<RadioGroup legend="Delivery" name="delivery" options={options} />)
    expect(screen.getByRole("group", { name: "Delivery" })).toBeInTheDocument()
    const radios = screen.getAllByRole("radio")
    expect(radios).toHaveLength(3)
    for (const radio of radios) expect(radio).toHaveAttribute("name", "delivery")
    expect(screen.getByRole("radio", { name: "Standard delivery" })).toHaveAccessibleDescription("Tomorrow, any time")
  })

  it("picks one with a click anywhere on the card, and a disabled option cannot be picked", async () => {
    render(<RadioGroup legend="Delivery" name="delivery" options={options} defaultValue="standard" />)
    expect(screen.getByRole("radio", { name: "Standard delivery" })).toBeChecked()
    await userEvent.click(screen.getByText("Choose a time"))
    expect(screen.getByRole("radio", { name: "Choose a time" })).toBeChecked()
    expect(screen.getByRole("radio", { name: "Standard delivery" })).not.toBeChecked()
    expect(screen.getByRole("radio", { name: "Pick up at the shop" })).toBeDisabled()
  })

  it("moves between options with the arrow keys (the browser's own radio behaviour)", async () => {
    render(<RadioGroup legend="Delivery" name="delivery" options={options.slice(0, 2)} defaultValue="standard" />)
    screen.getByRole("radio", { name: "Standard delivery" }).focus()
    await userEvent.keyboard("{ArrowDown}")
    expect(screen.getByRole("radio", { name: "Choose a time" })).toBeChecked()
  })

  it("can be held by the caller", async () => {
    const onChange = vi.fn()
    render(<RadioGroup legend="Delivery" name="delivery" options={options} value="standard" onChange={onChange} />)
    await userEvent.click(screen.getByRole("radio", { name: "Choose a time" }))
    expect(onChange).toHaveBeenCalledWith("slot")
  })

  it("shows its own error in words and reads it with the group", () => {
    render(<RadioGroup legend="Delivery" name="delivery" options={options} hint="Pick one." error="Choose how you want your order" required />)
    const group = screen.getByRole("group", { name: "Delivery" })
    expect(group).toHaveAccessibleDescription("Pick one. Error: Choose how you want your order")
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeRequired()
    expect(group.querySelector('[aria-live="polite"] svg')).toHaveAttribute("aria-hidden", "true")
  })
})
