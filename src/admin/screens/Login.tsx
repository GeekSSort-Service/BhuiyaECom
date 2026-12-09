// The sign-in screen: the shop's name and its letter, the two boxes and one button. Before signing in the server cannot
// be asked, so the name is the one this browser saw last (none on a new device).
import { useState, type FormEvent } from "react"
import { post, token, type Schemas } from "../api"
import { SHOP_NAME } from "../Shell"
import { Field, Problem, useAction } from "../ui"
import { words } from "../lang"

const t = words("login")

const lastShopName = () => {
  try {
    return localStorage.getItem(SHOP_NAME)?.trim() || null
  } catch {
    return null
  }
}

export function Login({ onIn }: { onIn: (staff: Schemas["Staff"]) => void }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [shop] = useState(lastShopName)
  const { busy, error, run } = useAction()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    run(async () => {
      const started = await post<Schemas["SessionStarted"]>("/admin/login", { email, password } satisfies Schemas["Login"])
      token.set(started.token)
      onIn(started.staff)
    })
  }

  return (
    <div className="grid min-h-screen place-items-center bg-[radial-gradient(1200px_600px_at_10%_0%,var(--acc2),transparent)] p-4">
      <div className="w-full max-w-[400px]">
        <form className="card narrow w-full p-6!" onSubmit={submit}>
          <div className="mb-5 flex items-center gap-3">
            <span className="grid h-11 w-11 flex-none place-items-center rounded-[12px] bg-(--acc-btn) text-[18px] font-semibold text-white" aria-hidden>
              {(shop ?? "G").slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 truncate text-[18px] font-semibold">{shop ?? "GeekCommerce"}</span>
          </div>
          <h1 className="mt-0! mb-4!">{t("Sign in")}</h1>
          <Field label={t("Email")}>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t("Password")}>
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Problem text={error} />
          <button type="submit" className="w-full" disabled={busy}>
            {busy ? t("Signing in…") : t("Sign in")}
          </button>
        </form>
        {shop && <p className="mt-4 text-center text-[12px] text-(--tx3)">GeekCommerce</p>}
      </div>
    </div>
  )
}
