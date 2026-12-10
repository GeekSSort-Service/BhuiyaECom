// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { installDialog, uninstallDialog } from "@/shop/testing/dialog"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { BagButton } from "./BagButton"
import { BagDrawer } from "./BagDrawer"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

vi.mock("next/navigation", () => ({ usePathname: () => "/" }))

const two = bagOf([bagLine(1, { title: "Rice", quantity: 2, lineMinor: 2000 }), bagLine(2, { title: "Tea" })])
const view = (bag: Bag, actions = memoryActions(bag)) =>
  render(
    <BagProviders initial={bag} actions={actions}>
      <BagButton />
      <BagDrawer />
    </BagProviders>,
  )
const open = async () => userEvent.click(screen.getByRole("link", { name: /your bag/i }))

describe("BagDrawer", () => {
  beforeEach(installDialog)
  afterEach(uninstallDialog)

  it("opens from the header bag, titled with the number of items, listing every line", async () => {
    view(two)
    await open()
    const drawer = screen.getByRole("dialog", { name: "Your bag (3)" })
    expect(within(drawer).getAllByRole("listitem")).toHaveLength(2)
    expect(within(drawer).getByRole("link", { name: "Rice" })).toBeInTheDocument()
  })

  it("ends with the delivery area, the summary and one button that names the next step", async () => {
    view(two)
    await open()
    const drawer = screen.getByRole("dialog")
    expect(within(drawer).getByRole("group", { name: "Deliver to" })).toBeInTheDocument()
    expect(within(drawer).getByText("Total without delivery", { selector: "dt" })).toBeInTheDocument()
    expect(within(drawer).getByRole("button", { name: "Choose delivery area" })).toBeInTheDocument()
    await userEvent.click(within(drawer).getByRole("radio", { name: /Rest of PNG/ }))
    expect(within(drawer).getByRole("link", { name: /^Checkout · / })).toHaveAttribute("href", "/checkout")
    expect(within(drawer).queryByRole("link", { name: "View bag" })).not.toBeInTheDocument()
  })

  it("says the bag is empty and offers a way back to the shop", async () => {
    view(bagOf([]))
    await open()
    const drawer = screen.getByRole("dialog", { name: "Your bag (0)" })
    expect(within(drawer).getByText("Your bag is empty")).toBeInTheDocument()
    expect(within(drawer).getByRole("link", { name: "Start shopping" })).toHaveAttribute("href", "/deals")
    expect(within(drawer).queryByRole("link", { name: /Checkout/ })).not.toBeInTheDocument()
    expect(within(drawer).queryByRole("group", { name: "Deliver to" })).not.toBeInTheDocument()
  })

  it("shows a refusal on the line that asked, and keeps the line", async () => {
    view(two, memoryActions(two, { fail: { ok: false, error: "unavailable", message: "" } }))
    await open()
    // at 1 the stepper's minus is also "Remove Tea from your bag": the same action keeps the same name
    await userEvent.click(screen.getAllByRole("button", { name: "Remove Tea from your bag" })[0])
    const tea = (await screen.findAllByRole("listitem")).find((li) => li.textContent?.includes("Tea"))
    expect(tea).toHaveTextContent("The shop is having trouble right now")
  })

  it("closes with its Close button", async () => {
    view(two)
    await open()
    await userEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })
})
