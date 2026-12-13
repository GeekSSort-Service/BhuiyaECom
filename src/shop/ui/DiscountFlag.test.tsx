// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { DiscountFlag } from "./DiscountFlag"

describe("DiscountFlag", () => {
  it("shows the saving in words, as the caller wrote it (money formatting is not its job)", () => {
    const { container } = render(<DiscountFlag text="K5 OFF" />)
    expect(screen.getByText("K5 OFF")).toBeInTheDocument()
    expect(container.querySelector(".discount-flag")).not.toBeNull()
  })
})
