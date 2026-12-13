// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AddressFields } from "./AddressFields"

const provinces = [{ value: "NCD", label: "National Capital District" }, { value: "Central", label: "Central" }]
const choices = { countryCode: "pg", provinces }

describe("AddressFields", () => {
  it("asks for the address the way it is said here, each field with its autofill token", () => {
    render(<AddressFields idPrefix="a" choices={choices} />)
    expect(screen.getByRole("textbox", { name: "House, lot or street, or village" })).toHaveAttribute("autocomplete", "shipping address-line1")
    expect(screen.getByRole("textbox", { name: "Suburb or area (optional)" })).toHaveAttribute("autocomplete", "shipping address-line2")
    expect(screen.getByRole("textbox", { name: "Town or district" })).toHaveAttribute("autocomplete", "shipping address-level2")
    expect(screen.getByRole("combobox", { name: "Province" })).toHaveAttribute("autocomplete", "shipping address-level1")
    expect(screen.queryByRole("textbox", { name: /postcode|postal/i })).not.toBeInTheDocument()
  })

  it("marks the required fields for assistive tech and the rare optional ones in words", () => {
    render(<AddressFields idPrefix="a" choices={choices} />)
    expect(screen.getByRole("textbox", { name: "House, lot or street, or village" })).toBeRequired()
    expect(screen.getByRole("textbox", { name: "Suburb or area (optional)" })).not.toBeRequired()
    expect(screen.getByRole("textbox", { name: "Landmark or note for the rider (optional)" })).toHaveAttribute("maxlength", "300")
  })

  it("offers the provinces it is given, starting with a prompt to choose", () => {
    render(<AddressFields idPrefix="a" choices={choices} />)
    const options = screen.getAllByRole("option").map((o) => o.textContent)
    expect(options).toEqual(["Choose a province", "National Capital District", "Central"])
  })

  it("turns the town into a list when the shop gives towns", () => {
    render(<AddressFields idPrefix="a" choices={{ ...choices, cities: [{ value: "Port Moresby", label: "Port Moresby" }] }} />)
    expect(screen.getByRole("combobox", { name: "Town or district" })).toHaveAttribute("autocomplete", "shipping address-level2")
  })

  it("sends the country without asking, and starts from saved details", () => {
    const { container } = render(<AddressFields idPrefix="a" choices={choices} defaults={{ address1: "Lot 5", province: "Central" }} />)
    expect(container.querySelector('input[type="hidden"][name="countryCode"]')).toHaveValue("pg")
    expect(screen.getByRole("textbox", { name: "House, lot or street, or village" })).toHaveValue("Lot 5")
    expect(screen.getByRole("combobox", { name: "Province" })).toHaveValue("Central")
  })

  it("shows each field's own error next to it, with ids the error summary can link to", () => {
    render(<AddressFields idPrefix="a" choices={choices} errors={{ address1: "Enter your house, street or village", province: "Choose your province" }} />)
    const street = screen.getByRole("textbox", { name: "House, lot or street, or village" })
    expect(street).toHaveAttribute("id", "a-address1")
    expect(street).toHaveAttribute("aria-invalid", "true")
    expect(street).toHaveAccessibleDescription("Error: Enter your house, street or village")
    expect(screen.getByRole("combobox", { name: "Province" })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("textbox", { name: "Town or district" })).not.toHaveAttribute("aria-invalid")
  })
})
