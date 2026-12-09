// Who may sign in. The server refuses a change to your own role or access, so those buttons are not offered.

import { Users } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { Badge, PageHead } from "../components/ui/kit"
import { words } from "../lang"
import { Field, FieldError, Problem, Sure, useAction, useLoad } from "../ui"

const t = words("settings")

type Shown = { email: string; password: string }

export function Staff({ me }: { me: string }) {
  const { data, error, again } = useLoad(() => get<Schemas["StaffList"]>("/admin/staff"), [])
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<Schemas["Role"]>("cashier")
  const [shown, setShown] = useState<Shown | null>(null)
  // the role and switch-off in the list are refused with the whole message: only the boxes of "Add a person" here
  const action = useAction(["name", "email"])

  const add = (event: FormEvent) => {
    event.preventDefault()
    action.run(async () => {
      const added = await post<Schemas["StaffAdded"]>("/admin/staff", { name, email, role } satisfies Schemas["NewStaff"])
      setShown({ email: added.staff.email, password: added.password })
      setName("")
      setEmail("")
      setRole("cashier")
      again()
    })
  }
  const change = (id: string, what: Schemas["StaffChange"]) =>
    action.run(async () => {
      await post(`/admin/staff/${id}`, what)
      again()
    })
  const newPassword = (id: string) =>
    action.run(async () => {
      setShown(await post<Schemas["NewPassword"]>(`/admin/staff/${id}/password`))
    })

  return (
    <>
      <PageHead title={t("Staff")} icon={Users} sub={t("Who may sign in. Owners see everything; a cashier sees only the counter sale.")} />
      <Problem text={error || action.error} />
      {shown && (
        <div className="card" role="status">
          <div>{t.node("Password for {email}. It is shown only now: write it down or send it to them.", { email: <strong>{shown.email}</strong> })}</div>
          <p className="secret">{shown.password}</p>
          <button type="button" className="quiet" onClick={() => setShown(null)}>
            {t("I have noted it")}
          </button>
        </div>
      )}
      {data?.staff.map((person) => (
        <div key={person.id} className="card" data-staff={person.email}>
          <div className="row between">
            <div>
              <strong>{person.name}</strong>
              <div className="soft">{person.email}</div>
            </div>
            <div className="row">
              <Badge tone={person.role === "owner" ? "good" : "plain"}>{t(person.role)}</Badge>
              {person.disabled && <Badge tone="bad">{t("removed")}</Badge>}
              {person.id === me && <Badge>{t("you")}</Badge>}
            </div>
          </div>
          {person.id !== me && (
            <div className="row">
              <button type="button" className="quiet" disabled={action.busy} onClick={() => change(person.id, { role: person.role === "owner" ? "cashier" : "owner" })}>
                {person.role === "owner" ? t("Make cashier") : t("Make owner")}
              </button>
              <Sure label={t("New password")} ask={t("Tap again: the old one stops working")} disabled={action.busy} onYes={() => newPassword(person.id)} />
              {person.disabled ? (
                <button type="button" className="quiet" disabled={action.busy} onClick={() => change(person.id, { disabled: false })}>
                  {t("Let them in again")}
                </button>
              ) : (
                <Sure label={t("Remove")} ask={t("Tap again to remove")} disabled={action.busy} onYes={() => change(person.id, { disabled: true })} />
              )}
            </div>
          )}
        </div>
      ))}
      <form className="card" onSubmit={add}>
        <h2>{t("Add a person")}</h2>
        <div className="fields">
          <Field label={t("Name")}>
            <input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} {...action.box("name")} />
            <FieldError of={action} name="name" />
          </Field>
          <Field label={t("Email")}>
            <input type="email" required maxLength={120} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} {...action.box("email")} />
            <FieldError of={action} name="email" />
          </Field>
          <Field label={t("May use")}>
            <select value={role} onChange={(e) => setRole(e.target.value === "owner" ? "owner" : "cashier")}>
              <option value="cashier">{t("The counter only (cashier)")}</option>
              <option value="owner">{t("Everything (owner)")}</option>
            </select>
          </Field>
        </div>
        <button type="submit" disabled={action.busy}>
          {t("Add person")}
        </button>
      </form>
    </>
  )
}
