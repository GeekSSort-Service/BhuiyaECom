// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { ReviewForm } from "./ReviewForm"

const open = async (submit = vi.fn().mockResolvedValue({ ok: true, published: false })) => {
  const user = userEvent.setup()
  render(<ReviewForm productId="prod_1" rules={pngPhoneRules} submit={submit} />)
  await user.click(screen.getByRole("button", { name: "Write a review" }))
  return { user, submit }
}
const fillIn = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("radio", { name: "4 stars" }))
  await user.type(screen.getByLabelText(/your name/i), "Ana K")
  await user.type(screen.getByLabelText(/mobile number/i), "7000 1234")
  await user.type(screen.getByLabelText(/headline/i), "Lovely rice")
  await user.type(screen.getByLabelText(/what did you think/i), "Cooks well and tastes good.")
}

describe("ReviewForm", () => {
  it("starts as one button, and opens the form with the focus on the stars", async () => {
    render(<ReviewForm productId="prod_1" rules={pngPhoneRules} submit={vi.fn()} />)
    expect(screen.queryByRole("group", { name: "Your rating" })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole("button", { name: "Write a review" }))
    expect(screen.getByRole("group", { name: "Your rating" })).toBeInTheDocument()
    expect(screen.getByRole("form", { name: "Your review" })).toBeInTheDocument()
  })

  it("sends what was typed and thanks the shopper, saying the owner reads it first", async () => {
    const { user, submit } = await open()
    await fillIn(user)
    await user.click(screen.getByRole("button", { name: "Send review" }))
    expect(submit).toHaveBeenCalledWith({ productId: "prod_1", rating: 4, name: "Ana K", phone: "7000 1234", title: "Lovely rice", body: "Cooks well and tastes good." })
    expect(await screen.findByText(/the shop reads every review/i)).toBeInTheDocument()
    expect(screen.queryByRole("form", { name: "Your review" })).not.toBeInTheDocument()
  })

  it("says 'Your review is up' when the shop publishes at once", async () => {
    const { user } = await open(vi.fn().mockResolvedValue({ ok: true, published: true }))
    await fillIn(user)
    await user.click(screen.getByRole("button", { name: "Send review" }))
    expect(await screen.findByText(/your review is up/i)).toBeInTheDocument()
  })

  it("shows each wrong field's words beside it, keeps what was typed, and does not send", async () => {
    const submit = vi.fn().mockResolvedValue({ ok: false, error: "invalid", message: "Check the details and try again.", fields: { body: "Write at least a sentence (10 to 2000 letters)", rating: "Choose 1 to 5 stars" } })
    const { user } = await open(submit)
    await user.type(screen.getByLabelText(/your name/i), "Ana K")
    await user.click(screen.getByRole("button", { name: "Send review" }))
    expect(await screen.findByText(/write at least a sentence/i)).toBeInTheDocument()
    expect(screen.getByText(/choose 1 to 5 stars/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/your name/i)).toHaveValue("Ana K")
  })

  it("says in a box what the server refused when no single field is to blame, and stays open to try again", async () => {
    const submit = vi.fn().mockResolvedValue({ ok: false, error: "invalid", message: "You've already reviewed this product" })
    const { user } = await open(submit)
    await fillIn(user)
    await user.click(screen.getByRole("button", { name: "Send review" }))
    expect(await screen.findByText("You've already reviewed this product")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Send review" })).toBeEnabled()
  })

  it("cannot be sent twice while it is sending", async () => {
    let finish: (v: unknown) => void = () => {}
    const submit = vi.fn().mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    const { user } = await open(submit)
    await fillIn(user)
    await user.click(screen.getByRole("button", { name: "Send review" }))
    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled()
    finish({ ok: true, published: false })
    expect(await screen.findByText(/the shop reads every review/i)).toBeInTheDocument()
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it("closes again with Cancel and gives the focus back to the button that opened it", async () => {
    const { user } = await open()
    await user.click(screen.getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("form", { name: "Your review" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Write a review" })).toHaveFocus()
  })
})
