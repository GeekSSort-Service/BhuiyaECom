// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import ShopError from "./error"

describe("the shop's error page", () => {
  it("tells the shopper plainly and offers to try again, without showing the technical error", () => {
    const reset = vi.fn()
    render(<ShopError error={new Error("connect ECONNREFUSED 10.0.0.1:9000")} reset={reset} />)
    expect(screen.getByRole("alert")).toHaveTextContent(/having trouble/i)
    expect(screen.queryByText(/ECONNREFUSED/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(reset).toHaveBeenCalledOnce()
  })
})
