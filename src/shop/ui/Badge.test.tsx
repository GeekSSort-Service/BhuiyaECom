// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Badge } from "./Badge"

describe("Badge", () => {
  it("says its meaning in a word, with a drawn mark beside it, never by colour alone", () => {
    const { container } = render(
      <>
        <Badge tone="new" />
        <Badge tone="top-seller" />
        <Badge tone="most-picked" />
      </>,
    )
    expect(screen.getByText("New")).toBeInTheDocument()
    expect(screen.getByText("Top seller")).toBeInTheDocument()
    expect(screen.getByText("Most picked")).toBeInTheDocument()
    for (const svg of container.querySelectorAll(".badge svg")) expect(svg).toHaveAttribute("aria-hidden", "true")
    expect(container.querySelectorAll(".badge svg")).toHaveLength(3)
  })

  it("takes its own words in the neutral tone", () => {
    const { container } = render(<Badge tone="neutral">Local</Badge>)
    expect(screen.getByText("Local")).toBeInTheDocument()
    expect(container.querySelector(".badge")).toHaveAttribute("data-tone", "neutral")
  })

  it("lets a caller change the word of a named tone", () => {
    render(<Badge tone="new">Just in</Badge>)
    expect(screen.getByText("Just in")).toBeInTheDocument()
    expect(screen.queryByText("New")).not.toBeInTheDocument()
  })
})
