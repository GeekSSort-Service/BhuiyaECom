// The browser's side of "where is the shopper": one question to the Geolocation API, answered as an area or the reason there
// is none. The position stays inside this function. Calling locate() can raise the permission prompt, so call it only from a
// press, or after alreadyAllowed() said yes.
import { classifyPosition, type Place } from "./classify"

export type Located = Place | "denied" | "unavailable" | "timeout" | "insecure"

// the time limit starts once permission is given; a fix a few minutes old is good enough to pick between two areas
const OPTIONS: PositionOptions = { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 }

export function locate(): Promise<Located> {
  // an insecure page would only get "denied", which would blame the shopper
  if (window.isSecureContext === false) return Promise.resolve("insecure")
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve("unavailable")
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve(classifyPosition(coords)),
        // GeolocationPositionError codes: 1 permission denied, 3 timeout
        (error) => resolve(error.code === 1 ? "denied" : error.code === 3 ? "timeout" : "unavailable"),
        OPTIONS,
      )
    } catch {
      resolve("unavailable")
    }
  })
}

/** True only when the permission was given earlier, so that looking cannot raise a prompt. */
export async function alreadyAllowed(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: "geolocation" })).state === "granted"
  } catch {
    return false
  }
}
