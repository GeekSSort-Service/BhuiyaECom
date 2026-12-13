// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { AccountMenu } from "./AccountMenu"
import type { AccountState } from "./types"

const links = { signInHref: "/sign-in", ordersHref: "/account/orders", addressesHref: "/account/addresses" }
const signedIn: AccountState = { kind: "signedIn", phoneMasked: "•••• 0042" }

describe("AccountMenu", () => {
  it("offers to sign in when signed out", () => {
    render(<AccountMenu account={{ kind: "signedOut" }} {...links} onSignOut={vi.fn()} />)
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in")
    expect(screen.queryByRole("link", { name: "My orders" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument()
  })

  it("shows the masked number, the account links and a sign-out button when signed in", () => {
    render(<AccountMenu account={signedIn} {...links} onSignOut={vi.fn()} />)
    expect(screen.getByRole("navigation", { name: "Your account" })).toBeInTheDocument()
    expect(screen.getByText("Signed in as •••• 0042")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "My orders" })).toHaveAttribute("href", "/account/orders")
    expect(screen.getByRole("link", { name: "Addresses" })).toHaveAttribute("href", "/account/addresses")
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument()
  })

  it("marks the page the shopper is on", () => {
    render(<AccountMenu account={signedIn} {...links} current="orders" onSignOut={vi.fn()} />)
    expect(screen.getByRole("link", { name: "My orders" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Addresses" })).not.toHaveAttribute("aria-current")
  })

  it("is busy while signing out and says when it failed", async () => {
    let fail: (reason: Error) => void = () => {}
    const onSignOut = vi.fn(() => new Promise<void>((_, reject) => (fail = reject)))
    render(<AccountMenu account={signedIn} {...links} onSignOut={onSignOut} />)
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveAttribute("aria-busy", "true")
    fail(new Error("down"))
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not sign you out.")
    expect(screen.getByRole("button", { name: "Sign out" })).not.toHaveAttribute("aria-busy")
  })
})
