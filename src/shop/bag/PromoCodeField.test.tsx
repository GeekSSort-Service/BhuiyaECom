// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { PromoCodeField } from "./PromoCodeField"

describe("PromoCodeField", () => {
  it("sends the typed code, trimmed and in capitals, with the Apply button or Enter", async () => {
    const onApply = vi.fn(async () => ({ ok: true as const }))
    render(<PromoCodeField code={null} onApply={onApply} onRemove={async () => {}} />)
    await userEvent.type(screen.getByRole("textbox", { name: "Promo code" }), " save10 {Enter}")
    expect(onApply).toHaveBeenCalledWith("SAVE10")
  })

  it("asks for a code instead of sending an empty one", async () => {
    const onApply = vi.fn(async () => ({ ok: true as const }))
    render(<PromoCodeField code={null} onApply={onApply} onRemove={async () => {}} />)
    await userEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(onApply).not.toHaveBeenCalled()
    expect(screen.getByRole("textbox", { name: "Promo code" })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("textbox", { name: "Promo code" })).toHaveAccessibleDescription(/enter a promo code/i)
  })

  it("shows the shop's refusal next to the field, and is busy while it asks", async () => {
    let answer: (value: { ok: false; message: string }) => void = () => {}
    const onApply = vi.fn(() => new Promise<{ ok: false; message: string }>((done) => (answer = done)))
    render(<PromoCodeField code={null} onApply={onApply} onRemove={async () => {}} />)
    await userEvent.type(screen.getByRole("textbox", { name: "Promo code" }), "NOPE")
    await userEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(screen.getByRole("button", { name: "Apply" })).toHaveAttribute("aria-busy", "true")
    answer({ ok: false, message: "That code is not valid." })
    expect(await screen.findByText("That code is not valid.")).toBeInTheDocument()
    expect(screen.getByRole("textbox", { name: "Promo code" })).toHaveAttribute("aria-invalid", "true")
  })

  it("shows an applied code with a way to take it off", async () => {
    const onRemove = vi.fn(async () => {})
    render(<PromoCodeField code="SAVE10" onApply={async () => ({ ok: true })} onRemove={onRemove} />)
    expect(screen.getByText("Code SAVE10 applied")).toBeInTheDocument()
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Remove code SAVE10" }))
    expect(onRemove).toHaveBeenCalledOnce()
  })
})
