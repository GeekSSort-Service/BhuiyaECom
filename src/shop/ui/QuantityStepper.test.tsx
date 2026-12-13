// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { QuantityStepper } from "./QuantityStepper"

const setup = (over: Partial<Parameters<typeof QuantityStepper>[0]> = {}) => {
  const onChange = vi.fn()
  const view = render(<QuantityStepper value={2} max={10} label="Rice" onChange={onChange} {...over} />)
  return { onChange, ...view }
}
const field = () => screen.getByRole("textbox", { name: "Quantity of Rice" })

describe("QuantityStepper", () => {
  it("is a named group: one less, the number as a real field, one more", () => {
    setup()
    expect(screen.getByRole("group", { name: "Quantity of Rice" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "One less Rice" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "One more Rice" })).toBeInTheDocument()
    expect(field()).toHaveValue("2")
    expect(field()).toHaveAttribute("inputmode", "numeric")
    expect(field()).toHaveAttribute("pattern", "[0-9]*")
  })

  it("asks for one more or one less (the caller holds the number and debounces the bag)", async () => {
    const { onChange } = setup()
    await userEvent.click(screen.getByRole("button", { name: "One more Rice" }))
    await userEvent.click(screen.getByRole("button", { name: "One less Rice" }))
    expect(onChange.mock.calls).toEqual([[3], [1]])
  })

  it("goes no lower than the minimum: the button stays focusable but does nothing", async () => {
    const { onChange } = setup({ value: 1 })
    const less = screen.getByRole("button", { name: "One less Rice" })
    expect(less).toHaveAttribute("aria-disabled", "true")
    expect(less).not.toBeDisabled()
    await userEvent.click(less)
    expect(onChange).not.toHaveBeenCalled()
  })

  it("turns the minus into a remove button at one when zero is allowed", async () => {
    const { onChange } = setup({ value: 1, min: 0 })
    expect(screen.queryByRole("button", { name: "One less Rice" })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Remove Rice from your bag" }))
    expect(onChange).toHaveBeenCalledWith(0)
  })

  it("goes no higher than the maximum and then says how many are left, in a polite live region that was there before", async () => {
    const { onChange, rerender } = setup({ value: 9 })
    const hint = document.querySelector(".qty-hint")
    expect(hint).toHaveAttribute("aria-live", "polite")
    expect(hint).toBeEmptyDOMElement()
    rerender(<QuantityStepper value={10} max={10} label="Rice" onChange={onChange} />)
    expect(hint).toHaveTextContent("Only 10 left")
    expect(field()).toHaveAccessibleDescription("Only 10 left")
    const more = screen.getByRole("button", { name: "One more Rice" })
    expect(more).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(more)
    expect(onChange).not.toHaveBeenCalled()
  })

  it("takes a typed number, ignores anything that is not a digit, and keeps it inside the limits", async () => {
    const { onChange } = setup()
    await userEvent.clear(field())
    await userEvent.type(field(), "a7b")
    expect(field()).toHaveValue("7")
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.tab()
    expect(onChange).toHaveBeenLastCalledWith(7)
    await userEvent.clear(field())
    await userEvent.type(field(), "99{Enter}")
    expect(onChange).toHaveBeenLastCalledWith(10)
  })

  it("puts the number back when the field is left empty", async () => {
    const { onChange } = setup()
    await userEvent.clear(field())
    await userEvent.tab()
    expect(field()).toHaveValue("2")
    expect(onChange).not.toHaveBeenCalled()
  })

  it("steps with the up and down arrow keys", async () => {
    const { onChange } = setup()
    field().focus()
    await userEvent.keyboard("{ArrowUp}{ArrowDown}")
    expect(onChange.mock.calls).toEqual([[3], [1]])
  })

  it("says it is saving while pending, and keeps working (the last number wins)", async () => {
    const { onChange } = setup({ pending: true })
    expect(screen.getByRole("group")).toHaveAttribute("aria-busy", "true")
    await userEvent.click(screen.getByRole("button", { name: "One more Rice" }))
    expect(onChange).toHaveBeenCalledWith(3)
  })

  it("can be switched off as a whole", () => {
    setup({ disabled: true })
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled()
    expect(field()).toBeDisabled()
  })
})
