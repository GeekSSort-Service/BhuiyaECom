// The shop's colour on the server: read after signing in (and when the screen comes back into view), saved by the
// owner. Apart from colour.ts so its rules are tested without the server.

import { useEffect } from "react"
import { get, post, type Schemas } from "../api"
import { applyColour } from "./colour"

/** Reads the shop's colour after signing in, and again when the screen comes back into view. */
export function useShopColour(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return
    const read = () =>
      get<Schemas["AdminColour"]>("/admin/colour")
        .then((answer) => applyColour(answer.colour))
        .catch(() => {})
    read()
    const back = () => document.visibilityState === "visible" && read()
    document.addEventListener("visibilitychange", back)
    return () => document.removeEventListener("visibilitychange", back)
  }, [signedIn])
}

/** The owner's choice, for every screen of every member of staff. */
export async function saveColour(colour: string) {
  const answer = await post<Schemas["AdminColour"]>("/admin/colour", { colour } satisfies Schemas["ColourChange"])
  applyColour(answer.colour)
  return answer.colour
}
