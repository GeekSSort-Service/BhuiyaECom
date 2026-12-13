import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { SignInForm } from "./SignInForm"
import type { RequestCodeResult, VerifyResult } from "./types"

const request = (result: RequestCodeResult) => fn(async (): Promise<RequestCodeResult> => result)
const verify = (result: VerifyResult) => fn(async (): Promise<VerifyResult> => result)
const never = <T,>() => fn(() => new Promise<T>(() => {}))

// The callbacks stand in for the Server Actions (accounts API and text-message provider still to come): nothing calls an API.
const meta = preview.meta({
  title: "Account/SignInForm",
  component: SignInForm,
  tags: ["ai-generated"],
  args: { rules: pngPhoneRules, onRequestCode: request({ kind: "sent", resendInSeconds: 30 }), onVerify: verify({ kind: "ok" }) },
  decorators: [(Story) => <div className="w-full max-w-md"><Story /></div>],
})

type Canvas = { getByRole: (r: "textbox" | "button", o: { name: string | RegExp }) => HTMLElement; findByRole: (r: "textbox", o: { name: string }) => Promise<HTMLElement> }
type User = { type: (e: HTMLElement, t: string) => Promise<void>; click: (e: HTMLElement) => Promise<void> }

const askForCode = async (canvas: Canvas, userEvent: User) => {
  await userEvent.type(canvas.getByRole("textbox", { name: /Mobile number/ }), "7000 0000")
  await userEvent.click(canvas.getByRole("button", { name: "Send code" }))
  return canvas.findByRole("textbox", { name: "Code" })
}
const enterCode = async (canvas: Canvas, userEvent: User, code: string) => {
  await userEvent.type(await askForCode(canvas, userEvent), code)
  await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
}

/** Step 1: the mobile number, with the country code drawn before it. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: /Mobile number/ })).toHaveAttribute("autocomplete", "tel-national")
  },
})

/** A wrong-looking number is marked and keeps the focus; nothing is sent. */
export const InvalidNumber = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    const phone = canvas.getByRole("textbox", { name: /Mobile number/ })
    await userEvent.type(phone, "1234")
    await userEvent.click(canvas.getByRole("button", { name: "Send code" }))
    await expect(args.onRequestCode).not.toHaveBeenCalled()
    await expect(phone).toHaveAttribute("aria-invalid", "true")
    await expect(phone).toHaveFocus()
  },
})

/** Waiting for the code to be sent: the button is busy. */
export const SendingCode = meta.story({
  args: { onRequestCode: never<RequestCodeResult>() },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: /Mobile number/ }), "7000 0000")
    await userEvent.click(canvas.getByRole("button", { name: "Send code" }))
    await expect(canvas.getByRole("button", { name: "Send code" })).toHaveAttribute("aria-busy", "true")
  },
})

export const TooManyCodes = meta.story({
  args: { onRequestCode: request({ kind: "rateLimited" }) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: /Mobile number/ }), "7000 0000")
    await userEvent.click(canvas.getByRole("button", { name: "Send code" }))
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Too many codes asked for")
  },
})

export const SendFailed = meta.story({
  args: { onRequestCode: request({ kind: "error" }) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: /Mobile number/ }), "7000 0000")
    await userEvent.click(canvas.getByRole("button", { name: "Send code" }))
    await expect(await canvas.findByRole("alert")).toHaveTextContent("The shop is having trouble right now.")
  },
})

/** Step 2: the focus moves to one code field (one-time-code autofill, number keypad); a new code waits for the countdown. */
export const CodeStep = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    const code = await askForCode(canvas, userEvent)
    await expect(args.onRequestCode).toHaveBeenCalledWith("+67570000000")
    await waitFor(() => expect(code).toHaveFocus())
    await expect(code).toHaveAttribute("autocomplete", "one-time-code")
    await expect(code).toHaveAttribute("inputmode", "numeric")
    await expect(canvas.getByRole("button", { name: /Send a new code in 0:/ })).toHaveAttribute("aria-disabled", "true")
  },
})

/** The server lets a new code be asked for at once. */
export const CodeStepResendReady = meta.story({
  args: { onRequestCode: request({ kind: "sent", resendInSeconds: 0 }) },
  play: async ({ canvas, userEvent, args }) => {
    await askForCode(canvas, userEvent)
    await userEvent.click(canvas.getByRole("button", { name: "Send a new code" }))
    await expect(args.onRequestCode).toHaveBeenCalledTimes(2)
    await expect(await canvas.findByText("We sent a new code to +675 7000 0000.")).toBeVisible()
  },
})

export const Verifying = meta.story({
  args: { onVerify: never<VerifyResult>() },
  play: async ({ canvas, userEvent }) => {
    await enterCode(canvas, userEvent, "123456")
    await expect(canvas.getByRole("button", { name: "Sign in" })).toHaveAttribute("aria-busy", "true")
  },
})

/** A wrong code is marked on the field, which keeps the focus. */
export const WrongCode = meta.story({
  args: { onVerify: verify({ kind: "wrongCode" }) },
  play: async ({ canvas, userEvent }) => {
    await enterCode(canvas, userEvent, "000000")
    const code = canvas.getByRole("textbox", { name: "Code" })
    await waitFor(() => expect(code).toHaveAttribute("aria-invalid", "true"))
    await expect(code).toHaveFocus()
  },
})

export const TooManyTries = meta.story({
  args: { onVerify: verify({ kind: "rateLimited" }) },
  play: async ({ canvas, userEvent }) => {
    await enterCode(canvas, userEvent, "000000")
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Too many tries")
  },
})

export const VerifyFailed = meta.story({
  args: { onVerify: verify({ kind: "error" }) },
  play: async ({ canvas, userEvent }) => {
    await enterCode(canvas, userEvent, "123456")
    await expect(await canvas.findByRole("alert")).toHaveTextContent("We could not sign you in")
  },
})

export const SignedIn = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await enterCode(canvas, userEvent, "123 456")
    await expect(args.onVerify).toHaveBeenCalledWith("+67570000000", "123456")
    await expect(await canvas.findByText("You are signed in.")).toBeVisible()
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
export const PhoneCodeStep = meta.story({
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ canvas, userEvent }) => {
    await askForCode(canvas, userEvent)
  },
})
