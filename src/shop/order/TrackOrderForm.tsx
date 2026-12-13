"use client"
// Guest tracking (/track): the order number and the mobile number it was placed with. The answer for a wrong number and for a
// wrong phone is one and the same sentence, and neither field is marked, so nobody can learn which orders exist (the API
// answers both with the same 404). Too many tries: ask to wait. Found: the order's heading takes the focus, then its progress.
// The search itself is the caller's (`onSubmit`, a Server Action); nothing here calls the API.
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { phoneError } from "@/shop/checkout/phone"
import { PhoneField } from "@/shop/checkout/PhoneField"
import type { PhoneRules } from "@/shop/checkout/types"
import { t } from "@/shop/i18n/t"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { Field } from "@/shop/ui/Field"
import { TextInput } from "@/shop/ui/TextInput"
import { TrackedOrderCard } from "./TrackedOrderCard"
import type { TrackQuery, TrackResult } from "./types"

type Props = {
  rules: PhoneRules
  timeZone: string
  onSubmit: (query: TrackQuery) => Promise<TrackResult>
  /** A result to start with (a no-JavaScript round trip, the gallery). */
  initialResult?: TrackResult
  defaults?: Partial<TrackQuery>
  className?: string
}

type Errors = Partial<Record<keyof TrackQuery, string>>

function check(query: TrackQuery, rules: PhoneRules): Errors {
  const errors: Errors = {}
  const number = query.orderNumber.trim()
  if (number === "") errors.orderNumber = t("track.number.missing")
  else if (!/^#?\s*\d{1,10}$/.test(number)) errors.orderNumber = t("track.number.invalid")
  const phone = phoneError(query.phone, rules)
  if (phone) errors.phone = phone
  return errors
}

export function TrackOrderForm({ rules, timeZone, onSubmit, initialResult, defaults = {}, className }: Props) {
  const id = useId()
  const [errors, setErrors] = useState<Errors>({})
  const [result, setResult] = useState(initialResult)
  const [searches, setSearches] = useState(0)
  const [pending, setPending] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (searches > 0 && result?.kind === "found") headingRef.current?.focus()
  }, [searches, result])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const query = { orderNumber: String(data.get("orderNumber") ?? ""), phone: String(data.get("phone") ?? "") }
    const found = check(query, rules)
    setErrors(found)
    if (found.orderNumber || found.phone) {
      document.getElementById(`${id}-${found.orderNumber ? "orderNumber" : "phone"}`)?.focus()
      return
    }
    setPending(true)
    let answer: TrackResult
    try {
      answer = await onSubmit(query)
    } catch {
      answer = { kind: "error" }
    }
    setPending(false)
    setResult(answer)
    setSearches((n) => n + 1)
  }

  const clear = (event: FormEvent<HTMLFormElement>) => {
    const name = (event.target as HTMLInputElement).name as keyof TrackQuery
    if (errors[name]) setErrors((now) => ({ ...now, [name]: undefined }))
  }

  return (
    <div className={cn("grid gap-5", className)}>
      <form noValidate onSubmit={submit} onInput={clear} className="@container grid gap-5 rounded-xl border border-line bg-card p-5 shadow-card sm:p-6">
        <div className="grid gap-5 @xl:grid-cols-2">
          <Field id={`${id}-orderNumber`} label={t("track.number")} hint={t("track.number.hint")} error={errors.orderNumber}>
            {(f) => (
              <TextInput {...f} required name="orderNumber" inputMode="numeric" autoComplete="off" enterKeyHint="next" maxLength={12} defaultValue={defaults.orderNumber} className="tabular-nums" />
            )}
          </Field>
          <PhoneField id={`${id}-phone`} name="phone" rules={rules} required hint={t("track.phone.hint")} error={errors.phone} defaultValue={defaults.phone} />
        </div>
        <Button type="submit" pending={pending} icon="search" className="justify-self-start">
          {t("track.submit")}
        </Button>
      </form>
      {result?.kind === "found" ? <TrackedOrderCard order={result.order} timeZone={timeZone} headingRef={headingRef} /> : null}
      {result?.kind === "notFound" ? (
        <Alert key={searches} tone="error" title={t("track.notFound.title")}>
          {t("track.notFound")}
        </Alert>
      ) : null}
      {result?.kind === "rateLimited" ? <Alert key={searches} tone="warning">{t("error.rate_limited")}</Alert> : null}
      {result?.kind === "error" ? <Alert key={searches} tone="error">{result.message ?? t("error.unavailable")}</Alert> : null}
    </div>
  )
}
