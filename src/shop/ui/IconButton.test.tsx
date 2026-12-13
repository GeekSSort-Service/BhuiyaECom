// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { IconButton } from "./IconButton"

describe("IconButton", () => {
  it("is named by its label, since it shows only a picture", () => {
    render(<IconButton label="Close" icon="close" />)
    const button = screen.getByRole("button", { name: "Close" })
    expect(button).toHaveAttribute("type", "button")
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("says whether it is switched on when it is a toggle, and only then", () => {
    const { rerender } = render(<IconButton label="Save for later" icon="heart" />)
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-pressed")
    rerender(<IconButton label="Save for later" icon="heart" pressed />)
    expect(screen.getByRole("button", { pressed: true })).toBeInTheDocument()
  })

  it("passes a press through, and none when disabled", async () => {
    const onClick = vi.fn()
    const { rerender } = render(<IconButton label="Close" icon="close" onClick={onClick} />)
    await userEvent.click(screen.getByRole("button"))
    rerender(<IconButton label="Close" icon="close" onClick={onClick} disabled />)
    await userEvent.click(screen.getByRole("button"))
    expect(onClick).toHaveBeenCalledOnce()
  })
})
