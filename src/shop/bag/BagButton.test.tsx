// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { BagBar } from "./BagBar"
import { BagButton } from "./BagButton"
import { BagFloat } from "./BagFloat"
import { BagProviders } from "./BagProviders"
import { useBagUi } from "./BagUi"
import type { Bag } from "./types"

const path = vi.hoisted(() => ({ now: "/" }))
vi.mock("next/navigation", () => ({ usePathname: () => path.now }))

function DrawerState() {
  return <p data-testid="drawer">{String(useBagUi().drawerOpen)}</p>
}
const three = bagOf([bagLine(1, { quantity: 3, lineMinor: 5820 })], { currencyCode: "usd" })
const view = (ui: React.ReactNode, bag: Bag = three) =>
  render(
    <BagProviders initial={bag} actions={memoryActions(bag)}>
      {ui}
      <DrawerState />
    </BagProviders>,
  )

describe("BagButton (header)", () => {
  it("is a link to the bag page, named with the count and the total", () => {
    view(<BagButton />)
    expect(screen.getByRole("link", { name: "Your bag, 3 items, $58.20" })).toHaveAttribute("href", "/cart")
  })

  it("is just 'Your bag' with no number while the bag is empty", () => {
    view(<BagButton />, bagOf([]))
    expect(screen.getByRole("link", { name: "Your bag" })).toBeInTheDocument()
  })

  it("opens the drawer instead of leaving the page", async () => {
    view(<BagButton />)
    await userEvent.click(screen.getByRole("link", { name: /your bag/i }))
    expect(screen.getByTestId("drawer")).toHaveTextContent("true")
  })

  it("leaves a ctrl/cmd-click alone, so the bag page can open in a new tab", () => {
    view(<BagButton />)
    fireEvent.click(screen.getByRole("link", { name: /your bag/i }), { metaKey: true })
    expect(screen.getByTestId("drawer")).toHaveTextContent("false")
  })
})

describe("BagBar (phone) and BagFloat (wide screen)", () => {
  it("show nothing while the bag is empty", () => {
    view(
      <>
        <BagBar />
        <BagFloat />
      </>,
      bagOf([]),
    )
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })

  it("are links to the bag with the count and total, and open the drawer", async () => {
    view(<BagBar />)
    const bar = screen.getByRole("link", { name: /view bag.*3 items.*\$58\.20/i })
    expect(bar).toHaveAttribute("href", "/cart")
    await userEvent.click(bar)
    expect(screen.getByTestId("drawer")).toHaveTextContent("true")
  })

  it("the tab says '1 item', not '1 items'", () => {
    view(<BagFloat />, bagOf([bagLine(1)], { currencyCode: "usd" }))
    expect(screen.getByRole("link", { name: /view bag.*1 item,/i })).toBeInTheDocument()
  })

  it("step aside on the bag and checkout pages, which have their own way on", () => {
    path.now = "/checkout"
    view(
      <>
        <BagBar />
        <BagFloat />
      </>,
    )
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
    path.now = "/"
  })
})
