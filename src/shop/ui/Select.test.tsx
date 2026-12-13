// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Select } from "./Select"

describe("Select", () => {
  it("is a native list (the phone's own picker) with a drawn arrow that screen readers skip", () => {
    const { container } = render(
      <Select aria-label="Delivery area" defaultValue="b">
        <option value="a">Area A</option>
        <option value="b">Area B</option>
      </Select>,
    )
    expect(screen.getByRole("combobox", { name: "Delivery area" })).toHaveValue("b")
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("can be invalid and disabled", () => {
    render(
      <Select aria-label="Area" invalid disabled>
        <option>One</option>
      </Select>,
    )
    expect(screen.getByRole("combobox")).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("combobox")).toBeDisabled()
  })
})
