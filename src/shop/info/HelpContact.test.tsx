// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { HelpContact } from "./HelpContact"

describe("HelpContact", () => {
  it("draws nothing when no detail is given", () => {
    const { container } = render(<HelpContact />)
    expect(container).toBeEmptyDOMElement()
    expect(render(<HelpContact email="  " hours="" />).container).toBeEmptyDOMElement()
  })

  it("shows only the details it is given", () => {
    render(<HelpContact hours="Sample hours" />)
    expect(screen.getByText("Opening hours")).toBeInTheDocument()
    expect(screen.getByText("Sample hours")).toBeInTheDocument()
    expect(screen.queryByText("Phone")).not.toBeInTheDocument()
    expect(screen.queryByText("Address")).not.toBeInTheDocument()
  })

  it("makes the phone a call link and the e-mail a mail link", () => {
    render(<HelpContact phone={{ label: "7000 0000", href: "tel:+67570000000" }} email="help@shop.example" address="Sample street" />)
    expect(screen.getByRole("link", { name: "7000 0000" })).toHaveAttribute("href", "tel:+67570000000")
    expect(screen.getByRole("link", { name: "help@shop.example" })).toHaveAttribute("href", "mailto:help@shop.example")
    expect(screen.getByText("Sample street")).toBeInTheDocument()
  })

  it("links the map only when the address is https", () => {
    render(<HelpContact mapUrl="https://maps.example/shop" />)
    expect(screen.getByRole("link", { name: "Open the map" })).toHaveAttribute("href", "https://maps.example/shop")
    expect(render(<HelpContact mapUrl="http://maps.example/shop" />).container).toBeEmptyDOMElement()
    expect(render(<HelpContact mapUrl="javascript:alert(1)" />).container).toBeEmptyDOMElement()
  })
})
