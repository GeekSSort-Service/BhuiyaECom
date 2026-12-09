// The shop's language on the server: read after signing in (and when the screen comes back into view, so a till left
// open all day follows the owner's change), saved by the owner. Kept apart from index.tsx so the words load without
// the server.

import { useEffect } from "react"
import { get, post, type Schemas } from "../api"
import { setLang, type Lang } from "."

const known = (code: string): Lang => (code === "bn" ? "bn" : "en")

export function useShopLanguage(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return
    const read = () =>
      get<Schemas["AdminLanguage"]>("/admin/language")
        .then((answer) => setLang(known(answer.language)))
        .catch(() => {})
    read()
    const back = () => document.visibilityState === "visible" && read()
    document.addEventListener("visibilitychange", back)
    return () => document.removeEventListener("visibilitychange", back)
  }, [signedIn])
}

/** The owner's choice, for every screen of every member of staff. */
export async function saveLanguage(lang: Lang) {
  const answer = await post<Schemas["AdminLanguage"]>("/admin/language", { language: lang } satisfies Schemas["LanguageChange"])
  setLang(known(answer.language))
}
