// What Courier settings says about a courier (spec/08 §2.6 "How it stands").

import type { Schemas } from "../api"

export type Standing = { tone: "good" | "warn" | "bad" | "plain"; title: string; text: string }

export function courierStanding(account: Schemas["CourierAccount"], test: Schemas["CourierCheck"] | null): Standing {
  const name = account.label
  if (!account.connected) {
    return { tone: "warn", title: "Not connected", text: `Add ${account.missing.join(", ")} on the server. Until then Book records a test parcel and calls nobody.` }
  }
  if (!account.on) return { tone: "plain", title: "Switched off", text: `No parcel can be booked with ${name}. Parcels already booked are still followed.` }
  if (account.needs_store_id && !account.store_id) return { tone: "warn", title: "Almost ready", text: "Enter your store ID, then test the keys." }
  if (!test) return { tone: "plain", title: "Keys are set on the server", text: "Press Test the keys to see that the courier accepts them." }
  if (!test.ok) {
    const message = test.message ?? ""
    return /reach|answer in time/i.test(message)
      ? { tone: "bad", title: "Has a problem", text: `Could not reach ${name}. Try again in a minute.` }
      : { tone: "bad", title: "Has a problem", text: `${name} did not accept the keys: ${message}` }
  }
  if (test.no_store_id || test.store_problem) return { tone: "warn", title: "Almost ready", text: test.store_problem ?? "The keys work; enter your store ID." }
  return { tone: "good", title: "Working", text: `Send parcels from the order desk.${test.balance ? ` Balance ৳${test.balance}.` : ""}` }
}
