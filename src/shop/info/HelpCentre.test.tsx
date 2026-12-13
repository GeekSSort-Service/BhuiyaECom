// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { HelpCentre } from "./HelpCentre"

const groups = [
  { id: "ordering", title: "Ordering", questions: [{ question: "Do I need an account?", answer: "No." }] },
  { id: "tracking", title: "Tracking", questions: [{ question: "How do I track?", answer: "Use the form.", link: { href: "/track", label: "Track an order" } }] },
]

describe("HelpCentre", () => {
  it("gives each topic a level-2 heading and each question a closed disclosure", () => {
    const { container } = render(<HelpCentre groups={groups} />)
    expect(screen.getByRole("heading", { level: 2, name: "Ordering" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 2, name: "Tracking" })).toBeInTheDocument()
    const details = container.querySelectorAll("details")
    expect(details).toHaveLength(2)
    for (const d of details) expect(d).not.toHaveAttribute("open")
    expect(screen.getByText("Do I need an account?").closest("summary")).not.toBeNull()
  })

  it("names each topic's region after its heading", () => {
    render(<HelpCentre groups={groups} />)
    expect(screen.getByRole("region", { name: "Ordering" })).toBeInTheDocument()
  })

  it("shows an answer's link", () => {
    render(<HelpCentre groups={groups} />)
    expect(screen.getByRole("link", { name: "Track an order" })).toHaveAttribute("href", "/track")
  })

  it("leaves out the contact box when the owner has given no details", () => {
    render(<HelpCentre groups={groups} />)
    expect(screen.queryByRole("heading", { name: "Contact us" })).not.toBeInTheDocument()
  })

  it("shows the contact box when the owner gave details", () => {
    render(<HelpCentre groups={groups} contact={{ email: "help@shop.example" }} />)
    expect(screen.getByRole("heading", { level: 2, name: "Contact us" })).toBeInTheDocument()
  })
})
