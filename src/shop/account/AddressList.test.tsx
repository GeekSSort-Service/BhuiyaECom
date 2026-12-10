// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { AddressList } from "./AddressList"
import { sampleAddresses } from "./fixtures"
import type { ActionResult } from "./types"

const ok = () => vi.fn(async (): Promise<ActionResult> => ({ kind: "ok" }))

describe("AddressList", () => {
  it("shows each address, marks the default in words and offers Make default only on the others", () => {
    render(<AddressList addresses={sampleAddresses} onRemove={ok()} onMakeDefault={ok()} />)
    const items = within(screen.getByRole("list", { name: "Your addresses" })).getAllByRole("listitem")
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent("Default")
    expect(items[0]).toHaveTextContent("Lot 5, Section 12")
    expect(within(items[0]!).queryByRole("button", { name: /Make default/ })).not.toBeInTheDocument()
    expect(within(items[1]!).getByRole("button", { name: "Make default Mere Kila, Waigani" })).toBeInTheDocument()
    expect(items[1]).not.toHaveTextContent("Default")
  })

  it("leaves out empty parts of an address", () => {
    render(<AddressList addresses={[sampleAddresses[1]!]} onRemove={ok()} onMakeDefault={ok()} />)
    expect(screen.getByRole("listitem").textContent).not.toMatch(/,\s*,/)
  })

  it("passes the address id to the callbacks, and says what happened", async () => {
    const onRemove = ok()
    const onMakeDefault = ok()
    render(<AddressList addresses={sampleAddresses} onRemove={onRemove} onMakeDefault={onMakeDefault} />)
    await userEvent.click(screen.getByRole("button", { name: "Make default Mere Kila, Waigani" }))
    expect(onMakeDefault).toHaveBeenCalledWith("addr_work")
    expect(await screen.findByText("Default address changed.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Remove Mere Kila, Boroko" }))
    expect(onRemove).toHaveBeenCalledWith("addr_home")
    expect(await screen.findByText("Address removed.")).toBeInTheDocument()
    expect(screen.getByRole("list", { name: "Your addresses" })).toHaveFocus()
  })

  it("is busy while a change is on its way", async () => {
    const onRemove = vi.fn(() => new Promise<ActionResult>(() => {}))
    render(<AddressList addresses={sampleAddresses} onRemove={onRemove} onMakeDefault={ok()} />)
    await userEvent.click(screen.getByRole("button", { name: "Remove Mere Kila, Boroko" }))
    expect(screen.getByRole("button", { name: "Remove Mere Kila, Boroko" })).toHaveAttribute("aria-busy", "true")
  })

  it("says when a change failed", async () => {
    const onRemove = vi.fn(async (): Promise<ActionResult> => ({ kind: "error" }))
    render(<AddressList addresses={sampleAddresses} onRemove={onRemove} onMakeDefault={ok()} />)
    await userEvent.click(screen.getByRole("button", { name: "Remove Mere Kila, Boroko" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not change your addresses.")
  })

  it("says so when there are none", () => {
    render(<AddressList addresses={[]} onRemove={ok()} onMakeDefault={ok()} />)
    expect(screen.getByText("No saved addresses")).toBeInTheDocument()
    expect(screen.queryByRole("list")).not.toBeInTheDocument()
  })
})
