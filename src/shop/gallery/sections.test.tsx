// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { gallerySections } from "./sections"

describe("gallery sections", () => {
  it("each has an id for its link, a title and something to show", () => {
    for (const s of gallerySections) {
      expect(s.id).toMatch(/^[a-z0-9-]+$/)
      expect(s.title.length).toBeGreaterThan(0)
      const { container, unmount } = render(<>{s.render()}</>)
      expect(container.firstChild, `${s.id} renders nothing`).not.toBeNull()
      unmount()
    }
  })

  it("have different ids, and all together make no repeated element id on the page (the gallery shows them side by side)", () => {
    expect(new Set(gallerySections.map((s) => s.id)).size).toBe(gallerySections.length)
    const { container } = render(<>{gallerySections.map((s) => <div key={s.id}>{s.render()}</div>)}</>)
    const ids = [...container.querySelectorAll("[id]")].map((e) => e.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it("shows the UI basics in their hard states: pending and disabled buttons, every alert tone, a stepper at its limits", () => {
    const { container } = render(<>{gallerySections.map((s) => <div key={s.id}>{s.render()}</div>)}</>)
    expect(container.querySelector('button[data-variant][aria-busy="true"]')).not.toBeNull()
    expect(container.querySelector("button[data-variant]:disabled")).not.toBeNull()
    for (const tone of ["info", "success", "warning", "error"]) expect(container.querySelector(`.alert[data-tone="${tone}"]`), tone).not.toBeNull()
    expect(container.textContent).toContain("Only 5 left")
    expect(container.querySelector(".skeleton")).not.toBeNull()
    expect(container.querySelector('nav [aria-current="page"]')).not.toBeNull()
  })

  it("shows the form basics in their hard states: errors, required, disabled, read-only, picked, open, and a button per sheet side", () => {
    const { container } = render(<>{gallerySections.map((s) => <div key={s.id}>{s.render()}</div>)}</>)
    for (const tag of ["input", "textarea", "select"]) expect(container.querySelector(`${tag}[aria-invalid="true"]`), tag).not.toBeNull()
    expect(container.querySelector("input:disabled")).not.toBeNull()
    expect(container.querySelector("input[readonly]")).not.toBeNull()
    expect(container.querySelector("input[required]")).not.toBeNull()
    expect(container.querySelector('input[type="checkbox"]:checked')).not.toBeNull()
    expect(container.querySelector('input[type="radio"]:checked')).not.toBeNull()
    expect(container.querySelector('input[type="radio"]:disabled')).not.toBeNull()
    expect(container.querySelector("details[open]")).not.toBeNull()
    expect(container.querySelector("details:not([open])")).not.toBeNull()
    expect(container.querySelector('[data-fill="half"]')).not.toBeNull()
    for (const side of ["end", "bottom", "center"]) expect(container.querySelector(`dialog[data-side="${side}"]`), side).not.toBeNull()
  })

  it("covers the states that are easy to get wrong: sold out, a sale, no picture", () => {
    const { container } = render(<>{gallerySections.map((s) => <div key={s.id}>{s.render()}</div>)}</>)
    expect(container.textContent).toContain("Sold out")
    expect(container.querySelector("s")).not.toBeNull()
    expect(container.querySelector(".card .media")).not.toBeNull()
  })
})
