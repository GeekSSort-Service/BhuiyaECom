import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AccountMenu } from "./AccountMenu"

const meta = preview.meta({
  title: "Account/AccountMenu",
  component: AccountMenu,
  tags: ["ai-generated"],
  args: {
    account: { kind: "signedIn", phoneMasked: "•••• 0042" },
    signInHref: "/sign-in",
    ordersHref: "/account/orders",
    addressesHref: "/account/addresses",
    onSignOut: fn(async () => {}),
  },
  // as it sits in the header's popover
  decorators: [(Story) => <div className="w-72 rounded-xl border border-line bg-card p-2 shadow-card"><Story /></div>],
})

export const SignedOut = meta.story({
  args: { account: { kind: "signedOut" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in")
  },
})

export const SignedIn = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText("Signed in as •••• 0042")).toBeVisible()
    await userEvent.click(canvas.getByRole("button", { name: "Sign out" }))
    await expect(args.onSignOut).toHaveBeenCalledTimes(1)
  },
})

/** On the orders page: its link is marked as the current page. */
export const OnOrdersPage = meta.story({
  args: { current: "orders" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "My orders" })).toHaveAttribute("aria-current", "page")
  },
})

export const SigningOut = meta.story({
  args: { onSignOut: fn(() => new Promise<void>(() => {})) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Sign out" }))
    await expect(canvas.getByRole("button", { name: "Sign out" })).toHaveAttribute("aria-busy", "true")
  },
})

export const SignOutFailed = meta.story({
  args: { onSignOut: fn(async () => Promise.reject(new Error("sample failure"))) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Sign out" }))
    await expect(await canvas.findByRole("alert")).toHaveTextContent("We could not sign you out.")
  },
})

export const Phone = meta.story({
  globals: { viewport: { value: "mobile2", isRotated: false } },
  decorators: [(Story) => <div className="w-full"><Story /></div>],
})
