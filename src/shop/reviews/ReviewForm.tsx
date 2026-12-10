"use client"
// "Write a review": one button that opens the form (a product page is for buying; most visitors only read). Stars, name, mobile
// number (so the shop can tell one review per person and product; it is never shown), an optional headline, and the words.
// A wrong field says why beside it; a refusal that is not about one field comes in a box. The shop reads a review before it is
// shown, so the thanks says so. The form is checked again on the server (actions.ts), so this only saves a trip.
import { useEffect, useRef, useState, type FormEvent } from "react"
import { PhoneField } from "@/shop/checkout/PhoneField"
import type { PhoneRules } from "@/shop/checkout/types"
import { t } from "@/shop/i18n/t"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { Field } from "@/shop/ui/Field"
import { RatingInput } from "@/shop/ui/Rating"
import { Textarea } from "@/shop/ui/Textarea"
import { TextInput } from "@/shop/ui/TextInput"
import type { ReviewField, ReviewInput, WriteResult } from "./actions"

type Props = { productId: string; rules: PhoneRules; submit: (input: ReviewInput) => Promise<WriteResult> }
type Status = { kind: "closed" } | { kind: "open" } | { kind: "sending" } | { kind: "sent"; published: boolean }

export function ReviewForm({ productId, rules, submit }: Props) {
  const [status, setStatus] = useState<Status>({ kind: "closed" })
  const [rating, setRating] = useState(0)
  const [fields, setFields] = useState<Partial<Record<ReviewField, string>>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const home = useRef<HTMLDivElement>(null)
  const cancelled = useRef(false)
  // after Cancel the opening button is drawn again: the focus goes back to it, not to the top of the page
  useEffect(() => {
    if (status.kind === "closed" && cancelled.current) {
      cancelled.current = false
      home.current?.querySelector("button")?.focus()
    }
  }, [status.kind])

  if (status.kind === "sent") {
    return (
      <Alert tone="success">
        {status.published ? t("reviews.sent.live") : t("reviews.sent")}
      </Alert>
    )
  }
  if (status.kind === "closed") {
    return (
      <div ref={home}>
        <Button type="button" variant="secondary" onClick={() => setStatus({ kind: "open" })}>
          {t("reviews.write")}
        </Button>
      </div>
    )
  }

  const sending = status.kind === "sending"
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending) return
    const data = new FormData(event.currentTarget)
    const text = (name: string) => String(data.get(name) ?? "")
    setStatus({ kind: "sending" })
    setProblem(null)
    const result = await submit({ productId, rating, name: text("name"), phone: text("phone"), title: text("title"), body: text("body") })
    if (result.ok) {
      setStatus({ kind: "sent", published: result.published })
      return
    }
    setFields(result.fields ?? {})
    setProblem(result.fields && Object.keys(result.fields).length > 0 ? null : result.message)
    setStatus({ kind: "open" })
  }

  return (
    <form aria-label={t("reviews.form.title")} onSubmit={onSubmit} noValidate className="review-form">
      <RatingInput legend={t("reviews.form.rating")} name="rating" value={rating} onChange={setRating} error={fields.rating} required />
      <Field label={t("reviews.form.name")} hint={t("reviews.form.name.hint")} error={fields.name} required>
        {(f) => <TextInput {...f} name="name" autoComplete="name" maxLength={60} />}
      </Field>
      <PhoneField name="phone" rules={rules} hint={t("reviews.form.phone.hint")} error={fields.phone} required />
      <Field label={t("reviews.form.headline")} error={fields.title} optional>
        {(f) => <TextInput {...f} name="title" maxLength={120} />}
      </Field>
      <Field label={t("reviews.form.body")} error={fields.body} required>
        {(f) => <Textarea {...f} name="body" rows={4} maxLength={2000} />}
      </Field>
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      <div className="review-form-actions">
        <Button type="submit" disabled={sending}>
          {sending ? t("reviews.form.sending") : t("reviews.form.send")}
        </Button>
        <Button
          type="button"
          variant="quiet"
          disabled={sending}
          onClick={() => {
            cancelled.current = true
            setStatus({ kind: "closed" })
          }}
        >
          {t("reviews.form.cancel")}
        </Button>
      </div>
    </form>
  )
}
