// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Spinner } from "./Spinner"

describe("Spinner", () => {
  it("is decoration by default: whatever holds it (a busy button) says what is happening", () => {
    const { container } = render(<Spinner />)
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true")
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("is a named progress bar of unknown length when it stands alone with a label", () => {
    render(<Spinner label="Loading your bag" />)
    const bar = screen.getByRole("progressbar", { name: "Loading your bag" })
    expect(bar).not.toHaveAttribute("value")
  })
})
