// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { DeliveryArea } from "@/shop/bag/area"
import { BagCheckoutPanel } from "@/shop/bag/BagCheckoutPanel"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { installDialog, uninstallDialog } from "@/shop/testing/dialog"
import type { Located } from "./locate"

const browser = vi.hoisted(() => ({
  allowed: false,
  locate: (async () => "pom") as () => Promise<string>,
  asked: 0,
}))
vi.mock("./locate", () => ({
  alreadyAllowed: async () => browser.allowed,
  locate: () => {
    browser.asked += 1
    return browser.locate()
  },
}))

import { DeliveryLocation } from "./DeliveryLocation"

const answer = (result: Located) => () => Promise.resolve(result)
const bag = bagOf([bagLine(1)])

const setup = (area: DeliveryArea | null = null, extra?: React.ReactNode) =>
  render(
    <BagProviders initial={bag} actions={memoryActions(bag)} area={area} fees={{ insideMinor: 750, outsideMinor: 1500, freeOverMinor: 0 }}>
      <DeliveryLocation />
      {extra}
    </BagProviders>,
  )

const opener = () => screen.getByRole("button", { name: /Choose your delivery area|Delivering to/ })
const panel = () => within(screen.getByRole("dialog", { name: "Where should we deliver?" }))

beforeEach(() => {
  installDialog()
  document.cookie = "bx_area=; max-age=0; path=/"
  Object.assign(browser, { allowed: false, locate: answer("pom"), asked: 0 })
})
afterEach(uninstallDialog)

describe("DeliveryLocation", () => {
  it("says nothing about a place before one is chosen, and does not read the location on load", async () => {
    setup()
    await act(async () => {})
    expect(opener()).toHaveTextContent("Choose your delivery area")
    expect(browser.asked).toBe(0)
  })

  it("opens a panel with the location button and both areas", async () => {
    setup()
    await userEvent.click(opener())
    expect(panel().getByRole("button", { name: "Use my location" })).toBeInTheDocument()
    expect(panel().getByRole("radio", { name: /Port Moresby/ })).not.toBeChecked()
    expect(panel().getByRole("radio", { name: /Rest of PNG/ })).not.toBeChecked()
    expect(browser.asked).toBe(0)
  })

  it("prices the areas in kina even for an empty bag, which names no currency", async () => {
    const empty = { ...bagOf([]), currencyCode: "" }
    render(
      <BagProviders initial={empty} actions={memoryActions(empty)} fees={{ insideMinor: 750, outsideMinor: 1500, freeOverMinor: 0 }}>
        <DeliveryLocation />
      </BagProviders>,
    )
    await userEvent.click(opener())
    expect(panel().getByRole("radio", { name: /Port Moresby\s*K7\.50/ })).toBeInTheDocument()
  })

  it("saves the area found when the shopper presses the button, for the header and the bag panel alike", async () => {
    browser.locate = answer("png")
    setup(null, <BagCheckoutPanel />)
    await userEvent.click(opener())
    await userEvent.click(panel().getByRole("button", { name: "Use my location" }))
    expect(opener()).toHaveTextContent("Delivering to Rest of PNG")
    expect(panel().getByRole("status")).toHaveTextContent("Set to Rest of PNG, from your location.")
    for (const radio of screen.getAllByRole("radio", { name: /Rest of PNG/ })) expect(radio).toBeChecked()
    expect(document.cookie).toContain("bx_area=png")
  })

  it("follows a choice made in the bag panel", async () => {
    setup(null, <BagCheckoutPanel />)
    await userEvent.click(screen.getByRole("radio", { name: /Port Moresby/ }))
    expect(opener()).toHaveTextContent("Delivering to Port Moresby")
  })

  it("saves a manual choice", async () => {
    setup()
    await userEvent.click(opener())
    await userEvent.click(panel().getByRole("radio", { name: /Port Moresby/ }))
    expect(opener()).toHaveTextContent("Delivering to Port Moresby")
    expect(document.cookie).toContain("bx_area=pom")
  })

  it.each([
    ["outside", /outside Papua New Guinea\. We deliver only in Papua New Guinea/],
    ["inaccurate", /not exact enough/],
    ["denied", /Location access is blocked/],
    ["unavailable", /could not be found/],
    ["timeout", /took too long/],
    ["insecure", /secure \(https\) connection/],
  ] as const)("says so when the answer is %s, and keeps the choice by hand", async (result, words) => {
    browser.locate = answer(result)
    setup("pom")
    await userEvent.click(opener())
    await userEvent.click(panel().getByRole("button", { name: "Use my location" }))
    expect(panel().getByRole("status")).toHaveTextContent(words)
    expect(opener()).toHaveTextContent("Delivering to Port Moresby")
    await userEvent.click(panel().getByRole("radio", { name: /Rest of PNG/ }))
    expect(opener()).toHaveTextContent("Delivering to Rest of PNG")
    expect(panel().getByRole("status")).toBeEmptyDOMElement()
  })

  it("lets a choice by hand win over a position that arrives afterwards", async () => {
    let arrive = (_: string) => {}
    browser.locate = () => new Promise((resolve) => (arrive = resolve))
    setup()
    await userEvent.click(opener())
    await userEvent.click(panel().getByRole("button", { name: "Use my location" }))
    await userEvent.click(panel().getByRole("radio", { name: /Rest of PNG/ }))
    await act(async () => arrive("pom"))
    expect(opener()).toHaveTextContent("Delivering to Rest of PNG")
  })

  it.each([true, false])("does not overwrite a choice made in the bag panel while it was still looking (quietly: %s)", async (quietly) => {
    let arrive = (_: string) => {}
    browser.allowed = quietly
    browser.locate = () => new Promise((resolve) => (arrive = resolve))
    setup(null, <BagCheckoutPanel />)
    await act(async () => {})
    if (!quietly) {
      await userEvent.click(opener())
      await userEvent.click(panel().getByRole("button", { name: "Use my location" }))
    }
    await userEvent.click(screen.getAllByRole("radio", { name: /Rest of PNG/ }).at(-1)!)
    await act(async () => arrive("pom"))
    expect(opener()).toHaveTextContent("Delivering to Rest of PNG")
  })

  it("detects quietly when the permission was already given and no area is saved", async () => {
    browser.allowed = true
    setup()
    await act(async () => {})
    expect(opener()).toHaveTextContent("Delivering to Port Moresby")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("leaves a saved area alone even when the permission was given", async () => {
    browser.allowed = true
    setup("png")
    await act(async () => {})
    expect(opener()).toHaveTextContent("Delivering to Rest of PNG")
    expect(browser.asked).toBe(0)
  })

  it("stays unset after a quiet look that found no area", async () => {
    browser.allowed = true
    browser.locate = answer("outside")
    setup()
    await act(async () => {})
    expect(opener()).toHaveTextContent("Choose your delivery area")
  })
})
