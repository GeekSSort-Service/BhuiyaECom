// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { Button } from "./Button"

describe("Button", () => {
  it("is a plain button by default, so it never submits a form by accident", () => {
    render(<Button>Add to bag</Button>)
    expect(screen.getByRole("button", { name: "Add to bag" })).toHaveAttribute("type", "button")
  })

  it("submits its form when asked to", () => {
    render(<Button type="submit">Place order</Button>)
    expect(screen.getByRole("button", { name: "Place order" })).toHaveAttribute("type", "submit")
  })

  it("is a link that looks like a button when it has an address", () => {
    render(<Button href="/">Back to the shop</Button>)
    expect(screen.getByRole("link", { name: "Back to the shop" })).toHaveAttribute("href", "/")
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("is primary and medium unless told otherwise", () => {
    const { rerender } = render(<Button>Go</Button>)
    const button = screen.getByRole("button")
    expect(button).toHaveAttribute("data-variant", "primary")
    expect(button).toHaveAttribute("data-size", "md")
    rerender(<Button variant="quiet" size="sm" full>Go</Button>)
    expect(button).toHaveAttribute("data-variant", "quiet")
    expect(button).toHaveAttribute("data-size", "sm")
    expect(button).toHaveAttribute("data-full")
  })

  it("puts a decorative icon before the words", () => {
    render(<Button icon="plus">Add to bag</Button>)
    const button = screen.getByRole("button", { name: "Add to bag" })
    expect(button.firstElementChild?.tagName.toLowerCase()).toBe("svg")
    expect(button.firstElementChild).toHaveAttribute("aria-hidden", "true")
  })

  it("can put a decorative icon after the words instead (a forward arrow on a link)", () => {
    render(<Button href="/deals" iconEnd="chevron-right">See all</Button>)
    const link = screen.getByRole("link", { name: "See all" })
    expect(link.lastElementChild?.tagName.toLowerCase()).toBe("svg")
    expect(link.firstElementChild?.tagName.toLowerCase()).not.toBe("svg")
  })

  it("is really disabled when disabled", () => {
    render(<Button disabled>Add to bag</Button>)
    expect(screen.getByRole("button", { name: "Add to bag" })).toBeDisabled()
  })

  it("says it is busy while pending but keeps the focus and its name (a disabled button would drop the focus)", () => {
    render(<Button pending>Add to bag</Button>)
    const button = screen.getByRole("button", { name: "Add to bag" })
    expect(button).toHaveAttribute("aria-busy", "true")
    expect(button).toHaveAttribute("aria-disabled", "true")
    expect(button).not.toBeDisabled()
    button.focus()
    expect(button).toHaveFocus()
    expect(button.querySelector(".spinner")).toHaveAttribute("aria-hidden", "true")
  })

  it("does nothing when pressed while pending: no second click, no second form submit", async () => {
    const onClick = vi.fn()
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" pending onClick={onClick}>Place order</Button>
      </form>,
    )
    await userEvent.click(screen.getByRole("button", { name: "Place order" }))
    expect(onClick).not.toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("passes a press through when not pending", async () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Go</Button>)
    await userEvent.click(screen.getByRole("button", { name: "Go" }))
    expect(onClick).toHaveBeenCalledOnce()
  })
})
