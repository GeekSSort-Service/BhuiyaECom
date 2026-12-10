// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { SignInForm } from "./SignInForm"
import type { RequestCodeResult, VerifyResult } from "./types"

const sent = (resendInSeconds = 0): RequestCodeResult => ({ kind: "sent", resendInSeconds })

function setup(request: RequestCodeResult | (() => Promise<RequestCodeResult>), verify: VerifyResult = { kind: "ok" }, user = userEvent.setup()) {
  const onRequestCode = vi.fn(typeof request === "function" ? request : async () => request)
  const onVerify = vi.fn(async (): Promise<VerifyResult> => verify)
  render(<SignInForm rules={pngPhoneRules} onRequestCode={onRequestCode} onVerify={onVerify} />)
  return { onRequestCode, onVerify, user }
}

async function askForCode(user: ReturnType<typeof userEvent.setup>, phone = "7000 0000") {
  await user.type(screen.getByRole("textbox", { name: "Mobile number" }), phone)
  await user.click(screen.getByRole("button", { name: "Send code" }))
}

const codeField = () => screen.getByRole("textbox", { name: "Code" })

afterEach(() => vi.useRealTimers())

describe("SignInForm", () => {
  it("does not ask for a code with a missing or wrong number, and focuses the field", async () => {
    const { onRequestCode, user } = setup(sent())
    await user.click(screen.getByRole("button", { name: "Send code" }))
    expect(onRequestCode).not.toHaveBeenCalled()
    const phone = screen.getByRole("textbox", { name: "Mobile number" })
    expect(phone).toHaveAttribute("aria-invalid", "true")
    expect(phone).toHaveFocus()
    await askForCode(user, "1234")
    expect(onRequestCode).not.toHaveBeenCalled()
  })

  it("sends the number in its stored form, then moves the focus to a one-time-code field", async () => {
    const { onRequestCode, user } = setup(sent())
    await askForCode(user, "7000 0000")
    expect(onRequestCode).toHaveBeenCalledWith("+67570000000")
    const code = await screen.findByRole("textbox", { name: "Code" })
    expect(code).toHaveFocus()
    expect(code).toHaveAttribute("autocomplete", "one-time-code")
    expect(code).toHaveAttribute("inputmode", "numeric")
    expect(code).toHaveAttribute("type", "text")
    expect(code).toHaveAccessibleDescription(/Enter the 6-digit code we texted to \+675 7000 0000/)
  })

  it("shows the request as pending while it waits", async () => {
    const { user } = setup(() => new Promise<RequestCodeResult>(() => {}))
    await askForCode(user)
    expect(screen.getByRole("button", { name: "Send code" })).toHaveAttribute("aria-busy", "true")
  })

  it("asks to wait when too many codes were asked for", async () => {
    const { user } = setup({ kind: "rateLimited" })
    await askForCode(user)
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many codes asked for")
    expect(screen.queryByRole("textbox", { name: "Code" })).not.toBeInTheDocument()
  })

  it("says when the shop could not send the code", async () => {
    const { user } = setup(async () => {
      throw new Error("down")
    })
    await askForCode(user)
    expect(await screen.findByRole("alert")).toHaveTextContent("The shop is having trouble right now.")
  })

  it("checks the code is six digits before sending it", async () => {
    const { onVerify, user } = setup(sent())
    await askForCode(user)
    await user.click(await screen.findByRole("button", { name: "Sign in" }))
    expect(onVerify).not.toHaveBeenCalled()
    expect(codeField()).toHaveAttribute("aria-invalid", "true")
    expect(codeField()).toHaveFocus()
    await user.type(codeField(), "12a")
    await user.click(screen.getByRole("button", { name: "Sign in" }))
    expect(onVerify).not.toHaveBeenCalled()
  })

  it("verifies the phone and the code, and says when it is done", async () => {
    const { onVerify, user } = setup(sent(), { kind: "ok" })
    await askForCode(user)
    await user.type(await screen.findByRole("textbox", { name: "Code" }), "123 456")
    await user.click(screen.getByRole("button", { name: "Sign in" }))
    expect(onVerify).toHaveBeenCalledWith("+67570000000", "123456")
    expect(await screen.findByText("You are signed in.")).toBeInTheDocument()
  })

  it("marks a wrong code on the field and keeps the focus there", async () => {
    const { user } = setup(sent(), { kind: "wrongCode" })
    await askForCode(user)
    await user.type(await screen.findByRole("textbox", { name: "Code" }), "000000")
    await user.click(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByText(/That code is not right/)).toBeInTheDocument()
    expect(codeField()).toHaveAttribute("aria-invalid", "true")
    expect(codeField()).toHaveFocus()
  })

  it("asks to wait after too many wrong codes", async () => {
    const { user } = setup(sent(), { kind: "rateLimited" })
    await askForCode(user)
    await user.type(await screen.findByRole("textbox", { name: "Code" }), "000000")
    await user.click(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many tries")
  })

  it("lets the shopper go back and use another number", async () => {
    const { user } = setup(sent())
    await askForCode(user)
    await user.click(await screen.findByRole("button", { name: "Use another number" }))
    const phone = screen.getByRole("textbox", { name: "Mobile number" })
    expect(phone).toHaveFocus()
    expect(phone).toHaveValue("7000 0000")
  })

  it("counts down before a new code may be asked for, and says once when it may", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { onRequestCode } = setup(sent(30), { kind: "ok" }, user)
    await askForCode(user)
    const resend = await screen.findByRole("button", { name: /Send a new code in 0:30/ })
    expect(resend).toHaveAttribute("aria-disabled", "true")
    await user.click(resend)
    expect(onRequestCode).toHaveBeenCalledTimes(1)
    const live = screen.getByTestId("signin-live")
    expect(live).toBeEmptyDOMElement()
    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    expect(screen.getByRole("button", { name: /Send a new code in 0:2/ })).toBeInTheDocument()
    expect(live).toBeEmptyDOMElement() // not every second
    await act(async () => {
      vi.advanceTimersByTime(21_000)
    })
    expect(live).toHaveTextContent("You can ask for a new code now.")
    const ready = screen.getByRole("button", { name: "Send a new code" })
    expect(ready).not.toHaveAttribute("aria-disabled")
    await user.click(ready)
    expect(onRequestCode).toHaveBeenCalledTimes(2)
    expect(await screen.findByText("We sent a new code to +675 7000 0000.")).toBeInTheDocument()
  })
})
