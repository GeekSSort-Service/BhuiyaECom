// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { installDialog, uninstallDialog } from "@/shop/testing/dialog"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { PhoneNav } from "./PhoneNav"

beforeEach(installDialog)
afterEach(uninstallDialog)

describe("PhoneNav", () => {
  it("opens the category drawer from the bottom bar's Categories button, and puts the focus back on it when closed", async () => {
    render(<PhoneNav categories={shellTree} bagCount={2} />)
    const button = screen.getByRole("button", { name: "Categories" })
    await userEvent.click(button)
    expect(screen.getByRole("dialog", { name: "Shop by category" })).toHaveAttribute("open")
    expect(button).toHaveAttribute("aria-expanded", "true")
    await userEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(button).toHaveAttribute("aria-expanded", "false")
    expect(button).toHaveFocus()
  })
})
