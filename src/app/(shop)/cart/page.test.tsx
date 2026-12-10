// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import CartPage, { metadata } from "./page"

describe("cart page", () => {
  it("shows the shopper's bag, and stays out of search engines", () => {
    const start = bagOf([bagLine(1, { title: "Rice 5kg" })], { currencyCode: "usd" })
    render(<BagProviders initial={start} actions={memoryActions(start)}><CartPage /></BagProviders>)
    expect(screen.getByRole("heading", { level: 1, name: "Your bag (1)" })).toBeInTheDocument()
    expect(screen.getByText("Rice 5kg")).toBeInTheDocument()
    expect(metadata.robots).toMatchObject({ index: false })
  })
})
